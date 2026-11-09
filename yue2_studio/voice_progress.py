"""Seed-VC progress accounting; pure Python, also imported by the isolated Python 3.10 runtime."""
from __future__ import annotations

import json
import math
import os
import time
from pathlib import Path


def conversion_plan(source_seconds, reference_seconds, *, sample_rate=44100, hop=512):
    source_frames = max(1, int(source_seconds * sample_rate) // hop)
    reference_frames = int(min(reference_seconds, 25) * sample_rate) // hop
    window = sample_rate // hop * 30 - reference_frames
    stride = window - 16
    if stride <= 0:
        raise ValueError("参考录音占满模型上下文")
    chunks = max(1, math.ceil(max(0, source_frames - window) / stride) + 1)
    return {"chunks": chunks, "source_frames": source_frames, "window_frames": window,
            "source_window_seconds": window * hop / sample_rate}


class ConversionProgress:
    def __init__(self, folder: Path, *, steps: int, clock=time.monotonic):
        self.path = folder / "voice-progress.json"
        self.steps, self.clock = steps, clock
        self.started = clock()
        self.inference_started = None
        self.chunks = self.chunk = self.completed = 0
        self.rate = None

    def emit(self, label):
        total = self.chunks * self.steps if self.chunks else None
        event = {"type": "stage", "stage": "convert", "status": "running", "label": label,
                 "completed": self.completed, "total": total, "unit": "steps" if total else None,
                 "tps": self.rate, "seconds": self.clock() - self.started}
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(event, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.path)

    def configure(self, source_frames, window_frames):
        self.chunks = max(1, math.ceil(max(0, source_frames - window_frames) / (window_frames - 16)) + 1)

    def begin_chunk(self):
        self.chunk += 1
        if self.inference_started is None:
            self.inference_started = self.clock()
        self.emit(f"转换音色 · 第 {self.chunk}/{self.chunks} 段，0/{self.steps} 步")

    def step(self, step):
        self.completed = (self.chunk - 1) * self.steps + step
        elapsed = self.clock() - self.inference_started
        if self.chunk == 1 and elapsed >= 2:
            self.rate = self.completed / elapsed
        self.emit(f"转换音色 · 第 {self.chunk}/{self.chunks} 段，{step}/{self.steps} 步")

    def finish_chunk(self):
        # Called after vocoder/GPU completion, so future ETA includes decoding and device execution.
        elapsed = self.clock() - self.inference_started
        self.rate = self.completed / elapsed if elapsed > 0 else None
        self.emit(f"第 {self.chunk}/{self.chunks} 段已完成")


def track_inference(inference, progress, synchronize=lambda: None):
    """Wrap the pinned upstream model's existing calls, preserving tensors and inference options."""
    original_models = inference.load_models

    def tracked_models(args):
        import modules.flow_matching as flow

        models = list(original_models(args))
        model, semantic, _, vocoder = models[:4]
        source_frames = [None]
        original_forward = model.length_regulator.forward

        def length_forward(*a, **kw):
            result = original_forward(*a, **kw)
            if source_frames[0] is None:
                source_frames[0] = result[0].size(1)
            return result

        model.length_regulator.forward = length_forward
        original_cfm = model.cfm.inference

        def cfm(*a, **kw):
            hop, rate = models[6]["hop_size"], models[6]["sampling_rate"]
            if not progress.chunks:
                progress.configure(source_frames[0], rate // hop * 30 - a[2].size(-1))
            progress.begin_chunk()
            return original_cfm(*a, **kw)

        model.cfm.inference = cfm
        original_tqdm = flow.tqdm

        def tqdm_steps(items, *a, **kw):
            for step in original_tqdm(items, *a, **kw):
                yield step
                progress.step(int(step))

        flow.tqdm = tqdm_steps

        def semantic_progress(*a, **kw):
            progress.emit("正在提取人声内容特征")
            return semantic(*a, **kw)

        def vocoder_progress(*a, **kw):
            progress.emit(f"正在解码第 {progress.chunk}/{progress.chunks} 段人声")
            result = vocoder(*a, **kw)
            synchronize()  # Once per chunk; no per-step synchronization stalls.
            progress.finish_chunk()
            return result

        models[1], models[3] = semantic_progress, vocoder_progress
        return tuple(models)

    inference.load_models = tracked_models
