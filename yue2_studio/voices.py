"""Local voice profiles and serial, subprocess-isolated singing conversion.

No torch/MLX imports: the HTTP process stays independent of the voice runtime.
Profiles and queued tasks own copies, so upload pruning cannot invalidate them.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import tempfile
import threading
import time
from pathlib import Path

from pydantic import BaseModel, Field, model_validator

from yue2_studio import audio, config, jobs, uploads

_LOCK = threading.RLock()
ID = re.compile(r"^[0-9a-f]{32}$")


class ProfileBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    upload_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    start_s: float = Field(default=0, ge=0, allow_inf_nan=False)
    end_s: float = Field(gt=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def check(self):
        self.name = self.name.strip()
        if not self.name:
            raise ValueError("请填写音色名称")
        if not 2 <= self.end_s - self.start_s <= 25:
            raise ValueError("参考片段需要为 2～25 秒，建议 10～20 秒")
        return self


class ConvertBody(BaseModel):
    parent_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    voice_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    start_s: float = Field(default=0, ge=0, allow_inf_nan=False)
    end_s: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    quality: str = Field(default="standard", pattern=r"^(standard|high)$")
    vocal_db: float = Field(default=0, ge=-12, le=6, allow_inf_nan=False)
    backing_db: float = Field(default=0, ge=-12, le=6, allow_inf_nan=False)
    reference_seconds: int | None = Field(default=None, ge=2, le=25)

    @model_validator(mode="after")
    def check(self):
        if self.end_s is not None and self.end_s - self.start_s < 2:
            raise ValueError("试听片段至少需要 2 秒")
        if self.end_s is None and self.start_s:
            raise ValueError("试听请同时填写开始和结束时间；整首转换从 0 秒开始")
        return self


def _dir(paths):
    return paths.data_dir / "voices"


def _profile_dir(paths, voice_id):
    if not ID.fullmatch(voice_id):
        raise jobs.NotFound("音色不存在")
    return _dir(paths) / voice_id


def get_profile(paths, voice_id):
    path = _profile_dir(paths, voice_id) / "profile.json"
    if not path.is_file():
        raise jobs.NotFound("音色不存在")
    return json.loads(path.read_text())


def list_profiles(paths):
    with _LOCK:
        return sorted((json.loads(p.read_text()) for p in _dir(paths).glob("*/profile.json")),
                      key=lambda x: x["created_at"], reverse=True)


def create_profile(paths, body):
    p = jobs.parse(ProfileBody, body)
    info = uploads.lookup(paths, p.upload_id)
    if info is None:
        raise jobs.NotFound("参考录音不存在，请重新上传")
    if p.end_s > info["seconds"] + 0.05:
        raise jobs.ValidationFailure("裁剪结束时间超过录音长度")
    source = paths.uploads_dir / f"{p.upload_id}.{info['ext']}"
    voice_id = jobs.new_id()
    folder = _profile_dir(paths, voice_id)
    with _LOCK:
        folder.mkdir(parents=True)
        try:
            seconds = audio.extract_clip(source, folder / "reference.flac", start_s=p.start_s, end_s=p.end_s,
                                         sample_rate=44100, channels=1)
            # Check signal rather than silently saving an empty/silent reference.
            import numpy as np

            pcm = audio.decode_pcm(folder / "reference.flac", sample_rate=16000, channels=1)
            if not np.isfinite(pcm).all() or np.max(np.abs(pcm), initial=0) < 0.001:
                raise jobs.ValidationFailure("参考录音没有可用声音，请检查录音音量")
            result = {"id": voice_id, "name": p.name, "seconds": seconds, "start_s": p.start_s,
                      "end_s": p.end_s, "created_at": jobs.now_iso(), "filename": info["filename"]}
            (folder / "profile.json").write_text(json.dumps(result, ensure_ascii=False, indent=2))
            return result
        except BaseException:
            shutil.rmtree(folder, ignore_errors=True)
            raise


def delete_profile(paths, store, voice_id):
    with _LOCK:
        get_profile(paths, voice_id)
        pending, _ = store.list(status=["queued", "running"], kind="voice_convert", limit=100000)
        if any(j.kind == "voice_convert" and j.params.get("voice_id") == voice_id for j in pending):
            raise jobs.Conflict("音色正在被任务使用，请先完成或取消任务")
        shutil.rmtree(_profile_dir(paths, voice_id))


def availability(paths):
    root = paths.home
    model_dir = paths.models_dir / "seed-vc"
    reasons = []
    if not (root / "runtime/seed-vc-venv/bin/python").is_file():
        reasons.append("换声运行环境未安装")
    if audio.ffmpeg_path() is None:
        reasons.append("ffmpeg 未安装")
    manifest_path = model_dir / "ready.json"
    if not manifest_path.is_file():
        reasons.append("歌声转换与人声分离模型未准备好")
    else:
        try:
            manifest = json.loads(manifest_path.read_text())
            for entry in manifest["files"]:
                p = model_dir / entry["path"]
                if not p.is_file() or p.stat().st_size != entry["size"]:
                    reasons.append("模型文件缺失或不完整，请重新运行 scripts/setup_voice.py")
                    break
        except (OSError, KeyError, ValueError):
            reasons.append("模型清单损坏")
    return {"available": not reasons, "reasons": reasons,
            "model": "Seed-VC 44.1kHz SVC", "reference_max_seconds": 25,
            "reference_selection": True}


def submit(paths, store, body):
    p = jobs.parse(ConvertBody, body)
    with _LOCK:
        profile = get_profile(paths, p.voice_id)
        parent = store.get(p.parent_id)
        source = paths.songs_dir / parent.id / "song/audio.flac"
        if parent.status != "done" or not source.is_file():
            raise jobs.ValidationFailure("请选择已生成完成的歌曲")
        duration = audio.probe_duration(source)
        if duration is None or p.start_s >= duration or (p.end_s is not None and p.end_s > duration + 0.05):
            raise jobs.ValidationFailure("试听范围超过歌曲长度")
        job_id = jobs.new_id()
        folder = paths.songs_dir / job_id
        folder.mkdir(parents=True)
        try:
            # Immutable input snapshots: deleting the profile/parent later does not break a task.
            shutil.copyfile(source, folder / "input.flac")
            shutil.copyfile(_profile_dir(paths, p.voice_id) / "reference.flac", folder / "reference.flac")
            params = p.model_dump()
            seed = jobs.random_seed()
            params.update(voice_name=profile["name"], voice_snapshot=profile,
                          title=f"{parent.title or '歌曲'} · {profile['name']}"
                          + (" · 试听" if p.end_s else ""),
                          lyrics=parent.params.get("lyrics", ""), style=parent.params.get("style", ""),
                          steps=30 if p.quality == "standard" else 50, seed=seed,
                          source_seconds=p.end_s - p.start_s if p.end_s is not None else duration,
                          reference_seconds_used=min(p.reference_seconds or 25, profile["seconds"]))
            options = config.resolve_preset("fast", **jobs.engine_settings(store.get_settings()))
            job = store.create(kind="voice_convert", params=params, options=options,
                               seed=seed, parent_id=parent.id, job_id=job_id)
            # A preview is a separate result, never silently chosen as the full project take.
            if parent.take and p.end_s is None:
                store.attach_takes(parent.take["track_id"], [job.id])
            return store.get(job.id)
        except BaseException:
            if store.find(job_id) is None:
                shutil.rmtree(folder, ignore_errors=True)
            raise


def _run(cmd, *, cwd, env, log_path, cancelled, on_event=None, progress_path=None):
    """No shell; bound the child lifetime, and reap the whole process group on cancel."""
    with log_path.open("a") as log:
        process = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT,
                                   start_new_session=True)
        started = time.monotonic()
        last_progress = None

        def report():
            nonlocal last_progress
            if on_event is None or progress_path is None:
                return
            try:
                signature = progress_path.stat().st_mtime_ns
                if signature == last_progress:
                    return
                event = json.loads(progress_path.read_text())
                if event.get("type") == "stage" and event.get("stage") == "convert":
                    on_event(event)
                last_progress = signature
            except (OSError, ValueError):
                pass  # Atomic runtime publication: a missing/incomplete progress file is retried.

        try:
            while process.poll() is None:
                if cancelled() or time.monotonic() - started > 6 * 3600:
                    os.killpg(process.pid, signal.SIGTERM)
                    try:
                        process.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait()
                    if cancelled():
                        raise InterruptedError("已取消换声任务")
                    raise RuntimeError("换声步骤运行超时，详见任务日志")
                report()
                time.sleep(0.2)
            report()
            if process.returncode:
                detail = log_path.read_text(errors="replace")[-1600:]
                raise RuntimeError(f"音频处理失败：{detail}")
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()


def run_conversion(paths, job, on_event, cancelled):
    folder = paths.songs_dir / job.id
    started = time.monotonic()
    env = os.environ.copy()
    model_dir = paths.models_dir / "seed-vc"
    env.update(HF_HUB_CACHE=str(model_dir / "checkpoints"), TORCH_HOME=str(model_dir / "torch"),
               HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", PYTHONUNBUFFERED="1",
               PYTORCH_ENABLE_MPS_FALLBACK="1", MPLCONFIGDIR=str(paths.home / "cache/voice-matplotlib"))
    env["PATH"] = str(paths.home / "runtime/bin") + os.pathsep + env.get("PATH", "")
    python = str(paths.home / "runtime/seed-vc-venv/bin/python")
    runner = str(paths.home / "scripts/voice_runtime.py")
    log_path = folder / "voice.log"
    timings = {}

    def stage(name, fn):
        if cancelled():
            raise InterruptedError("已取消")
        on_event({"type": "stage", "stage": name, "status": "running", "completed": 0, "total": None})
        tick = time.monotonic()
        fn()
        timings[name + "_seconds"] = time.monotonic() - tick
        on_event({"type": "stage", "stage": name, "status": "completed", "completed": 1, "total": 1,
                  "seconds": timings[name + "_seconds"]})

    def execute(args):
        progress_path = folder / "voice-progress.json" if args[0] == "convert" else None
        _run([python, runner, *args], cwd=paths.home, env=env, log_path=log_path, cancelled=cancelled,
             on_event=on_event, progress_path=progress_path)

    stage("prepare", lambda: execute(["prepare", str(folder)]))
    # Cache by actual audio bytes, time range, model and runtime version, not mutable song titles.
    sha = hashlib.sha256()
    with (folder / "source.wav").open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(block)
    sha.update(b"htdemucs-v1")
    cache = paths.data_dir / "voice-cache" / sha.hexdigest()

    def separate():
        if not (cache / "complete.json").is_file():
            cache.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix=".separate-", dir=cache.parent) as tmp:
                execute(["separate", str(folder / "source.wav"), tmp])
                (Path(tmp) / "complete.json").write_text('{"model":"htdemucs"}')
                if cache.exists():
                    shutil.rmtree(cache)
                os.replace(tmp, cache)
        for name in ("vocals.wav", "backing.wav"):
            shutil.copyfile(cache / name, folder / name)

    stage("separate", separate)
    stage("convert", lambda: execute(["convert", str(folder)]))
    stage("mix", lambda: execute(["mix", str(folder)]))
    seconds = audio.probe_duration(folder / "song/audio.flac")
    timings["e2e_seconds"] = time.monotonic() - started
    summary = {"seconds": seconds, "timing": timings, "voice": job.params["voice_snapshot"],
               "steps": job.params["steps"], "model": json.loads((model_dir / "ready.json").read_text()),
               "audio_processing": json.loads((folder / "mix.json").read_text())}
    (folder / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2))
    return summary
