package media

import (
	"fmt"
	"html"
	"net/http"
	"net/url"
	"strings"
)

// ServePlayerPage serves a self-contained dark cinema player page on the local
// companion origin so playback is unaffected by third-party site CSP rules.
func (e *Engine) ServePlayerPage(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	id, exp, sig, ok := e.VerifyStreamQuery(r)
	if !ok {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	rawCode := strings.TrimSpace(r.URL.Query().Get("code"))
	rawCode = strings.NewReplacer("\r", " ", "\n", " ", "\t", " ").Replace(rawCode)
	displayCode := rawCode
	if displayCode == "" {
		displayCode = "本地影院播放"
	}

	escapedCode := html.EscapeString(displayCode)
	streamPath := fmt.Sprintf(
		"/media/stream?id=%s&exp=%s&sig=%s",
		url.QueryEscape(id),
		url.QueryEscape(exp),
		url.QueryEscape(sig),
	)
	escapedStreamSrc := html.EscapeString(streamPath)

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")

	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}

	w.WriteHeader(http.StatusOK)
	_, _ = fmt.Fprintf(w, playerPageHTMLTemplate, escapedCode, escapedCode, escapedStreamSrc)
}

const playerPageHTMLTemplate = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>%s · 本地影院</title>
<style>
  *, *::before, *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  :root {
    --bg: #000000;
    --bar-bg: rgba(18, 18, 20, 0.72);
    --bar-border: rgba(255, 255, 255, 0.12);
    --text: #f5f5f7;
    --muted: rgba(245, 245, 247, 0.62);
    --badge-bg: rgba(48, 209, 88, 0.14);
    --badge-border: rgba(48, 209, 88, 0.38);
    --badge-text: #4ee477;
    --btn-bg: rgba(255, 255, 255, 0.08);
    --btn-hover: rgba(255, 255, 255, 0.18);
    --btn-active: #f5f5f7;
    --btn-active-text: #0b0b0d;
  }

  html, body {
    width: 100%%;
    height: 100%%;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }

  .stage {
    position: relative;
    width: 100%%;
    height: 100%%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: radial-gradient(circle at 50%% 35%%, #141417 0%%, #000000 72%%);
  }

  video#v {
    width: 100%%;
    height: 100%%;
    max-width: 100vw;
    max-height: 100vh;
    object-fit: contain;
    background: #000;
    outline: none;
  }

  .topbar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 48px;
    padding: 8px 16px;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.78) 0%%, rgba(0, 0, 0, 0.34) 70%%, rgba(0, 0, 0, 0) 100%%);
    transition: opacity 0.28s ease, transform 0.28s ease;
  }

  .topbar-inner {
    width: 100%%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 6px 12px;
    border-radius: 12px;
    background: var(--bar-bg);
    border: 1px solid var(--bar-border);
    backdrop-filter: blur(18px) saturate(150%%);
    -webkit-backdrop-filter: blur(18px) saturate(150%%);
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
  }

  .stage.idle .topbar {
    opacity: 0;
    transform: translateY(-8px);
    pointer-events: none;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .code {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 42vw;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--badge-text);
    background: var(--badge-bg);
    border: 1px solid var(--badge-border);
    white-space: nowrap;
  }

  .controls {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .rates {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.06);
  }

  .rate-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    padding: 4px 8px;
    border-radius: 6px;
    cursor: pointer;
    transition: background 0.16s ease, color 0.16s ease;
  }

  .rate-btn:hover {
    background: var(--btn-hover);
    color: var(--text);
  }

  .rate-btn.active {
    background: var(--btn-active);
    color: var(--btn-active-text);
  }

  .hints {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
  }

  .hints kbd {
    display: inline-block;
    padding: 1px 5px;
    margin-right: 3px;
    border-radius: 4px;
    font-family: ui-monospace, "SF Mono", Menlo, monospace;
    font-size: 10px;
    color: var(--text);
    background: var(--btn-bg);
    border: 1px solid rgba(255, 255, 255, 0.14);
  }

  .hud {
    position: fixed;
    top: 50%%;
    left: 50%%;
    transform: translate(-50%%, -50%%) scale(0.96);
    z-index: 30;
    padding: 9px 16px;
    border-radius: 999px;
    background: rgba(18, 18, 20, 0.8);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    color: var(--text);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.02em;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.18s ease, transform 0.18s ease;
  }

  .hud.show {
    opacity: 1;
    transform: translate(-50%%, -50%%) scale(1);
  }

  .error-card {
    position: fixed;
    top: 50%%;
    left: 50%%;
    transform: translate(-50%%, -50%%) scale(0.97);
    z-index: 35;
    width: min(360px, calc(100vw - 32px));
    padding: 22px 24px;
    border-radius: 16px;
    background: rgba(24, 24, 28, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(20px) saturate(140%%);
    -webkit-backdrop-filter: blur(20px) saturate(140%%);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.58);
    text-align: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s ease, transform 0.2s ease;
  }

  .error-card.show {
    opacity: 1;
    transform: translate(-50%%, -50%%) scale(1);
    pointer-events: auto;
  }

  .error-title {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--text);
    line-height: 1.45;
  }

  .error-desc {
    margin-top: 6px;
    font-size: 12.5px;
    color: var(--muted);
    line-height: 1.5;
  }

  .retry-btn {
    margin-top: 16px;
    appearance: none;
    border: 1px solid rgba(255, 255, 255, 0.18);
    background: var(--btn-active);
    color: var(--btn-active-text);
    font-size: 13px;
    font-weight: 600;
    padding: 8px 20px;
    border-radius: 999px;
    cursor: pointer;
    transition: opacity 0.16s ease, transform 0.16s ease;
  }

  .retry-btn:hover {
    opacity: 0.9;
  }

  .retry-btn:active {
    transform: scale(0.97);
  }

  @media (max-width: 720px) {
    .hints {
      display: none;
    }
    .code {
      max-width: 50vw;
    }
  }
