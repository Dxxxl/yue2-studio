"""Bounded-memory waveform and exact range RMS; CPU only, never loads a music model."""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import soundfile as sf


def waveform(path: Path, bins: int = 1600) -> dict:
    with sf.SoundFile(path) as stream:
        duration = len(stream) / stream.samplerate
        step = max(1, math.ceil(len(stream) / bins))
        peaks = []
        # Multi-channel peak envelopes preserve transients and avoid stereo phase cancellation.
        for start in range(0, len(stream), step):
            stream.seek(start)
            block = stream.read(step, dtype="float32", always_2d=True)
            if not np.isfinite(block).all():
                raise ValueError("音频含无效采样值")
            peaks.append(round(float(np.max(np.abs(block))), 5))
        return {"duration": duration, "peaks": peaks, "step_seconds": step / stream.samplerate}


def rms(path: Path, start: float, end: float) -> dict:
    with sf.SoundFile(path) as stream:
        duration = len(stream) / stream.samplerate
        if not math.isfinite(start) or not math.isfinite(end) or not 0 <= start < end <= duration + 0.001:
            raise ValueError("试听范围无效或超出歌曲时长")
        stream.seek(round(start * stream.samplerate))
        remaining = min(round((end - start) * stream.samplerate), len(stream) - stream.tell())
        total, count, peak = 0.0, 0, 0.0
        while remaining > 0:
            block = stream.read(min(remaining, 65536), dtype="float64", always_2d=True)
            if not len(block):
                break
            if not np.isfinite(block).all():
                raise ValueError("音频含无效采样值")
            total += float(np.square(block).sum())
            count += block.size
            peak = max(peak, float(np.max(np.abs(block))))
            remaining -= len(block)
        return {"rms": math.sqrt(total / max(count, 1)), "peak": peak}
