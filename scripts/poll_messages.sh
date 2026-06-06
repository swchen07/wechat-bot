#!/usr/bin/env bash
# ============================================================
# poll_messages.sh — WeChat 消息轮询发送器
#
# 轮询 output/messages/pending/ 下的 JSON 消息文件，
# 通过 HTTP POST 发送到本地 WeChat Bot Push 服务，
# 成功归入 sent/，失败归入 failed/。
#
# 用法:
#   ./scripts/wechat/poll_messages.sh
#   WECHAT_PUSH_URL=http://x:3001/send ./scripts/wechat/poll_messages.sh
#
# 消息 JSON 结构:
#   {
#     "time": "2026-06-01T15:22:22.498Z",
#     "from": "user",
#     "contact": { "roomName": "群名", "alias": "发送者" },
#     "text": "消息正文"
#   }
# ============================================================

set -euo pipefail

# ---- 路径解析 ----
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -L)"

# 支持外部传入 BIDSPIDER_ROOT，否则自动检测
if [[ -n "${BIDSPIDER_ROOT:-}" ]]; then
  PROJECT_DIR="$BIDSPIDER_ROOT"
else
  PROJECT_DIR="$(cd "$SCRIPT_DIR/../../.." && pwd -L)"
fi
PENDING_DIR="${PROJECT_DIR}/output/messages/pending"
SENT_DIR="${PROJECT_DIR}/output/messages/sent"
FAILED_DIR="${PROJECT_DIR}/output/messages/failed"
LOG_DIR="${PROJECT_DIR}/output/logs/wechat"
TIMESTAMP="$(date '+%Y-%m-%dT%H:%M:%S%z')"

# ---- 配置（环境变量优先，fallback 到默认值） ----
PUSH_URL="${WECHAT_PUSH_URL:-http://127.0.0.1:3001/send}"
PUSH_TOKEN="${WECHAT_PUSH_TOKEN:-}"
CURL_TIMEOUT="${WECHAT_CURL_TIMEOUT:-30}"

# ---- 日志 ----
mkdir -p "$LOG_DIR"
LOG_FILE="${LOG_DIR}/poll_$(date '+%Y-%m-%d').log"

log() {
  local level="$1"; shift
  printf "[%s] [%s] %s\n" "$(date '+%Y-%m-%d %H:%M:%S')" "$level" "$*" | tee -a "$LOG_FILE"
}

# ---- 目录准备 ----
mkdir -p "$PENDING_DIR" "$SENT_DIR" "$FAILED_DIR"

# ---- 统计 ----
total=0
success=0
failed=0
skipped=0

# ---- 轮询处理 ----
log INFO "轮询开始 | push_url=${PUSH_URL}"

for msg_file in "$PENDING_DIR"/*.json; do
  [ -f "$msg_file" ] || continue
  ((total++))
  filename="$(basename "$msg_file")"

  # ---- 解析 JSON 字段 ----
  # 需要 jq（macOS: brew install jq）
  if ! command -v jq &>/dev/null; then
    log ERROR "需要安装 jq: brew install jq"
    exit 1
  fi

  room_name=$(jq -r '.contact.roomName // ""' "$msg_file")
  text=$(jq -r '.text // ""' "$msg_file")
  msg_time=$(jq -r '.time // ""' "$msg_file")
  msg_from=$(jq -r '.from // "unknown"' "$msg_file")
  alias=$(jq -r '.contact.alias // ""' "$msg_file")

  # ---- 校验 ----
  if [ "$room_name" = "" ] || [ "$room_name" = "null" ]; then
    log WARN  "跳过 ${filename}: roomName 为空，非群消息当前不支持"
    echo '{"reason":"empty roomName","time":"'"${TIMESTAMP}"'"}' > "${FAILED_DIR}/${filename}.reason"
    mv "$msg_file" "${FAILED_DIR}/${filename}"
    ((skipped++))
    continue
  fi

  if [ "$text" = "" ] || [ "$text" = "null" ]; then
    log WARN  "跳过 ${filename}: text 为空"
    echo '{"reason":"empty text","time":"'"${TIMESTAMP}"'"}' > "${FAILED_DIR}/${filename}.reason"
    mv "$msg_file" "${FAILED_DIR}/${filename}"
    ((skipped++))
    continue
  fi

  # ---- 构造推送内容 ----
  # 直接发送纯文本正文
  formatted_text="$text"

  # ---- 发送 ----
  log INFO "发送 ${filename} → room=${room_name} | from=${msg_from} | alias=${alias} | text=${text:0:50}..."

  curl_args=(
    -s -o /dev/null -w "%{http_code}"
    -X POST "$PUSH_URL"
    -H "Content-Type: application/json; charset=utf-8"
    --max-time "$CURL_TIMEOUT"
  )

  if [ -n "$PUSH_TOKEN" ]; then
    curl_args+=(-H "Authorization: Bearer ${PUSH_TOKEN}")
  fi

  # JSON payload: pushServer 接受 room + messages 数组
  # asPdf=false 强制纯文本发送（不生成 PDF）
  payload=$(jq -n \
    --arg room "$room_name" \
    --arg text "$formatted_text" \
    '{room: $room, messages: [$text], asPdf: false}')

  http_code=$(curl "${curl_args[@]}" -d "$payload" 2>&1) || {
    log ERROR "发送 ${filename}: curl 执行失败"
    mv "$msg_file" "${FAILED_DIR}/${filename}"
    ((failed++))
    continue
  }

  # ---- 结果处理 ----
  if [ "$http_code" -ge 200 ] && [ "$http_code" -lt 300 ]; then
    mv "$msg_file" "${SENT_DIR}/${filename}"
    log OK    "${filename} → sent (HTTP ${http_code})"
    ((success++))
  elif [ "$http_code" -ge 400 ]; then
    mv "$msg_file" "${FAILED_DIR}/${filename}"
    log ERROR "${filename} → failed (HTTP ${http_code})"
    ((failed++))
  else
    # 3xx 重定向等，先标记失败
    mv "$msg_file" "${FAILED_DIR}/${filename}"
    log WARN  "${filename} → unexpected (HTTP ${http_code})"
    ((failed++))
  fi
done

# ---- 汇总 ----
log INFO "轮询结束 | total=${total} | success=${success} | failed=${failed} | skipped=${skipped}"
