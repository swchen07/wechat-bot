#!/usr/bin/env zsh
set -uo pipefail

SCRIPT_DIR="${0:A:h}"

# 支持外部传入 PACKAGE_ROOT，否则自动检测
if [[ -n "${PACKAGE_ROOT:-}" ]]; then
  PACKAGE_DIR="$PACKAGE_ROOT"
elif [[ -f "$SCRIPT_DIR/../package.json" ]]; then
  PACKAGE_DIR="$(cd "$SCRIPT_DIR/.." && pwd -L)"
else
  PACKAGE_DIR="$(cd "$SCRIPT_DIR/../../../" && pwd -L)"
fi

# 支持外部传入 BIDSPIDER_ROOT（共享 output 等），否则自动检测
if [[ -n "${BIDSPIDER_ROOT:-}" ]]; then
  PROJECT_DIR="$BIDSPIDER_ROOT"
else
  PROJECT_DIR="$(cd "$SCRIPT_DIR/../../.." && pwd -L)"
fi

OUTPUT_DIR="${PROJECT_DIR}/output"
LOG_DIR="${OUTPUT_DIR}/logs/wechat-bot"
LOG_PREFIX="${WECHAT_LOG_PREFIX:-wechat-bot}"
NOHUP_BIN="/usr/bin/nohup"
PUSH_PORT="${WECHAT_PUSH_PORT:-3001}"
REPLY_SERVICE="${WECHAT_REPLY_SERVICE:-deepseek}"
BOT_DIR="$PACKAGE_DIR"

if [[ $# -gt 0 && "$1" != -* ]]; then
  LOG_DIR="$1"
  shift
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --service)
      if [[ $# -lt 2 ]]; then
        echo "Missing value for --service" >&2
        exit 1
      fi
      REPLY_SERVICE="$2"
      shift 2
      ;;
    --log-dir)
      if [[ $# -lt 2 ]]; then
        echo "Missing value for --log-dir" >&2
        exit 1
      fi
      LOG_DIR="$2"
      shift 2
      ;;
    *)
      echo "Usage: $0 [log_dir] [--service reply_service] [--log-dir log_dir]" >&2
      exit 1
      ;;
  esac
done

if [[ "$LOG_DIR" != /* ]]; then
  LOG_DIR="$PROJECT_DIR/$LOG_DIR"
fi
mkdir -p "$LOG_DIR"
LOG_DIR="${LOG_DIR:A}"
LOG_FILE="$LOG_DIR/${LOG_PREFIX}_$(date '+%Y-%m-%d').log"

pkill -f "node ./cli.js --serve" 2>/dev/null || true
pkill -f "node ./cli.js start --serve" 2>/dev/null || true
pkill -f "node ./cli.js agent --im wechat --agent" 2>/dev/null || true
pkill -f "npm run start -- --serve" 2>/dev/null || true
port_pids=("${(@f)$(lsof -tiTCP:"$PUSH_PORT" -sTCP:LISTEN 2>/dev/null)}")
for pid in "${port_pids[@]}"; do
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
  fi
done

case "$REPLY_SERVICE" in
  hermes|pi|openclaw)
    START_ARGS=(agent --im wechat --agent "$REPLY_SERVICE")
    ;;
  *)
    START_ARGS=(start --serve "$REPLY_SERVICE")
    ;;
esac

"$NOHUP_BIN" zsh -c '
  set -uo pipefail
  bot_dir="$1"
  shift

  export PATH="/opt/homebrew/bin:$PATH"
  cd "$bot_dir" || exit 1
  exec node ./cli.js "$@"
' wechat-bot "$BOT_DIR" "${START_ARGS[@]}" </dev/null >> "$LOG_FILE" 2>&1 &
BOT_PID=$!

for _ in {1..20}; do
  if ! kill -0 "$BOT_PID" 2>/dev/null; then
    echo "Failed to start wechat-bot. Check log: $LOG_FILE" >&2
    exit 1
  fi
  if curl --noproxy '*' --silent --fail "http://127.0.0.1:$PUSH_PORT/health" >/dev/null; then
    break
  fi
  sleep 0.5
done

if ! curl --noproxy '*' --silent --fail "http://127.0.0.1:$PUSH_PORT/health" >/dev/null; then
  echo "wechat-bot started but /health is unavailable. Check log: $LOG_FILE" >&2
  exit 1
fi

echo "Started wechat-bot in background. PID: $BOT_PID"
echo "Reply service: $REPLY_SERVICE"
echo "Log dir: $LOG_DIR"
echo "Today's log: $LOG_FILE"