</style>
</head>
<body>
<div class="stage" id="stage">
  <header class="topbar" id="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <span class="code">%s</span>
        <span class="badge" id="cache-badge">⚡ 本地分片秒拖缓存</span>
      </div>
      <div class="controls">
        <div class="rates" role="group" aria-label="播放倍速">
          <button type="button" class="rate-btn" data-rate="0.75">0.75x</button>
          <button type="button" class="rate-btn" data-rate="1">1x</button>
          <button type="button" class="rate-btn" data-rate="1.25">1.25x</button>
          <button type="button" class="rate-btn" data-rate="1.5">1.5x</button>
          <button type="button" class="rate-btn" data-rate="2">2x</button>
        </div>
        <div class="hints" aria-label="快捷键提示">
          <span><kbd>Space</kbd>播放/暂停</span>
          <span><kbd>←</kbd><kbd>→</kbd>±5s</span>
          <span><kbd>F</kbd>全屏</span>
        </div>
      </div>
    </div>
  </header>

  <video id="v" controls autoplay playsinline preload="auto" src="%s"></video>
  <div class="error-card" id="error-card" role="alert" hidden>
    <div class="error-title">视频流加载失败，可能源站节点临时波动</div>
    <div class="error-desc">请点击下方按钮重试加载</div>
    <button type="button" class="retry-btn" id="retry-btn">重新加载</button>
  </div>
  <div class="hud" id="hud" aria-live="polite"></div>
