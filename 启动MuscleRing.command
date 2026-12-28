#!/bin/zsh
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ ! -f dist/index.html ]]; then
  print "缺少构建文件。请先运行 npm ci --ignore-scripts 和 npm run build。"
  read "?按回车退出"
  exit 1
fi
# Reuse the installed project environment before resolving a temporary one.
export PATH="$HOME/.local/bin:$PATH"
base=http://localhost:8000
function mr_fetch() {
  curl -q --noproxy '*' --silent --fail --max-time 3 "http://127.0.0.1:8000$1"
}
function mr_healthy() {
  local info
  info=$(mr_fetch /api/v1/health) || return 1
  [[ "$info" == *'"ok":true'* && "$info" == *'"workoutAgent":'* && "$info" == *'"promptVersion":'* ]]
}
function mr_frontend_ready() {
  local asset
  mr_fetch / | cmp -s dist/index.html - || return 1
  for asset in "${(@f)$(grep -Eo '/assets/[[:alnum:]_.-]+\.(js|css)' dist/index.html)}"; do
    [[ -n "$asset" ]] && mr_fetch "$asset" | cmp -s "dist$asset" - || return 1
  done
}
function mr_open() {
  print "首页与入口资源已核对。请在原浏览器打开 $base/"
  open "$base/" || print "请复制上述地址到浏览器。"
}
function mr_listener() {
  lsof -nP -a -iTCP:8000 -sTCP:LISTEN -t 2>/dev/null || true
}
function mr_owns_listener() {
  local pid=$1 cwd args
  [[ $pid == <-> && $(mr_listener) == "$pid" ]] || return 1
  cwd=$(lsof -a -u "$(id -u)" -p "$pid" -d cwd -Fn 2>/dev/null) || return 1
  [[ "$cwd" == *$'\n'"n${PWD:A}" ]] || return 1
  args=$(ps -ww -p "$pid" -o command=) || return 1
  [[ "$args " == *" -m uvicorn backend.app:app --host 127.0.0.1 --port 8000 "* ]]
}
function mr_stop_with_message() {
  print -u2 -- "$1"
  if [[ -t 0 ]]; then read "?按回车退出" || true; fi
  exit 1
}

runner=()
if [[ -x .venv/bin/python ]] && command -v node >/dev/null 2>&1 &&
   .venv/bin/python -c 'import uvicorn, fastapi, pydantic_ai, ag_ui' 2>/dev/null; then
  runner=(node scripts/run-backend.mjs)
elif command -v uv >/dev/null 2>&1; then
  extra=()
  if [[ -f .env ]]; then extra=(--env-file .env); fi
  export MUSCLERING_WORKOUT_AGENT=1
  runner=(uv run --no-project --python 3.12 --with-requirements backend/requirements.txt --with-requirements backend/requirements-agent-lab.txt "${extra[@]}" python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000 --no-access-log)
else
  mr_stop_with_message "需要 uv 来准备 Python 环境。请按 README 安装 uv。"
fi

old_pid=$(mr_listener)
if [[ -n "$old_pid" ]]; then
  mr_healthy || mr_stop_with_message "8000 端口已占用，无法确认是 MuscleRing，未停止任何进程。"
  if mr_frontend_ready; then mr_open; exit 0; fi
  sleep 1
  if mr_frontend_ready; then mr_open; exit 0; fi
  mr_owns_listener "$old_pid" || mr_stop_with_message "无法核对旧服务归属。请在原 MuscleRing 服务窗口按 Ctrl+C，再双击此文件。"
  print "旧服务无法完整返回页面，正在重启本项目的本地服务…"
  kill -TERM "$old_pid" || mr_stop_with_message "无法停止旧服务，请在原服务窗口按 Ctrl+C。"
  for attempt in {1..30}; do
    [[ -n $(mr_listener) ]] || break
    sleep 0.25
  done
  [[ -z $(mr_listener) ]] || mr_stop_with_message "旧服务仍在退出，请稍后再双击。"
fi
print "正在启动 MuscleRing，请保持此窗口打开。按 Ctrl+C 可停止服务。"
(
  for attempt in {1..60}; do
    if mr_healthy && mr_frontend_ready; then mr_open; exit 0; fi
    sleep 0.5
  done
  print -u2 "首页或入口资源尚未就绪，请检查本窗口中的服务日志。"
) &
exec "${runner[@]}"
