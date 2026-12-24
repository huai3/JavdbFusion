const { core, mpv, event, http, file, preferences, console: iinaConsole } = iina;

const WINDOW_ID = "win_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
const CONFIG_PATH = "@data/config.json";

let closed = false;
let started = false;
let firstPoll = true;

function loadCompanionConfig() {
  const fallbackBase = String(preferences.get("baseUrl") || "http://127.0.0.1:18755").trim().replace(/\/+$/, "");
  try {
    if (file.exists(CONFIG_PATH)) {
      const raw = file.read(CONFIG_PATH);
      if (raw) {
        const parsed = JSON.parse(raw);
        const base = String(parsed.baseUrl || fallbackBase).trim().replace(/\/+$/, "");
        const token = String(parsed.token || "").trim();
        return { baseUrl: base || "http://127.0.0.1:18755", token };
      }
    }
  } catch (e) {
    iinaConsole.error("[JavdbFusion] Failed to read @data/config.json: " + e);
  }
  return { baseUrl: fallbackBase || "http://127.0.0.1:18755", token: "" };
}

function isLoopbackUrl(u) {
  return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/i.test(String(u || "").trim());
}

function applyPlaybackOptions(req) {
  if (!req) return;
  try { mpv.set("cache", true); } catch (e) {}
  try { mpv.set("demuxer-max-bytes", "150MiB"); } catch (e) {}
  try { mpv.set("demuxer-readahead-secs", 60); } catch (e) {}
  try { mpv.set("ontop", Boolean(req.onTop)); } catch (e) {}
  if (req.title) {
    try { mpv.set("force-media-title", String(req.title)); } catch (e) {}
  }
  const url = String(req.url || "").trim();
  if (url && !isLoopbackUrl(url)) {
    if (req.referer) {
      try { mpv.set("http-header-fields", "Referer: " + String(req.referer)); } catch (e) {}
    }
    if (req.userAgent) {
      try { mpv.set("user-agent", String(req.userAgent)); } catch (e) {}
    }
  }
}

function showOsd(req, prefix) {
  if (!req || !core.window || !core.window.loaded) return;
  const title = String(req.title || "").trim();
  const label = title ? (prefix + " " + title) : prefix;
  const suffix = req.onTop ? " · 置顶浮窗" : "";
  try { core.osd(label + suffix); } catch (e) {}
}

function handleCommand(payload) {
  if (closed || !payload || !payload.ok) return;
  const action = String(payload.action || "");
  const req = payload.req || null;
  if (action === "apply_meta" && req) {
    applyPlaybackOptions(req);
    showOsd(req, "🎬");
    return;
  }
  if (action === "open" && req && req.url) {
    applyPlaybackOptions(req);
    try {
      core.open(String(req.url));
      try { core.resume(); } catch (e) {}
      showOsd(req, "🎬 切换");
    } catch (e) {
      iinaConsole.error("[JavdbFusion] core.open failed: " + e);
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollLoop() {
  if (started) return;
  started = true;
  let backoffMs = 500;

  while (!closed) {
    const cfg = loadCompanionConfig();
    if (!cfg.token) {
      await sleep(3000);
      continue;
    }
    const url = cfg.baseUrl + "/api/player/plugin/poll?windowId=" + encodeURIComponent(WINDOW_ID) + (firstPoll ? "&first=1" : "");
    firstPoll = false;
    try {
      const res = await http.get(url, {
        headers: {
          "X-JF-Token": cfg.token,
          "Accept": "application/json"
        }
      });
      if (closed) break;
      if (res && res.statusCode === 200) {
        backoffMs = 500;
        let payload = res.data;
        if (!payload && res.text) {
          try { payload = JSON.parse(res.text); } catch (e) { payload = null; }
        }
        handleCommand(payload);
        continue;
      }
      if (res && res.statusCode === 401) {
        await sleep(5000);
        continue;
      }
    } catch (e) {
      // Companion may be restarting or offline; back off gently.
    }
    if (closed) break;
    await sleep(backoffMs);
    backoffMs = Math.min(backoffMs * 2, 4000);
  }
}

function notifyBye() {
  const cfg = loadCompanionConfig();
  if (!cfg.token) return;
  const url = cfg.baseUrl + "/api/player/plugin/bye?windowId=" + encodeURIComponent(WINDOW_ID);
  try {
    http.post(url, {
      headers: { "X-JF-Token": cfg.token },
      data: {}
    }).catch(() => {});
  } catch (e) {}
}

event.on("iina.window-loaded", () => {
  if (!closed) {
    pollLoop();
  }
});

event.on("iina.window-will-close", () => {
  closed = true;
  notifyBye();
});
