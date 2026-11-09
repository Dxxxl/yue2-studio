"""Restore the pinned, unmodified MLX engine before ``uv sync`` on a fresh clone.

The engine is an external dependency, not a submodule. Models and runtime state are never fetched here.
Existing source trees are checked, never overwritten. Run with --check for verification only.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = "https://github.com/ianiv/mlx-Yue.git"
REVISION = "1332b148bf5588c357a14323a03c9b9e9f2b2737"
SPARSE_PATHS = ("examples", "src", "vendor/yue")


def git(*args, cwd=None):
    return subprocess.run(["git", "-c", "http.version=HTTP/1.1", *args], cwd=cwd,
                          check=True, capture_output=True, text=True,
                          env={**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_LFS_SKIP_SMUDGE": "1"},
                          timeout=180)


def restore(*, check=False):
    target = ROOT / "vendor/mlx-Yue"
    if target.exists():
        current = git("rev-parse", "HEAD", cwd=target).stdout.strip()
        if current != REVISION or git("status", "--porcelain", cwd=target).stdout.strip():
            raise RuntimeError("The local engine differs from the pinned source; "
                               "preserve your changes first.")
        print(f"MLX engine ready: {REVISION}")
        return
    if check:
        raise RuntimeError("MLX engine missing. Run python3 scripts/bootstrap_sources.py before uv sync.")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".mlx-yue-", dir=target.parent) as tmp:
        checkout = Path(tmp) / "source"
        git("clone", "--filter=blob:none", "--no-checkout", REPOSITORY, str(checkout))
        git("fetch", "--depth=1", "origin", REVISION, cwd=checkout)
        git("sparse-checkout", "set", *SPARSE_PATHS, cwd=checkout)
        git("checkout", "--detach", REVISION, cwd=checkout)
        if git("rev-parse", "HEAD", cwd=checkout).stdout.strip() != REVISION:
            raise RuntimeError("Engine revision verification failed")
        os.rename(checkout, target)
    print(f"Restored MLX engine: {REVISION}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify existing sources without downloading")
    restore(check=parser.parse_args().check)
