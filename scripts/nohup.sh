#!/usr/bin/env zsh
# ============================================================
# nohup.sh — 后台启动 WeChat 消息轮询器
#
# 用法:
#   ./packages/wechat-bot/scripts/nohup.sh [log_dir]
# ============================================================

set -uo pipefail

SCRIPT_DIR="${0:A:h}"

# 支持外部传入 BIDSPIDER_ROOT，否则自动检测
if [[ -n "${BIDSPIDER_ROOT:-}" ]]; then
  PROJECT_DIR="$BIDSPIDER_ROOT"
else
  PROJECT_DIR="$(cd "$SCRIPT_DIR/../../.." && pwd -L)"
fi
LOG_DIR="${1:-$PROJECT_DIR/output/logs/cron}"
LOG_PREFIX="${RUN_LOG_PREFIX:-poller}"
NOHUP_BIN="/usr/bin/nohup"

if [[ $# -gt 1 ]]; then
  echo "Usage: $0 [log_dir]" >&2
  exit 1
fi

cd "$PROJECT_DIR"
if [[ "$LOG_DIR" != /* ]]; then
  LOG_DIR="$PROJECT_DIR/$LOG_DIR"
fi
mkdir -p "$LOG_DIR"
LOG_DIR="${LOG_DIR:A}"

# 先停掉旧实例
pkill -f "wechat-bot/scripts/run_poller\.sh" 2>/dev/null || true

"$NOHUP_BIN" zsh -c '
  set -uo pipefail
  project_dir="$1"
  log_dir="$2"
  log_prefix="$3"

  cd "$project_dir" || exit 1
  ./packages/wechat-bot/scripts/run_poller.sh 2>&1 | while IFS= read -r line; do
    log_file="$log_dir/${log_prefix}_$(date "+%Y-%m-%d").log"
    printf "%s\n" "$line" >> "$log_file"
  done
' run-log "$PROJECT_DIR" "$LOG_DIR" "$LOG_PREFIX" >/dev/null 2>&1 &

echo "Started packages/wechat-bot/scripts/run_poller.sh in background. PID: $!"
echo "Log dir: $LOG_DIR"
