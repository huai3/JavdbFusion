#!/usr/bin/env bash
set -euo pipefail

LABEL="com.huai.javdb-companion"
APP_DIR="${HOME}/Library/Application Support/javdb-companion"
BIN_PATH="${APP_DIR}/javdb-companion"
PLIST_PATH="${HOME}/Library/LaunchAgents/${LABEL}.plist"
CFG_DIR="${HOME}/.config/javdb-companion"
CACHE_DIR="${HOME}/.cache/javdb-companion/media"
DOMAIN="gui/$(id -u)"

echo "==> 停止并卸载 launchd 服务 (${LABEL})..."
launchctl bootout "${DOMAIN}/${LABEL}" >/dev/null 2>&1 || true

if [[ -f "${PLIST_PATH}" ]]; then
  rm -f "${PLIST_PATH}"
  echo "已删除: ${PLIST_PATH}"
fi

if [[ -f "${BIN_PATH}" ]]; then
  rm -f "${BIN_PATH}"
  echo "已删除: ${BIN_PATH}"
fi

if [[ -d "${APP_DIR}" ]] && [[ -z "$(ls -A "${APP_DIR}")" ]]; then
  rmdir "${APP_DIR}"
fi

echo ""
echo "✅ javdb-companion 服务已卸载。"
echo "以下用户数据已保留，如需彻底清理请手动删除："
echo "  配置与 Token: ${CFG_DIR}"
echo "  媒体缓存目录: ${CACHE_DIR}"
