#!/usr/bin/env bash
# ============================================================
# sync_cron.sh — 将 cron.yaml 中的声明式任务同步到 OpenClaw
#
# 用法:
#   ./scripts/wechat/sync_cron.sh            # 同步所有任务
#   ./scripts/wechat/sync_cron.sh --dry-run  # 仅预览，不实际操作
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -L)"
CONFIG_FILE="${CRON_CONFIG_FILE:-$HOME/LocalDocs/OpenClawSpace/wechat-bot-0/cron.yaml}"

DRY_RUN=false
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
fi

if [[ ! -f "$CONFIG_FILE" ]]; then
  echo "Config file not found: $CONFIG_FILE" >&2
  exit 1
fi

# 用 openclaw cron 子命令管理
echo "=== 当前 Gateway 中的 cron 任务 ==="
openclaw cron list --agent wechat-bot-0 2>/dev/null || echo "(无法列出，请检查 openclaw CLI)"

echo ""
echo "=== 配置文件: $CONFIG_FILE ==="
cat "$CONFIG_FILE"

echo ""
if $DRY_RUN; then
  echo "[DRY-RUN] 以上为配置预览，未执行同步。"
else
  echo "提示: 当前 cron 通过 openclaw CLI 或 OpenClaw 对话管理。"
  echo "修改此文件后，在 OpenClaw 对话中说: 同步 cron.yaml 到 Gateway"
  echo "或直接使用 openclaw cron add/update/remove 命令。"
fi
