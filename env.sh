#!/bin/bash
YUE2_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export YUE2_STUDIO_HOME="$YUE2_ROOT"
export PATH="$YUE2_ROOT/runtime/bin:$PATH"
export UV_CACHE_DIR="$YUE2_ROOT/cache/uv"
export UV_PYTHON_INSTALL_DIR="$YUE2_ROOT/runtime/python"
export HF_HOME="$YUE2_ROOT/cache/huggingface"
export XDG_CACHE_HOME="$YUE2_ROOT/cache/xdg"
export MLX_ENABLE_TF32=0
export HF_HUB_DISABLE_TELEMETRY=1
export DO_NOT_TRACK=1