</div>
<script>
(function () {
  var RATE_KEY = "jf_player_rate";
  var VOL_KEY = "jf_player_volume";
  var MUTED_KEY = "jf_player_muted";
  var stage = document.getElementById("stage");
  var video = document.getElementById("v");
  var topbar = document.getElementById("topbar");
  var hud = document.getElementById("hud");
  var cacheBadge = document.getElementById("cache-badge");
  var errorCard = document.getElementById("error-card");
  var retryBtn = document.getElementById("retry-btn");
  var streamSrc = video.getAttribute("src") || "";
  var rateButtons = Array.prototype.slice.call(document.querySelectorAll(".rate-btn"));
  var idleTimer = null;
  var hudTimer = null;
  var hoverBar = false;

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function writeStorage(key, val) {
    try {
      window.localStorage.setItem(key, String(val));
    } catch (_) {}
  }

  function showHud(text) {
    hud.textContent = text;
    hud.classList.add("show");
    if (hudTimer) clearTimeout(hudTimer);
    hudTimer = setTimeout(function () {
      hud.classList.remove("show");
    }, 900);
  }

  function syncRateButtons(rate) {
    rateButtons.forEach(function (btn) {
      var val = parseFloat(btn.getAttribute("data-rate"));
      btn.classList.toggle("active", Math.abs(val - rate) < 0.001);
    });
  }

  function applyRate(rate, announce) {
    if (!isFinite(rate) || rate < 0.5 || rate > 4) rate = 1;
    video.defaultPlaybackRate = rate;
    video.playbackRate = rate;
    syncRateButtons(rate);
    writeStorage(RATE_KEY, rate);
    if (announce) showHud("倍速 " + rate + "x");
  }

  var savedRate = parseFloat(readStorage(RATE_KEY));
  applyRate(isFinite(savedRate) ? savedRate : 1, false);

  var savedVol = parseFloat(readStorage(VOL_KEY));
  if (isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
    video.volume = savedVol;
  }
  if (readStorage(MUTED_KEY) === "1") {
    video.muted = true;
  }

  rateButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var rate = parseFloat(btn.getAttribute("data-rate"));
      applyRate(rate, true);
      btn.blur();
    });
  });

  video.addEventListener("volumechange", function () {
    writeStorage(VOL_KEY, video.volume.toFixed(2));
    writeStorage(MUTED_KEY, video.muted ? "1" : "0");
  });

  video.addEventListener("ratechange", function () {
    syncRateButtons(video.playbackRate);
  });

  function wakeBar() {
    stage.classList.remove("idle");
    if (idleTimer) clearTimeout(idleTimer);
    if (!video.paused && !hoverBar) {
      idleTimer = setTimeout(function () {
        if (!video.paused && !hoverBar) {
          stage.classList.add("idle");
        }
      }, 2400);
    }
  }

  topbar.addEventListener("mouseenter", function () {
    hoverBar = true;
    wakeBar();
  });
  topbar.addEventListener("mouseleave", function () {
    hoverBar = false;
    wakeBar();
  });
  ["mousemove", "mousedown", "touchstart"].forEach(function (ev) {
    window.addEventListener(ev, wakeBar, { passive: true });
  });
  video.addEventListener("play", wakeBar);
  video.addEventListener("pause", wakeBar);

  function updateBufferBadge() {
    if (!cacheBadge) return;
    var dur = video.duration;
    if (!isFinite(dur) || dur <= 0 || !video.buffered || video.buffered.length === 0) {
      return;
    }
    var ranges = [];
    for (var i = 0; i < video.buffered.length; i++) {
      var st = Math.max(0, Math.min(dur, video.buffered.start(i)));
      var en = Math.max(0, Math.min(dur, video.buffered.end(i)));
      if (en > st) ranges.push([st, en]);
    }
    if (ranges.length === 0) return;
    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var covered = 0;
    var curStart = ranges[0][0];
    var curEnd = ranges[0][1];
    for (var j = 1; j < ranges.length; j++) {
      if (ranges[j][0] > curEnd) {
        covered += curEnd - curStart;
        curStart = ranges[j][0];
        curEnd = ranges[j][1];
      } else if (ranges[j][1] > curEnd) {
        curEnd = ranges[j][1];
      }
    }
    covered += curEnd - curStart;
    var pct = Math.max(0, Math.min(100, Math.round((covered / dur) * 100)));
    if (pct >= 99) {
      cacheBadge.textContent = "⚡ 全片就绪 · 0卡顿秒拖";
    } else {
      cacheBadge.textContent = "⚡ 本地缓存已缓冲 " + pct + "%%";
    }
  }
  video.addEventListener("progress", updateBufferBadge);
  video.addEventListener("loadedmetadata", updateBufferBadge);
  video.addEventListener("timeupdate", updateBufferBadge);

  function showErrorCard() {
    if (!errorCard) return;
    errorCard.hidden = false;
    errorCard.classList.add("show");
    wakeBar();
  }

  function hideErrorCard() {
    if (!errorCard) return;
    errorCard.classList.remove("show");
    errorCard.hidden = true;
  }

  video.addEventListener("error", showErrorCard);
  video.addEventListener("playing", hideErrorCard);
  video.addEventListener("canplay", hideErrorCard);

  if (retryBtn) {
    retryBtn.addEventListener("click", function () {
      hideErrorCard();
      if (streamSrc) {
        video.src = streamSrc;
      }
      video.load();
      var p = video.play();
      if (p && p.catch) p.catch(function () {});
      wakeBar();
    });
  }

  function toggleFullscreen() {
    var fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
      return;
    }
    var target = stage;
    if (target.requestFullscreen) {
      target.requestFullscreen().catch(function () {});
    } else if (target.webkitRequestFullscreen) {
      target.webkitRequestFullscreen();
    } else if (video.webkitEnterFullscreen) {
      video.webkitEnterFullscreen();
    }
  }

  window.addEventListener("keydown", function (e) {
    var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      if (video.paused) {
        var p = video.play();
        if (p && p.catch) p.catch(function () {});
        showHud("▶ 播放");
      } else {
        video.pause();
        showHud("❚❚ 暂停");
      }
      wakeBar();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      video.currentTime = Math.max(0, (video.currentTime || 0) - 5);
      showHud("⏪ -5s");
      wakeBar();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      var dur = isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.min(dur, (video.currentTime || 0) + 5);
      showHud("⏩ +5s");
      wakeBar();
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      toggleFullscreen();
      wakeBar();
    }
  });
})();
</script>
</body>
</html>
`
