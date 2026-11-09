import importlib.util
import json
import os
import sys
from types import SimpleNamespace

import pytest

from yue2_studio.voice_progress import ConversionProgress, conversion_plan, track_inference
from yue2_studio.voices import _run
from yue2_studio.worker import normalise


def test_long_reference_explains_actual_job_chunk_count():
    assert conversion_plan(273.8786848, 23.4595011)["chunks"] == 44
    assert conversion_plan(273.8786848, 10)["chunks"] == 14
    assert conversion_plan(273.8786848, 15)["chunks"] == 19
    assert conversion_plan(3, 10)["chunks"] == 1


def test_step_progress_across_chunks_and_eta_rate(tmp_path):
    now = [0.0]
    p = ConversionProgress(tmp_path, steps=4, clock=lambda: now[0])
    p.emit("模型加载")
    assert json.loads(p.path.read_text())["total"] is None
    p.configure(30, 24)  # source windows overlap by 16 frames -> 2 chunks
    p.begin_chunk()
    for n in range(1, 5):
        now[0] += 1
        p.step(n)
    p.finish_chunk()
    e = json.loads(p.path.read_text())
    assert e["completed"] == 4 and e["total"] == 8 and e["tps"] == 1
    p.begin_chunk()
    now[0] += 1
    p.step(1)
    e = json.loads(p.path.read_text())
    assert e["completed"] == 5 and e["total"] == 8
    event = normalise(e, "a" * 32)
    assert event["stage"] == "convert" and "2/2" in event["label"]
    assert event["unit"] == "steps" and event["tps"] == 1
    assert not p.path.with_suffix(".tmp").exists()


def test_subprocess_forwards_live_progress_file(tmp_path):
    progress = tmp_path / "voice-progress.json"
    script = ("import json,time,pathlib;"
              f"p=pathlib.Path({str(progress)!r});"
              "p.write_text(json.dumps({'type':'stage','stage':'convert','completed':3,'total':30}));"
              "time.sleep(.5)")
    events = []
    _run([sys.executable, "-c", script], cwd=tmp_path, env=os.environ,
         log_path=tmp_path / "log", cancelled=lambda: False, on_event=events.append, progress_path=progress)
    assert events and events[-1]["completed"] == 3


def test_instrumentation_preserves_outputs_and_counts_real_solver_iterations(tmp_path, monkeypatch):
    flow = SimpleNamespace(tqdm=lambda items, *a, **kw: items)
    monkeypatch.setitem(sys.modules, "modules", SimpleNamespace(flow_matching=flow))
    monkeypatch.setitem(sys.modules, "modules.flow_matching", flow)

    class Shape:
        def __init__(self, value):
            self.value = value

        def size(self, _):
            return self.value

    def solver(*args):
        for _ in flow.tqdm(range(1, 5)):
            pass
        return "unchanged mel"

    model = SimpleNamespace(length_regulator=SimpleNamespace(forward=lambda: [Shape(30)]),
                            cfm=SimpleNamespace(inference=solver))
    original = (model, lambda value: value, None, lambda value: value, None, None,
                {"sampling_rate": 512, "hop_size": 512})
    inference = SimpleNamespace(load_models=lambda args: original)
    now = [0.0]
    progress = ConversionProgress(tmp_path, steps=4, clock=lambda: now[0])
    syncs = []
    track_inference(inference, progress, synchronize=lambda: syncs.append(True))
    models = inference.load_models(None)
    assert models[1]("unchanged content") == "unchanged content"
    model.length_regulator.forward()
    for _ in range(2):
        # 30 context frames - 6 prompt frames = 24 source frames; 16-frame overlap -> 2 chunks.
        assert model.cfm.inference(None, None, Shape(6)) == "unchanged mel"
        now[0] += 4
        assert models[3]("unchanged wave") == "unchanged wave"
    event = json.loads(progress.path.read_text())
    assert event["completed"] == event["total"] == 8
    assert event["tps"] == 1 and len(syncs) == 2


@pytest.mark.parametrize("reference", [1, 26, -1])
def test_reference_limit_is_validated(reference):
    from yue2_studio.jobs import ValidationFailure, parse
    from yue2_studio.voices import ConvertBody

    with pytest.raises(ValidationFailure):
        parse(ConvertBody, {"parent_id": "a" * 32, "voice_id": "b" * 32, "reference_seconds": reference})


def test_reference_trim_keeps_original_snapshot(tmp_path, monkeypatch):
    import numpy as np
    import soundfile as sf

    from yue2_studio import audio

    ffmpeg = audio.ffmpeg_path()
    if ffmpeg is None:
        pytest.skip("ffmpeg required")
    spec = importlib.util.spec_from_file_location("voice_progress_runtime", "scripts/voice_runtime.py")
    runtime = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runtime)
    root = tmp_path / "root"
    (root / "runtime/bin").mkdir(parents=True)
    (root / "runtime/bin/ffmpeg").symlink_to(ffmpeg)
    monkeypatch.setattr(runtime, "ROOT", root)
    folder = tmp_path / "job"
    folder.mkdir()
    sf.write(folder / "input.flac", np.zeros((16000 * 4, 2)), 16000)
    sf.write(folder / "reference.flac", np.ones(16000 * 23) * .1, 16000)
    original = (folder / "reference.flac").read_bytes()
    (folder / "job.json").write_text(json.dumps({"params": {
        "start_s": 0, "end_s": 3, "reference_seconds": 10}}))
    runtime.prepare(folder)
    assert (folder / "reference.flac").read_bytes() == original
    used = sf.info(folder / "reference-used.flac")
    assert used.duration == 10 and used.samplerate == 44100 and used.channels == 1
    assert sf.info(folder / "source.wav").duration == 3
