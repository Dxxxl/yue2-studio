"""Profiles own their audio; voice jobs never load the music generator."""
import io
import json
import subprocess
import time

import numpy as np
import pytest
import soundfile as sf

from yue2_studio import audio, config, voices


def recording(seconds=12, silent=False):
    stream = io.BytesIO()
    wave = np.zeros(int(seconds * 16000)) if silent else 0.1 * np.sin(
        2 * np.pi * 220 * np.arange(int(seconds * 16000)) / 16000)
    sf.write(stream, wave, 16000, format="WAV")
    return stream.getvalue()


async def profile(client, silent=False):
    response = await client.post("/api/upload", files={"file": ("my-voice.wav", recording(silent=silent))})
    upload = response.json()
    result = await client.post("/api/voices", json={"name": "我的声音", "upload_id": upload["upload_id"],
                                                 "start_s": 1, "end_s": 11})
    return result, upload


def parent_song(app):
    store = app.state.store
    job = store.create(kind="create", params={"title": "测试歌曲", "style": "folk", "lyrics": "测试"},
                       options=config.resolve_preset("fast"), seed=42)
    folder = app.state.paths.songs_dir / job.id / "song"
    folder.mkdir(parents=True)
    sf.write(folder / "audio.flac", np.zeros((16000 * 12, 2)), 16000)
    store.update_status(job.id, "done")
    return job


async def test_profile_clip_owned_after_upload_deleted(client, app):
    response, upload = await profile(client)
    assert response.status_code == 201, response.text
    voice = response.json()["voice"]
    assert voice["seconds"] == pytest.approx(10, abs=0.02)
    await client.delete(f"/api/uploads/{upload['upload_id']}")
    result = await client.get(f"/api/voices/{voice['id']}/reference.flac")
    assert result.status_code == 200
    info = sf.info(io.BytesIO(result.content))
    assert info.duration == pytest.approx(10, abs=0.02)
    assert info.samplerate == 44100 and info.channels == 1 and info.format == "FLAC"
    assert (await client.get("/api/voices")).json()["voices"][0]["name"] == "我的声音"
    assert (await client.delete(f"/api/voices/{voice['id']}")).status_code == 204
    assert (await client.get(f"/api/voices/{voice['id']}/reference.flac")).status_code == 404


async def test_silent_profile_rejected(client, app):
    response, _ = await profile(client, silent=True)
    assert response.status_code == 400
    assert not list((app.state.paths.data_dir / "voices").glob("*/profile.json"))


@pytest.mark.parametrize("extension,codec,live", [("webm", "libopus", False), ("m4a", "aac", False),
                                                ("webm", "libopus", True)])
async def test_browser_recording_formats_become_model_ready_flac(client, tmp_path, extension, codec, live):
    ffmpeg = audio.ffmpeg_path()
    if ffmpeg is None:
        pytest.skip("ffmpeg required for browser audio encoding")
    source = tmp_path / "source.wav"
    source.write_bytes(recording(seconds=3))
    encoded = tmp_path / f"microphone.{extension}"
    command = [ffmpeg, "-y", "-v", "error", "-i", str(source), "-ar", "48000", "-ac", "2", "-c:a", codec]
    if live:
        command += ["-live", "1"]
    subprocess.run([*command, str(encoded)], check=True, capture_output=True, timeout=30)
    if live:
        raw = subprocess.run([audio.ffprobe_path(), "-v", "error", "-show_entries", "format=duration",
                              "-of", "json", str(encoded)], check=True, capture_output=True, text=True)
        assert "duration" not in json.loads(raw.stdout)["format"]
    result = await client.post("/api/upload", files={"file": (encoded.name, encoded.read_bytes())})
    assert result.status_code == 201, result.text
    upload = result.json()
    result = await client.post("/api/voices", json={"name": "浏览器录音", "upload_id": upload["upload_id"],
                                                 "start_s": 0, "end_s": min(3, upload["seconds"])})
    assert result.status_code == 201, result.text
    voice = result.json()["voice"]
    result = await client.get(f"/api/voices/{voice['id']}/reference.flac")
    info = sf.info(io.BytesIO(result.content))
    assert info.format == "FLAC" and info.channels == 1 and info.samplerate == 44100
    assert info.duration == pytest.approx(3, abs=.03)


@pytest.mark.parametrize("start,end", [(2, 1), (0, 26), (0, 1), (0, 13)])
async def test_invalid_reference_ranges(client, start, end):
    upload = (await client.post("/api/upload", files={"file": ("voice.wav", recording())})).json()
    response = await client.post("/api/voices", json={"name": "声音", "upload_id": upload["upload_id"],
                                                   "start_s": start, "end_s": end})
    assert response.status_code == 400


