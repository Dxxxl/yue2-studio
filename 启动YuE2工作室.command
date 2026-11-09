#!/bin/bash
set -e
cd "$(dirname "$0")"
source ./env.sh
if /usr/bin/curl -fsS --max-time 2 http://127.0.0.1:8765/api/status >/dev/null 2>&1; then
  /usr/bin/open http://127.0.0.1:8765
  exit 0
fi
exec .venv/bin/yue2-studio --host 127.0.0.1 --port 8765 --open
