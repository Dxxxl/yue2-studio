"""Install the optional voice runtime without changing the studio environment.

Run: source env.sh && .venv/bin/python scripts/setup_voice.py
"""
import io
import os
import shutil
import subprocess
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
REVISION = "51383efd921027683c89e5348211d93ff12ac2a8"


def main():
    dest = ROOT / "vendor/seed-vc"
    if not (dest / "UPSTREAM_REVISION").is_file():
        data = urllib.request.urlopen(
            f"https://codeload.github.com/Plachtaa/seed-vc/zip/{REVISION}", timeout=180).read()
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            prefix = archive.namelist()[0]
            for entry in archive.infolist():
                rel = PurePosixPath(entry.filename).relative_to(prefix)
                if entry.is_dir() or not rel.parts:
                    continue
                if ".." in rel.parts:
                    raise ValueError("Invalid archive path")
                target = dest / str(rel)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.read(entry))
        (dest / "UPSTREAM_REVISION").write_text(REVISION + "\n")
    if (dest / "UPSTREAM_REVISION").read_text().strip() != REVISION:
        raise RuntimeError("Unexpected Seed-VC revision; refusing to overwrite local code")
    uv = ROOT / "runtime/bin/uv"
    uv = str(uv) if uv.is_file() else shutil.which("uv")
    if not uv:
        raise RuntimeError("uv not found")
    env = os.environ.copy()
    env.update(UV_CACHE_DIR=str(ROOT / "cache/uv"), UV_PYTHON_INSTALL_DIR=str(ROOT / "runtime/python"))
    python = ROOT / "runtime/seed-vc-venv/bin/python"
    if not python.is_file():
        subprocess.run([uv, "venv", "--python", "3.10", str(python.parent.parent)], env=env, check=True)
    subprocess.run([uv, "pip", "install", "--python", str(python), "-r",
                    str(ROOT / "scripts/voice-requirements.txt")], env=env, check=True)
    subprocess.run([str(python), str(ROOT / "scripts/prepare_voice_models.py")], env=env, check=True)
    print("我的音色：环境与模型已就绪，重新启动工作台即可使用。")


if __name__ == "__main__":
    main()
