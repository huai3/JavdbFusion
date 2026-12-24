#!/usr/bin/env bash
set -euo pipefail

LABEL="com.huai.javdb-companion"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SRC_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

APP_DIR="${HOME}/Library/Application Support/javdb-companion"
BIN_PATH="${APP_DIR}/javdb-companion"
PLIST_PATH="${HOME}/Library/LaunchAgents/${LABEL}.plist"
LOG_PATH="${HOME}/Library/Logs/javdb-companion.log"
CFG_PATH="${HOME}/.config/javdb-companion/config.json"

if ! command -v go >/dev/null 2>&1; then
  echo "错误：未找到 go 命令，请先安装 Go（>= 1.22）。" >&2
  exit 1
fi

echo "==> 创建安装目录: ${APP_DIR}"
mkdir -p "${APP_DIR}" "${HOME}/Library/LaunchAgents" "${HOME}/Library/Logs"
chmod 700 "${APP_DIR}"

echo "==> 编译 javdb-companion..."
(
  cd "${SRC_DIR}"
  go build -trimpath -ldflags="-s -w" -o "${BIN_PATH}" .
)
chmod 755 "${BIN_PATH}"

echo "==> 生成 launchd 配置: ${PLIST_PATH}"
cat > "${PLIST_PATH}" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>

  <key>ProgramArguments</key>
  <array>
    <string>${BIN_PATH}</string>
  </array>

  <key>WorkingDirectory</key>
  <string>${APP_DIR}</string>

  <key>RunAtLoad</key>
  <true/>

  <key>KeepAlive</key>
  <true/>

  <key>StandardOutPath</key>
  <string>${LOG_PATH}</string>

  <key>StandardErrorPath</key>
  <string>${LOG_PATH}</string>

  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
</dict>
</plist>
EOF

echo "==> 初始化配置与 API Token..."
TOKEN="$("${BIN_PATH}" --print-token)"
if [[ -z "${TOKEN}" ]]; then
  echo "错误：未能生成或读取 API Token。" >&2
  exit 1
fi

LISTEN_ADDR="127.0.0.1:18755"
if [[ -f "${CFG_PATH}" ]] && command -v python3 >/dev/null 2>&1; then
  LISTEN_ADDR="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("listenAddr") or "127.0.0.1:18755")' "${CFG_PATH}" 2>/dev/null || echo "127.0.0.1:18755")"
fi

echo "==> 加载 launchd 服务..."
DOMAIN="gui/$(id -u)"
launchctl bootout "${DOMAIN}/${LABEL}" >/dev/null 2>&1 || true
launchctl bootstrap "${DOMAIN}" "${PLIST_PATH}"
launchctl kickstart -k "${DOMAIN}/${LABEL}" >/dev/null 2>&1 || true

echo "==> 自检服务与 Token 一致性..."
sleep 0.6
if curl -fsS --max-time 5 -H "X-JF-Token: ${TOKEN}" "http://${LISTEN_ADDR}/api/status" >/dev/null 2>&1; then
  echo "✅ 自检通过：Token 与运行中服务一致"
else
  echo "⚠️  自检失败：未能通过 Token 验证访问 http://${LISTEN_ADDR}/api/status（请检查服务状态与日志：${LOG_PATH}）" >&2
fi

echo ""
echo "✅ javdb-companion 已安装并启动（开机自启已启用）"
echo "------------------------------------------------------------"
echo "服务地址 : http://${LISTEN_ADDR}"
echo "API Token: ${TOKEN}"
echo "配置文件 : ${CFG_PATH}"
echo "日志文件 : ${LOG_PATH}"
echo "------------------------------------------------------------"
echo "请将上述「服务地址」和「API Token」填入 JavdbFusion 脚本设置中。"
echo "卸载命令 : ${SCRIPT_DIR}/uninstall-launchd.sh"
