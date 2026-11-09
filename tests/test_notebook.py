import asyncio
import math

import numpy as np
import pytest
import soundfile as sf

from yue2_studio import listening, notebook
from yue2_studio.jobs import Conflict


async def test_draft_history_persists_and_rejects_stale_overwrites(client):
    content = {"title": "灯", "lyrics": "[Verse]\n第一稿",
               "brief": {"story": "大学图书馆", "arrangement": "副歌后间奏"}}
    r = await client.post("/api/drafts", json=content)
    assert r.status_code == 201
    doc = r.json()
    path = f'/api/drafts/{doc["id"]}'
    revised = {**content, "lyrics": "[Verse]\n第二稿"}
    r = await client.put(path, json={"revision": 1, "content": revised})
    assert r.json()["revision"] == 2
    r = await client.put(path, json={"revision": 1, "content": content})
    assert r.status_code == 409
    r = await client.post(path + "/versions", json={"revision": 2, "label": "第二稿"})
    assert len(r.json()["versions"]) == 2
    assert r.json()["versions"][0]["content"]["brief"]["story"] == "大学图书馆"
    # Restoring is a new write; previous snapshots are immutable.
    restored = r.json()["versions"][-1]["content"]
    await client.put(path, json={"revision": 2, "content": restored})
    r = await client.get(path)
    assert r.json()["content"]["lyrics"].endswith("第一稿")
    assert r.json()["versions"][0]["content"]["lyrics"].endswith("第二稿")
    assert (await client.get("/api/drafts")).json()["drafts"][0]["title"] == "灯"


async def test_parallel_saves_only_one_wins(tmp_path):
    d = notebook.create(tmp_path, notebook.Content(title="before"))

    def write(title):
        try:
            body = notebook.SaveDraft(revision=1, content=notebook.Content(title=title))
            notebook.save(tmp_path, d["id"], body)
            return "ok"
        except Conflict:
            return "conflict"

    results = await asyncio.gather(asyncio.to_thread(write, "A"), asyncio.to_thread(write, "B"))
    assert sorted(results) == ["conflict", "ok"]
    assert notebook.get(tmp_path, d["id"])["revision"] == 2


@pytest.mark.parametrize("body", [
    {"lyrics": "a" * 20001}, {"brief": {"unexpected": "x"}}, {"title": "a" * 201},
])
async def test_draft_validation(client, body):
    assert (await client.post("/api/drafts", json=body)).status_code == 400


async def test_missing_draft_and_bad_snapshot_revision(client):
    assert (await client.get("/api/drafts/not-an-id")).status_code == 404
    d = (await client.post("/api/drafts", json={})).json()
    path = f'/api/drafts/{d["id"]}/versions'
    assert (await client.post(path, json={"revision": 0})).status_code == 409


async def test_existing_long_music_prompt_is_preserved(client):
    style = "Spacious instrumental arrangement. " * 130
    doc = (await client.post("/api/drafts", json={"style": style})).json()
    restored = (await client.get(f'/api/drafts/{doc["id"]}')).json()
    assert restored["content"]["style"] == style


def test_waveform_preserves_stereo_peak_and_exact_range_rms(tmp_path):
    path = tmp_path / "stereo.flac"
    # Opposite phases must not cancel the waveform, and range RMS must exclude the loud first half.
    data = np.repeat([0.8, 0.2], 1000)
    sf.write(path, np.column_stack((data, -data)), 1000, subtype="PCM_24")
    wave = listening.waveform(path)
    assert wave["duration"] == 2
    assert max(wave["peaks"]) == pytest.approx(.8, abs=1e-5)
    assert len(wave["peaks"]) <= 1600
    assert listening.rms(path, 1, 2)["rms"] == pytest.approx(.2, abs=1e-5)
    assert listening.rms(path, 0, 2)["rms"] == pytest.approx(math.sqrt(.34), abs=1e-5)
    for bounds in [(0, 3), (-1, 1), (1, 1), (float("nan"), 2), (0, float("inf"))]:
        with pytest.raises(ValueError):
            listening.rms(path, *bounds)


async def test_listening_regions_validation_and_conflicts(client, api, home):
    j = await api.create()
    j = await api.wait(j["id"])
    path = home / "data" / "songs" / j["id"] / "song" / "audio.flac"
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(path, np.zeros((2000, 2)), 1000)
    url = f'/api/songs/{j["id"]}'
    assert (await client.get(url + "/listening")).json() == {"revision": 0, "regions": []}
    body = {"revision": 0, "regions": [{"name": "副歌", "start": .5, "end": 1.5, "note": "换气自然"}]}
    assert (await client.put(url + "/listening", json=body)).json()["revision"] == 1
    assert (await client.put(url + "/listening", json=body)).status_code == 409
    body["revision"] = 1
    body["regions"][0]["end"] = 3
    assert (await client.put(url + "/listening", json=body)).status_code == 400
    body["regions"][0]["end"] = .2
    assert (await client.put(url + "/listening", json=body)).status_code == 400
    assert (await client.get(url + "/waveform")).json()["duration"] == 2
    assert (await client.get(url + "/rms?start=0&end=1")).json()["rms"] == 0
    assert (await client.get(url + "/rms?start=0&end=9")).status_code == 400
