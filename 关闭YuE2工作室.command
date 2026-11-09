#!/bin/bash

# 关闭从本项目目录启动的 YuE2 Studio（默认端口 8765）。
set -u

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
PID_FILE="$ROOT_DIR/logs/server.pid"
PORT=8765
TARGET_PIDS=""

add_pid() {
  local pid="$1"
  case "$pid" in
    ''|*[!0-9]*) return ;;
  esac
  case " $TARGET_PIDS " in
    *" $pid "*) ;;
    *) TARGET_PIDS="$TARGET_PIDS $pid" ;;
  esac
}

belongs_to_yue2() {
  local pid="$1"
  local process_dir command_line

  kill -0 "$pid" 2>/dev/null || return 1

  process_dir="$(/usr/sbin/lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | /usr/bin/sed -n 's/^n//p' | /usr/bin/head -n 1)"
  if [ "$process_dir" = "$ROOT_DIR" ]; then
    return 0
  fi

  command_line="$(/bin/ps -p "$pid" -o command= 2>/dev/null || true)"
  case "$command_line" in
    *"$ROOT_DIR"*|*"yue2-studio"*) return 0 ;;
  esac
  return 1
}

if [ -f "$PID_FILE" ]; then
  add_pid "$(/bin/cat "$PID_FILE" 2>/dev/null || true)"
fi

# PID 文件可能在异常退出或重复启动后失效，因此也核验实际监听端口的进程。
while IFS= read -r pid; do
  add_pid "$pid"
done <<EOF
$(/usr/sbin/lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true)
EOF

FOUND=0
STOPPED=0
for pid in $TARGET_PIDS; do
  if ! belongs_to_yue2 "$pid"; then
    continue
  fi

  FOUND=1
  echo "正在关闭 YuE2 Studio（PID ${pid}）……"
  /bin/kill -TERM "$pid" 2>/dev/null || true

  waited=0
  while kill -0 "$pid" 2>/dev/null && [ "$waited" -lt 20 ]; do
    /bin/sleep 1
    waited=$((waited + 1))
  done

  if kill -0 "$pid" 2>/dev/null; then
    echo "进程未能正常退出，正在强制关闭……"
    /bin/kill -KILL "$pid" 2>/dev/null || true
    /bin/sleep 1
  fi

  if kill -0 "$pid" 2>/dev/null; then
    echo "关闭失败：进程 $pid 仍在运行。"
  else
    STOPPED=1
    echo "已关闭 YuE2 Studio（PID ${pid}）。"
  fi
done

if [ "$FOUND" -eq 0 ]; then
  LISTENER_PID="$(/usr/sbin/lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | /usr/bin/head -n 1 || true)"
  if [ -n "$LISTENER_PID" ]; then
    echo "端口 $PORT 被其他程序占用（PID ${LISTENER_PID}），为避免误关，未处理。"
    exit 1
  fi
  echo "YuE2 Studio 当前没有运行。"
fi

if ! /usr/sbin/lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  /bin/rm -f "$PID_FILE"
  echo "端口 $PORT 已释放。"
  exit 0
fi

if [ "$STOPPED" -eq 1 ]; then
  echo "有进程仍在监听端口 $PORT，请检查后重试。"
fi
exit 1