async def test_conversion_uses_snapshots_and_bypasses_generator(client, app, api, monkeypatch):
    voice = (await profile(client))[0].json()["voice"]
    parent = parent_song(app)
    monkeypatch.setattr(voices, "availability", lambda paths: {"available": True, "reasons": []})

    def convert(paths, job, on_event, cancelled):
        assert not app.state.engine.calls  # no ensure/create_song for this task
        folder = paths.songs_dir / job.id
        assert (folder / "reference.flac").is_file()
        assert (folder / "input.flac").is_file()
        on_event({"type": "stage", "stage": "convert", "status": "completed", "total": 1, "completed": 1})
        (folder / "song").mkdir()
        sf.write(folder / "song/audio.flac", np.zeros(16000 * 4), 16000)
        return {"seconds": 4, "timing": {"convert_seconds": 1, "e2e_seconds": 1}}

    monkeypatch.setattr(voices, "run_conversion", convert)
    result = await client.post("/api/voice-conversions", json={
        "parent_id": parent.id, "voice_id": voice["id"], "start_s": 2, "end_s": 6, "reference_seconds": 5})
    assert result.status_code == 201, result.text
    job = result.json()["job"]
    done = await api.wait(job["id"])
    assert done["status"] == "done", done
    assert done["parent_id"] == parent.id
    assert done["params"]["seed"] == done["seed"]
    assert done["params"]["source_seconds"] == 4
    assert done["params"]["reference_seconds_used"] == 5
    assert sf.info(app.state.paths.songs_dir / job["id"] / "reference.flac").duration == 10
    assert done["timing"]["convert"] == 1
    await client.delete(f"/api/voices/{voice['id']}")
    assert (app.state.paths.songs_dir / job["id"] / "reference.flac").is_file()
    assert (await client.get(f"/api/songs/{job['id']}/audio.flac")).status_code == 200


async def test_cancel_voice_job_and_queue_continues(client, app, api, monkeypatch):
    voice = (await profile(client))[0].json()["voice"]
    parent = parent_song(app)
    monkeypatch.setattr(voices, "availability", lambda paths: {"available": True, "reasons": []})

    def convert(paths, job, on_event, cancelled):
        while not cancelled():
            time.sleep(0.01)
        raise InterruptedError()

    monkeypatch.setattr(voices, "run_conversion", convert)
    job = (await client.post("/api/voice-conversions", json={"parent_id": parent.id,
                                                           "voice_id": voice["id"]})).json()["job"]
    await api.wait_status(job["id"], "running")
    assert (await client.delete(f"/api/voices/{voice['id']}")).status_code == 409
    assert (await client.post(f"/api/jobs/{job['id']}/cancel")).status_code == 202
    assert (await api.wait(job["id"]))["status"] == "cancelled"
    created = await api.create()
    assert (await api.wait(created["id"]))["status"] == "done"


async def test_conversion_unavailable_and_invalid_ids(client):
    result = await client.post("/api/voice-conversions", json={"parent_id": "a" * 32, "voice_id": "b" * 32})
    assert result.status_code == 503
    result = await client.post("/api/voice-conversions", json={"parent_id": "../a", "voice_id": "b" * 32})
    assert result.status_code == 400


def test_subprocess_cancel_reaps_child(tmp_path):
    import os
    import sys

    started = time.monotonic()
    with pytest.raises(InterruptedError):
        voices._run([sys.executable, "-c", "import time;time.sleep(60)"], cwd=tmp_path, env=os.environ,
                    log_path=tmp_path / "process.log", cancelled=lambda: time.monotonic() - started > 0.2)
    assert time.monotonic() - started < 5


def test_mix_keeps_length_silence_and_avoids_clipping(tmp_path):
    import importlib.util

    spec = importlib.util.spec_from_file_location("voice_runtime", "scripts/voice_runtime.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    n, sr = 44100 * 3, 44100
    dry = np.zeros(n)
    dry[sr:2 * sr] = np.sin(2 * np.pi * 220 * np.arange(sr) / sr) * 0.8
    backing = np.ones((n, 2)) * 0.7
    sf.write(tmp_path / "source.wav", backing, sr, subtype="FLOAT")
    sf.write(tmp_path / "vocals.wav", dry, sr, subtype="FLOAT")
    sf.write(tmp_path / "backing.wav", backing, sr, subtype="FLOAT")
    sf.write(tmp_path / "converted.wav", np.pad(dry, (0, 500)) + 0.1, sr, subtype="FLOAT")
    (tmp_path / "job.json").write_text(json.dumps({"params": {"vocal_db": 6, "backing_db": 0}}))
    module.mix(tmp_path)
    mixed, rate = sf.read(tmp_path / "song/audio.flac")
    converted, _ = sf.read(tmp_path / "converted.wav")
    assert rate == sr and mixed.shape == (n, 2)
    assert np.max(np.abs(mixed)) <= 0.981
    assert np.max(np.abs(converted[:sr // 2])) == 0
