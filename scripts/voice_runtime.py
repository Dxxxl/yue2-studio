"""Heavy audio work in a short-lived Python 3.10 subprocess (never the web environment)."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "models/seed-vc"
os.environ["HF_HUB_CACHE"] = str(MODELS / "checkpoints")
os.environ["TORCH_HOME"] = str(MODELS / "torch")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("MPLCONFIGDIR", str(ROOT / "cache/voice-matplotlib"))


def prepare(folder):
    import numpy as np
    import soundfile as sf

    p = json.loads((folder / "job.json").read_text())["params"]
    cmd = [str(ROOT / "runtime/bin/ffmpeg"), "-y", "-v", "error", "-nostdin", "-ss", str(p["start_s"]),
           "-i", str(folder / "input.flac"), "-vn", "-ar", "44100", "-ac", "2"]
    if p["end_s"] is not None:
        cmd += ["-t", str(p["end_s"] - p["start_s"])]
    subprocess.run(cmd + ["-c:a", "pcm_f32le", str(folder / "source.wav")], check=True)
    data, sr = sf.read(folder / "source.wav", always_2d=True)
    if len(data) < sr or not np.isfinite(data).all():
        raise ValueError("歌曲片段为空、过短或包含无效采样")
    if p.get("reference_seconds") is not None:
        subprocess.run([str(ROOT / "runtime/bin/ffmpeg"), "-y", "-v", "error", "-nostdin", "-i",
                        str(folder / "reference.flac"), "-t", str(p["reference_seconds"]),
                        "-ar", "44100", "-ac", "1", "-c:a", "flac", str(folder / "reference-used.flac")],
                       check=True)


def separate(source, output):
    import numpy as np
    import soundfile as sf
    import torch
    from demucs.api import Separator

    torch.set_num_threads(6)
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    print(f"Demucs device={device}", flush=True)
    separator = Separator(model="htdemucs", device=device, shifts=0, progress=True)
    _, stems = separator.separate_audio_file(source)
    output.mkdir(parents=True, exist_ok=True)
    vocal = stems["vocals"].cpu().numpy().T
    backing = sum(v for k, v in stems.items() if k != "vocals").cpu().numpy().T
    if not np.isfinite(vocal).all() or not np.isfinite(backing).all():
        raise RuntimeError("人声分离产生无效采样")
    sf.write(output / "vocals.wav", vocal, separator.samplerate, subtype="FLOAT")
    sf.write(output / "backing.wav", backing, separator.samplerate, subtype="FLOAT")


def convert(folder):
    import numpy as np
    import soundfile as sf
    import torch

    torch.set_num_threads(6)
    manifest = json.loads((MODELS / "ready.json").read_text())
    p = json.loads((folder / "job.json").read_text())["params"]
    sys.path.insert(0, str(ROOT))
    from yue2_studio.voice_progress import ConversionProgress, track_inference

    progress = ConversionProgress(folder, steps=p["steps"])
    progress.emit("正在加载 Seed-VC 与特征模型")
    sys.path.insert(0, str(ROOT / "vendor/seed-vc"))
    os.chdir(MODELS)
    import hf_utils
    from huggingface_hub import hf_hub_download

    def pinned(repo_id, model_filename="pytorch_model.bin", config_filename=None):
        def get(name):
            return hf_hub_download(repo_id, name, revision=manifest["revisions"][repo_id],
                                   cache_dir=MODELS / "checkpoints", local_files_only=True)
        return (get(model_filename), get(config_filename)) if config_filename else get(model_filename)

    hf_utils.load_custom_model_from_hf = pinned
    # Upstream modules predate torch 2.6's changed trusted-checkpoint loading default.
    original_load = torch.load

    def trusted_load(*args, **kwargs):
        kwargs.setdefault("weights_only", False)
        return original_load(*args, **kwargs)

    torch.load = trusted_load
    import inference
    from modules.rmvpe import RMVPE

    original_f0 = RMVPE.infer_from_audio

    def f0_float32(self, *args, **kwargs):
        # RMVPE's NumPy decoder returns float64; MPS only accepts float32/float16.
        progress.emit("正在提取音高，保留原曲旋律")
        return np.asarray(original_f0(self, *args, **kwargs), dtype=np.float32)

    RMVPE.infer_from_audio = f0_float32
    checkpoint_loader = inference.load_checkpoint

    def checked_checkpoint(models, optimizer, path, **kwargs):
        state = original_load(path, map_location="cpu", weights_only=False)["net"]
        for group, model in models.items():
            weights = {k.removeprefix("module."): v for k, v in state[group].items()}
            missing = [k for k, v in model.named_parameters()
                       if k not in weights or weights[k].shape != v.shape]
            if missing:
                raise RuntimeError(f"Checkpoint incompatible with {group}: {missing[:12]}")
        print("Checkpoint: all inference parameters have matching weights", flush=True)
        return checkpoint_loader(models, optimizer, path, **kwargs)

    inference.load_checkpoint = checked_checkpoint

    device = "mps" if torch.backends.mps.is_available() else "cpu"
    inference.device = torch.device(device)
    print(f"Seed-VC device={device}, seed={p.get('seed', 0)}, steps={p['steps']}", flush=True)
    torch.manual_seed(p.get("seed", 0))
    # Override HF class loaders to local pinned snapshot paths, including the vocoder.
    from huggingface_hub import snapshot_download
    from modules.bigvgan.bigvgan import BigVGAN
    from transformers import AutoFeatureExtractor, WhisperModel

    for cls in (AutoFeatureExtractor, WhisperModel, BigVGAN):
        original = cls.from_pretrained

        def local_pretrained(name, *args, _original=original, _cls=cls, **kwargs):
            if name in manifest["revisions"]:
                name = snapshot_download(name, revision=manifest["revisions"][name],
                                         cache_dir=MODELS / "checkpoints", local_files_only=True)
            if _cls is WhisperModel:
                kwargs["torch_dtype"] = torch.float32
            return _original(name, *args, **kwargs)

        cls.from_pretrained = local_pretrained

    # Instrument existing solver/vocoder calls without changing upstream weights or generation options.
    track_inference(inference, progress,
                    synchronize=torch.mps.synchronize if device == "mps" else lambda: None)
    reference = folder / "reference-used.flac"
    if not reference.is_file():
        reference = folder / "reference.flac"
    args = argparse.Namespace(source=str(folder / "vocals.wav"), target=str(reference),
                              output=str(folder / "converted"), diffusion_steps=p["steps"],
                              length_adjust=1.0, inference_cfg_rate=0.7, f0_condition=True,
                              auto_f0_adjust=False, semi_tone_shift=0,
                              checkpoint=manifest["checkpoint"], config=manifest["config"], fp16=False)
    inference.main(args)
    progress.emit("正在保存转换后的人声")
    result = list((folder / "converted").glob("*.wav"))
    if len(result) != 1:
        raise RuntimeError("转换没有返回唯一音频文件")
    data, sr = sf.read(result[0])
    if not np.isfinite(data).all() or np.max(np.abs(data), initial=0) < 1e-6:
        raise RuntimeError("转换结果为空或包含无效采样")
    sf.write(folder / "converted.wav", data, sr, subtype="FLOAT")
    result[0].unlink()
    (folder / "converted").rmdir()
    info = {"device": device, "torch": torch.__version__, "sample_rate": sr}
    if device == "mps":
        info["mps_current_allocated_bytes"] = torch.mps.current_allocated_memory()
    (folder / "runtime.json").write_text(json.dumps(info, indent=2))


def mix(folder):
    import numpy as np
    import soundfile as sf
    from scipy.ndimage import uniform_filter1d
    from scipy.signal import correlate, correlation_lags

    p = json.loads((folder / "job.json").read_text())["params"]
    source, sr = sf.read(folder / "source.wav", always_2d=True)
    vocal, vr = sf.read(folder / "converted.wav", always_2d=True)
    dry, dr = sf.read(folder / "vocals.wav", always_2d=True)
    backing, br = sf.read(folder / "backing.wav", always_2d=True)
    if len({sr, vr, dr, br}) != 1:
        raise ValueError("人声与伴奏采样率不一致")
    n = len(source)

    def fit(data):
        return np.pad(data[:n], ((0, max(0, n - len(data))), (0, 0)))

    vocal, dry, backing = map(fit, (vocal, dry, backing))
    # Only correct a small, strongly evidenced envelope delay; never time-stretch the song.
    hop = 441

    def envelope(data):
        mono = np.mean(data, axis=1)
        mono = mono[:len(mono) // hop * hop].reshape(-1, hop)
        return np.sqrt(np.mean(mono * mono, axis=1))

    a, b = envelope(vocal), envelope(dry)
    a, b = a - a.mean(), b - b.mean()
    corr = correlate(a, b, mode="full", method="fft")
    lags = correlation_lags(len(a), len(b))
    sel = np.abs(lags) <= 10
    scores = corr[sel] / max(np.linalg.norm(a) * np.linalg.norm(b), 1e-12)
    best = int(np.argmax(scores))
    zero = scores[np.flatnonzero(lags[sel] == 0)[0]]
    lag = int(lags[sel][best]) if scores[best] > 0.65 and scores[best] > zero + 0.03 else 0
    shift = lag * hop
    if shift > 0:
        vocal = fit(vocal[shift:])
    elif shift < 0:
        vocal = fit(np.pad(vocal, ((-shift, 0), (0, 0))))

    # Preserve quiet singing/breaths; suppress only practically silent source windows.
    energy = np.sqrt(np.maximum(0, uniform_filter1d(np.mean(dry ** 2, axis=1), size=4410)))
    gate = uniform_filter1d((energy > 10 ** (-65 / 20)).astype(float), size=4410)
    vocal *= gate[:, None]
    sf.write(folder / "converted.wav", vocal, sr, subtype="FLOAT")
    vocal *= 10 ** (p["vocal_db"] / 20)
    backing *= 10 ** (p["backing_db"] / 20)
    mixed = vocal + backing  # mono converted voice broadcasts into the stereo backing.
    peak = float(np.max(np.abs(mixed)))
    gain = min(1, 0.98 / max(peak, 1e-8))
    mixed *= gain
    if not np.isfinite(mixed).all():
        raise ValueError("混音包含无效采样")
    (folder / "song").mkdir(exist_ok=True)
    sf.write(folder / "song/audio.flac", mixed, sr, subtype="PCM_24")
    (folder / "mix.json").write_text(json.dumps({"frames": n, "sample_rate": sr,
                                                 "alignment_shift_samples": shift,
                                                 "mix_gain": gain, "peak_before_gain": peak,
                                                 "silence_threshold_db": -65}, indent=2))


if __name__ == "__main__":
    stage, *args = sys.argv[1:]
    {"prepare": prepare, "separate": separate, "convert": convert, "mix": mix}[stage](
        *(Path(p).resolve() for p in args))
