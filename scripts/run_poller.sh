#!/usr/bin/env bash
# ============================================================
# run_poller.sh — WeChat 消息轮询守护进程
#
# 无限循环调用 poll_messages.sh，类似 scripts/spider/run.sh 模式。
# 用法:
#   ./packages/wechat-bot/scripts/run_poller.sh
#   POLL_INTERVAL_SECONDS=30 ./packages/wechat-bot/scripts/run_poller.sh
# ============================================================

set -uo pipefail

exec </dev/null

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -L)"

# 支持外部传入 BIDSPIDER_ROOT，否则自动检测
if [[ -n "${BIDSPIDER_ROOT:-}" ]]; then
  PROJECT_DIR="$BIDSPIDER_ROOT"
else
  PROJECT_DIR="$(cd "$SCRIPT_DIR/../../.." && pwd -L)"
fi
POLL_SCRIPT="${SCRIPT_DIR}/poll_messages.sh"
INTERVAL_SECONDS="${POLL_INTERVAL_SECONDS:-60}"

cd "$PROJECT_DIR"

if [[ ! -x "$POLL_SCRIPT" ]]; then
  echo "Missing executable: $POLL_SCRIPT" >&2
  exit 1
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] WeChat poller started | interval=${INTERVAL_SECONDS}s"
echo "  pending dir: ${PROJECT_DIR}/output/messages/pending"
echo "  push url:    ${WECHAT_PUSH_URL:-http://127.0.0.1:3001/send}"

while true; do
  "$POLL_SCRIPT"
  sleep "$INTERVAL_SECONDS"
done
