#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PLUGIN_SRC="$(cd "${SCRIPT_DIR}/../iina-plugin" && pwd)"
PLUGIN_ID="com.javdbfusion.companion"
IINA_PLUGINS_DIR="${HOME}/Library/Application Support/com.colliderli.iina/plugins"
PLUGIN_DST="${IINA_PLUGINS_DIR}/${PLUGIN_ID}.iinaplugin"
PLUGIN_DATA_DIR="${IINA_PLUGINS_DIR}/.data/${PLUGIN_ID}"
COMPANION_CFG="${HOME}/.config/javdb-companion/config.json"

if [[ ! -d "${PLUGIN_SRC}" ]]; then
  echo "Plugin source directory not found: ${PLUGIN_SRC}" >&2
  exit 1
fi

mkdir -p "${PLUGIN_DST}" "${PLUGIN_DATA_DIR}"
cp "${PLUGIN_SRC}/Info.json" "${PLUGIN_DST}/Info.json"
cp "${PLUGIN_SRC}/index.js" "${PLUGIN_DST}/index.js"

if [[ -f "${COMPANION_CFG}" ]]; then
  python3 - "${COMPANION_CFG}" "${PLUGIN_DATA_DIR}/config.json" <<'PY'
import json, os, sys
src, dst = sys.argv[1], sys.argv[2]
with open(src, "r", encoding="utf-8") as f:
    cfg = json.load(f)
listen = str(cfg.get("listenAddr") or "127.0.0.1:18755").strip()
if not listen.startswith("http://") and not listen.startswith("https://"):
    listen = "http://" + listen
token = str(cfg.get("token") or "").strip()
tmp = dst + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump({"baseUrl": listen, "token": token}, f, indent=2)
os.chmod(tmp, 0o600)
os.replace(tmp, dst)
PY
  chmod 600 "${PLUGIN_DATA_DIR}/config.json"
  echo "Synced companion address & token (0600) into IINA plugin data directory."
else
  echo "Warning: ${COMPANION_CFG} not found yet. Run install-launchd.sh first, then re-run this script."
fi

echo ""
echo "Installed IINA plugin: ${PLUGIN_DST}"
echo "Next steps:"
echo "  1. Restart IINA (Cmd+Q then reopen)"
echo "  2. In IINA -> Settings -> Plugins, enable 'JavdbFusion Companion' if not already enabled"
