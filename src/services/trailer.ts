/**
 * [C1] Multi-source trailer resolver & player:
 * - JAVDB official /preview_url HLS
 * - DMM/FANZA multi-CDN failover (tencc3001 <-> cc3001.co.jp <-> cc3001.com)
 * - Studio direct links (Caribbeancom / 1Pondo / HEYZO / Tokyo-Hot)
 * - javspyl fallback
 * - hls.js + GMHlsLoader (Referer-safe MSE playback)
 * - Companion 512KB chunked proxy + fallbackUrls + IINA on-top float mode
 * - CSP-safe popup mode on ltxlib.dpdns.org
 */

import { isLtxLibHost } from '../core/boot';
import { normalizeCode } from '../shared/code';
import { escapeHtml, memCacheSetCapped, safeHref, showToast } from '../shared/dom';
import { ICONS } from '../shared/icons';
import { gmReq, gmXhrRaw, NET_PRIORITY } from '../shared/net';
import { gmGet, gmSet } from '../shared/storage';
import { CompanionClient } from './companion';

export const TRAILER_KEYS = {
  preferSmooth: 'jf_tr_prefer_smooth',
  useDmm: 'jf_tr_dmm',
  useStudio: 'jf_tr_studio',
  useJavspyl: 'jf_tr_javspyl',
  ltxAutoIina: 'jf_ltxlib_auto_iina',
} as const;

export interface TrailerSource {
  url: string;
  label: string;
  quality: number;
  source: 'official' | 'dmm' | 'studio' | 'javspyl';
  hls?: boolean;
  referer?: string;
}

const sourceCache = new Map<string, { ts: number; sources: TrailerSource[] }>();
const resolveInFlight = new Map<string, Promise<TrailerSource[]>>();
const CACHE_TTL = 10 * 60_000;
const DMM_TRIP_MS = 30 * 60_000;
let dmmTrippedUntil = 0;
let activeClose: (() => void) | null = null;

function isHlsUrl(u: string): boolean {
  return /\.m3u8(?:$|\?)/i.test(u);
}

function buildDmmMirrors(url: string): string[] {
  const out = [url];
  if (/\/\/tencc3001\.dmm\.co\.jp\//i.test(url)) {
    out.push(url.replace('//tencc3001.dmm.co.jp/', '//cc3001.dmm.co.jp/'));
    out.push(url.replace('//tencc3001.dmm.co.jp/', '//cc3001.dmm.com/'));
  } else if (/\/\/cc3001\.dmm\.co\.jp\//i.test(url)) {
    out.push(url.replace('//cc3001.dmm.co.jp/', '//cc3001.dmm.com/'));
    out.push(url.replace('//cc3001.dmm.co.jp/', '//tencc3001.dmm.co.jp/'));
  } else if (/\/\/cc3001\.dmm\.com\//i.test(url)) {
    out.push(url.replace('//cc3001.dmm.com/', '//cc3001.dmm.co.jp/'));
  }
  return Array.from(new Set(out));
}

function studioDirectSources(code: string): TrailerSource[] {
  const norm = normalizeCode(code);
  const out: TrailerSource[] = [];
  const heyzo = norm.match(/^HEYZO-(\d+)$/i);
  if (heyzo) {
    out.push({
      url: `https://www.heyzo.com/contents/3000/${heyzo[1]}/sample.mp4`,
      label: 'HEYZO 官方直链',
      quality: 720,
      source: 'studio',
      referer: 'https://www.heyzo.com/',
    });
  }
  const unc = norm.match(/^(\d{6})([-_])(\d{2,3})$/);
  if (unc) {
    const id = `${unc[1]}${unc[2]}${unc[3]}`;
    out.push({
      url: `https://smovie.1pondo.tv/sample/movies/${id}/1080p.mp4`,
      label: '1Pondo 1080p',
      quality: 1080,
      source: 'studio',
      referer: 'https://www.1pondo.tv/',
    });
    out.push({
      url: `https://smovie.caribbeancom.com/sample/movies/${id}/720p.mp4`,
      label: 'Carib 720p',
      quality: 720,
      source: 'studio',
      referer: 'https://www.caribbeancom.com/',
    });
  }
  return out;
}

function buildDmmCandidates(code: string): string[] {
  const m = normalizeCode(code).match(/^([A-Z0-9]{2,10})-(\d{2,6})$/i);
  if (!m || /^FC2$/i.test(m[1])) return [];
  const raw = m[1].toUpperCase();
  const maker = raw.toLowerCase();
  const num = m[2];
  const pad5 = num.padStart(5, '0');
  const map: Record<string, string> = {
    STARS: '1stars', SDDE: '1sdde', SDJS: '1sdjs', SDAB: '1sdab', SDNM: '1sdnm',
    SDAM: '1sdam', SDMM: '1sdmm', SDMU: '1sdmu', SDTH: '1sdth', FSDSS: '1fsdss',
    NHDTB: '1nhdtb', RCTD: '1rctd', SVDVD: '1svdvd', SW: '1sw', DANDY: '1dandy',
  };
  const out = new Set<string>();
  if (map[raw]) {
    out.add(map[raw] + num.padStart(3, '0'));
    out.add(map[raw] + pad5);
  }
  out.add(maker + pad5);
  out.add(`1${maker}${num.padStart(3, '0')}`);
  out.add(`1${maker}${pad5}`);
  return Array.from(out).slice(0, 4);
}

async function resolveDmmSources(code: string): Promise<TrailerSource[]> {
  if (Date.now() < dmmTrippedUntil) return [];
  const cids = buildDmmCandidates(code);
  const found: TrailerSource[] = [];
  const suffixes: Array<[string, string, number]> = [
    ['_mhb_w', '1080p', 1080],
    ['_dmb_w', '720p', 720],
    ['_dm_w', '480p', 480],
    ['_sm_w', '360p', 360],
  ];

  await Promise.all(
    cids.map(async (cid) => {
      try {
        const htmlUrl = `https://www.dmm.co.jp/service/digitalapi/-/html5_player/=/cid=${encodeURIComponent(cid)}/mtype=AhRVShI_/service=digital/floor=videoa/mode=/`;
        const resp = await gmReq({
          url: htmlUrl,
          timeout: 8000,
          bucket: 'dmm',
          priority: NET_PRIORITY.HIGH,
          headers: { Referer: 'https://www.dmm.co.jp/' },
        });
        if (resp.status === 403 || resp.status === 429) {
          dmmTrippedUntil = Date.now() + DMM_TRIP_MS;
          return;
        }
        const txt = resp.responseText || '';
        const match = txt.match(/const\s+args\s*=\s*(\{[\s\S]*?\});/);
        if (!match) return;
        const args = JSON.parse(match[1]) as {
          bitrates?: Array<{ bitrate?: number; src?: string }>;
          src?: string;
        };
        if (Array.isArray(args.bitrates) && args.bitrates.length) {
          for (const b of args.bitrates) {
            if (!b.src) continue;
            const url = b.src.startsWith('//') ? `https:${b.src}` : b.src;
            const br = Number(b.bitrate || 0);
            const q = br >= 2500 ? 1080 : br >= 1200 ? 720 : br >= 600 ? 480 : 360;
            found.push({ url, label: `DMM ${q}p`, quality: q, source: 'dmm', hls: isHlsUrl(url), referer: 'https://www.dmm.co.jp/' });
          }
        } else if (args.src) {
          const url = args.src.startsWith('//') ? `https:${args.src}` : args.src;
          const suf = suffixes.find(([k]) => url.includes(k));
          found.push({
            url,
            label: `DMM ${suf ? suf[1] : 'HD'}`,
            quality: suf ? suf[2] : 720,
            source: 'dmm',
            hls: isHlsUrl(url),
            referer: 'https://www.dmm.co.jp/',
          });
        }
      } catch {
        // ignore single cid error
      }
    }),
  );

  // Deduplicate by URL and sort descending by quality.
  const seen = new Set<string>();
  return found
    .filter((s) => {
      if (seen.has(s.url)) return false;
      seen.add(s.url);
      return true;
    })
    .sort((a, b) => b.quality - a.quality);
}

async function resolveJavdbOfficialPreview(): Promise<TrailerSource[]> {
  if (isLtxLibHost()) return [];
  const slugMatch = location.pathname.match(/^\/v\/([^/?#]+)/);
  if (!slugMatch) return [];
  const slug = slugMatch[1];
  const out: TrailerSource[] = [];
  // DOM <video> source if already present.
  document.querySelectorAll<HTMLSourceElement>('#preview-video source, .preview-video-container video source').forEach((el) => {
    const src = el.getAttribute('src') || '';
    if (src) {
      const abs = src.startsWith('//') ? `https:${src}` : src;
      out.push({ url: abs, label: '官方预览', quality: 720, source: 'official', hls: isHlsUrl(abs) });
    }
  });
  try {
    const resp = await gmReq({
      url: `${location.origin}/v/${slug}/preview_url`,
      timeout: 7000,
      bucket: 'javdb',
      priority: NET_PRIORITY.HIGH,
      headers: { Accept: 'application/json' },
    });
    if (resp.status >= 200 && resp.status < 300) {
      const j = JSON.parse(resp.responseText || '{}') as { url?: string; preview_url?: string };
      const u = j.url || j.preview_url || '';
      if (/^https?:\/\//i.test(u)) {
        out.push({ url: u, label: '官方动态 HLS', quality: 720, source: 'official', hls: isHlsUrl(u), referer: `${location.origin}/` });
      }
    }
  } catch {
    // ignore
  }
  return out;
}

async function resolveJavspyl(code: string): Promise<TrailerSource[]> {
  try {
    const resp = await gmReq({
      url: `https://api.javspyl.eu.org/search?code=${encodeURIComponent(normalizeCode(code))}`,
      timeout: 7000,
      bucket: 'ext_probe',
      priority: NET_PRIORITY.LOW,
    });
    if (resp.status < 200 || resp.status >= 300) return [];
    const data = JSON.parse(resp.responseText || '{}') as { url?: string; video?: string; trailer?: string };
    const u = data.url || data.video || data.trailer || '';
    if (/^https?:\/\//i.test(u)) {
      return [{ url: u, label: 'javspyl 兜底', quality: 720, source: 'javspyl', hls: isHlsUrl(u) }];
    }
  } catch {
    // ignore
  }
  return [];
}

export async function resolveTrailerSources(code: string): Promise<TrailerSource[]> {
  const norm = normalizeCode(code);
  if (!norm) return [];
  const cached = sourceCache.get(norm);
  if (cached && Date.now() - cached.ts < CACHE_TTL) return cached.sources;
  const inflight = resolveInFlight.get(norm);
  if (inflight) return inflight;

  const useDmm = gmGet<boolean>(TRAILER_KEYS.useDmm, true) !== false;
  const useStudio = gmGet<boolean>(TRAILER_KEYS.useStudio, true) !== false;
  const useJavspyl = gmGet<boolean>(TRAILER_KEYS.useJavspyl, true) !== false;

  const p = (async () => {
    const results: TrailerSource[] = [];
    const [official, dmm] = await Promise.all([
      resolveJavdbOfficialPreview(),
      useDmm ? resolveDmmSources(norm) : Promise.resolve([]),
    ]);
    results.push(...dmm, ...official);
    if (useStudio) results.push(...studioDirectSources(norm));
    if (!results.length && useJavspyl) {
      results.push(...(await resolveJavspyl(norm)));
    }
    const seen = new Set<string>();
    const dedup = results.filter((s) => {
      if (!s.url || seen.has(s.url)) return false;
      seen.add(s.url);
      return true;
    });
    memCacheSetCapped(sourceCache, norm, { ts: Date.now(), sources: dedup }, 200);
    return dedup;
  })().finally(() => resolveInFlight.delete(norm));

  resolveInFlight.set(norm, p);
  return p;
}

function createGmHlsLoader() {
  return class GMHlsLoader {
    private aborted = false;
    private handle: { abort: () => void } | null = null;
    public stats = { trequest: 0, tfirst: 0, tload: 0, loaded: 0, total: 0, retry: 0, bwEstimate: 0, aborted: false, loading: { start: 0, first: 0, end: 0 }, parsing: { start: 0, end: 0 }, buffering: { start: 0, first: 0, end: 0 } };
    public context: { url: string; responseType?: string; headers?: Record<string, string> } | null = null;
    destroy() {
      this.abort();
    }
    abort() {
      this.aborted = true;
      this.stats.aborted = true;
      this.handle?.abort();
    }
    load(
      context: { url: string; responseType?: string; headers?: Record<string, string> },
      _config: unknown,
      callbacks: {
        onSuccess: (res: { url: string; data: unknown }, stats: unknown, ctx: unknown) => void;
        onError: (err: { code: number; text: string }, ctx: unknown) => void;
        onTimeout: (stats: unknown, ctx: unknown) => void;
      },
    ) {
      this.context = context;
      const headers: Record<string, string> = { ...(context.headers || {}) };
      const ref = CompanionClient.guessReferer(context.url);
      if (ref && !headers.Referer) headers.Referer = ref;
      this.stats.loading.start = performance.now();
      this.handle = gmXhrRaw({
        method: 'GET',
        url: context.url,
        headers,
        responseType: context.responseType === 'arraybuffer' ? 'arraybuffer' : 'text',
        timeout: 15_000,
        onload: (resp) => {
          if (this.aborted) return;
          this.stats.loading.first = performance.now();
          this.stats.loading.end = performance.now();
          if (resp.status >= 200 && resp.status < 300) {
            const data = context.responseType === 'arraybuffer' ? resp.response : resp.responseText;
            callbacks.onSuccess({ url: resp.finalUrl || context.url, data }, this.stats, context);
          } else {
            callbacks.onError({ code: resp.status, text: `HTTP ${resp.status}` }, context);
          }
        },
        onerror: () => {
          if (!this.aborted) callbacks.onError({ code: 0, text: 'network_error' }, context);
        },
        ontimeout: () => {
          if (!this.aborted) callbacks.onTimeout(this.stats, context);
        },
      });
    }
  };
}

function pickPreferredSource(sources: TrailerSource[]): TrailerSource {
  const smooth = gmGet<boolean>(TRAILER_KEYS.preferSmooth, false) === true;
  if (smooth) {
    const le720 = sources.filter((s) => s.quality <= 720 && !s.hls);
    if (le720.length) return le720[0];
  }
  const mp4 = sources.find((s) => !s.hls);
  return mp4 || sources[0];
}

export async function openTrailerPlayer(code: string): Promise<void> {
  if (activeClose) activeClose();
  document.querySelectorAll('.jf-trailer-mask').forEach((n) => n.remove());

  const norm = normalizeCode(code);
  const isCspSite = isLtxLibHost();
  const cConf = CompanionClient.conf();

  // Synchronous popup reservation on CSP-restricted ltxlib so async registerMedia won't trigger popup blocker.
  let reservedPopup: Window | null = null;
  if (isCspSite && cConf.enabled && !cConf.defaultIina && !gmGet<boolean>(TRAILER_KEYS.ltxAutoIina, false)) {
    // Only open on explicit button click inside the modal to stay polite.
  }

  const mask = document.createElement('div');
  mask.className = 'jf-mask jf-trailer-mask';
  mask.innerHTML = `
    <div class="jf-dialog is-wide" role="dialog" aria-modal="true" aria-label="预告片播放">
      <div class="jf-dialog-head">
        <div class="jf-dialog-title">
          ${ICONS.play}
          <span>${escapeHtml(norm || code)} · 预告片</span>
          <span class="jf-pill is-outline" id="jfTrStat">解析中…</span>
        </div>
        <div class="jf-row">
          <button type="button" class="jf-pill is-115" id="jfTrIina" disabled>▶ IINA</button>
          <button type="button" class="jf-pill is-ghost" id="jfTrClose">${ICONS.close}</button>
        </div>
      </div>
      <div class="jf-dialog-body">
        <div class="jf-video-stage" id="jfTrStage">
          <div class="jf-video-msg" id="jfTrMsg">正在并发解析多源预告片…</div>
        </div>
        <div class="jf-src-list" id="jfTrSources"></div>
      </div>
      <div class="jf-dialog-foot" style="justify-content:space-between">
        <div class="jf-row">
          <label class="jf-switch"><input type="checkbox" id="jfTrDefIina" ${cConf.defaultIina ? 'checked' : ''}>默认直调 IINA</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrOnTop" ${cConf.playerOnTop ? 'checked' : ''}>IINA 置顶浮窗</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrSmooth" ${gmGet<boolean>(TRAILER_KEYS.preferSmooth, false) ? 'checked' : ''}>流畅优先 ≤720p</label>
        </div>
        <span style="font-size:11.5px;color:var(--jf-fg-3)" id="jfTrVia"></span>
      </div>
    </div>`;
  document.body.appendChild(mask);

  let hlsInst: { destroy: () => void } | null = null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      hlsInst?.destroy();
    } catch {
      // ignore
    }
    mask.remove();
    if (activeClose === close) activeClose = null;
  };
  activeClose = close;

  mask.querySelector('#jfTrClose')?.addEventListener('click', close);
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });
  mask.querySelector<HTMLInputElement>('#jfTrDefIina')?.addEventListener('change', (e) => {
    CompanionClient.setConf(CompanionClient.KEYS.defaultIina, (e.target as HTMLInputElement).checked);
  });
  mask.querySelector<HTMLInputElement>('#jfTrOnTop')?.addEventListener('change', (e) => {
    CompanionClient.setConf(CompanionClient.KEYS.playerOnTop, (e.target as HTMLInputElement).checked);
  });
  mask.querySelector<HTMLInputElement>('#jfTrSmooth')?.addEventListener('change', (e) => {
    gmSet(TRAILER_KEYS.preferSmooth, (e.target as HTMLInputElement).checked);
  });

  const statEl = mask.querySelector<HTMLElement>('#jfTrStat')!;
  const viaEl = mask.querySelector<HTMLElement>('#jfTrVia')!;
  const stageEl = mask.querySelector<HTMLElement>('#jfTrStage')!;
  const srcListEl = mask.querySelector<HTMLElement>('#jfTrSources')!;
  const iinaBtn = mask.querySelector<HTMLButtonElement>('#jfTrIina')!;

  const sources = await resolveTrailerSources(norm);
  if (closed) return;
  if (!sources.length) {
    statEl.textContent = '无片源';
    stageEl.innerHTML = `<div class="jf-video-msg">未找到 ${escapeHtml(norm)} 的可用预告片。<br>提示：DMM 预告片 CDN 需日本出口网络。</div>`;
    return;
  }

  let current = pickPreferredSource(sources);

  const registerCompanionStream = async (src: TrailerSource): Promise<{ streamUrl?: string; playerUrl?: string }> => {
    if (src.hls || !CompanionClient.isActive() || !CompanionClient.conf().videoProxy) return {};
    const fallbacks = Array.from(
      new Set([
        ...buildDmmMirrors(src.url).slice(1),
        ...sources.filter((s) => s.url !== src.url && !s.hls).map((s) => s.url),
      ]),
    ).slice(0, 6);
    const r = await CompanionClient.registerMedia({
      url: src.url,
      fallbackUrls: fallbacks,
      referer: src.referer ?? CompanionClient.guessReferer(src.url),
      code: norm,
    });
    if (r.ok && r.streamUrl) {
      return {
        streamUrl: String(r.streamUrl),
        playerUrl: String(r.playerUrl || ''),
      };
    }
    return {};
  };

  const launchIina = async (src: TrailerSource) => {
    const reg = await registerCompanionStream(src);
    const targetUrl = reg.streamUrl || src.url;
    const or = await CompanionClient.openPlayer({
      url: targetUrl,
      title: `${norm} · ${src.label}`,
      referer: src.referer ?? CompanionClient.guessReferer(src.url),
      onTop: CompanionClient.conf().playerOnTop,
    });
    if (or.ok) {
      showToast(`已唤起 IINA 播放 ${norm}`, true);
    } else {
      const a = document.createElement('a');
      a.href = `iina://open?url=${encodeURIComponent(targetUrl)}&mpv_ontop=${CompanionClient.conf().playerOnTop ? 'yes' : 'no'}`;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 500);
    }
  };

  const playSource = async (src: TrailerSource) => {
    current = src;
    statEl.textContent = src.label;
    iinaBtn.disabled = false;
    iinaBtn.onclick = () => launchIina(src);

    if (CompanionClient.conf().defaultIina) {
      stageEl.innerHTML = `<div class="jf-video-msg">已开启「默认直调 IINA」，正在唤起外部播放器…</div>`;
      await launchIina(src);
      return;
    }

    if (isCspSite) {
      stageEl.innerHTML = `
        <div class="jf-video-msg">
          <div style="margin-bottom:10px">ltxlib 受 CSP 策略限制禁播页内视频，请选择外部方式秒播：</div>
          <div class="jf-row" style="justify-content:center">
            <button type="button" class="jf-pill is-115" id="jfTrWinBtn">🗗 伴侣影院小窗秒拖</button>
            <button type="button" class="jf-pill is-primary" id="jfTrExtIina">▶ IINA 硬解播放</button>
            <a class="jf-pill is-outline" href="${escapeHtml(safeHref(src.url, '#'))}" target="_blank" rel="noopener">↗ 新标签直开</a>
          </div>
        </div>`;
      stageEl.querySelector('#jfTrExtIina')?.addEventListener('click', () => launchIina(src));
      stageEl.querySelector('#jfTrWinBtn')?.addEventListener('click', async () => {
        // Synchronous window.open to avoid popup blockers.
        const win = reservedPopup && !reservedPopup.closed ? reservedPopup : window.open('about:blank', 'jf_companion_player', 'width=960,height=600');
        reservedPopup = win;
        const reg = await registerCompanionStream(src);
        const url = reg.playerUrl || src.url;
        if (win && !win.closed) win.location.href = url;
      });
      return;
    }

    const reg = await registerCompanionStream(src);
    if (closed || current.url !== src.url) return;
    const playUrl = reg.streamUrl || src.url;
    viaEl.textContent = reg.streamUrl ? '伴侣 512KB 秒拖缓存' : '直连 CDN';

    stageEl.innerHTML = '<video id="jfTrVid" controls autoplay playsinline preload="auto"></video>';
    const vEl = stageEl.querySelector<HTMLVideoElement>('#jfTrVid')!;
    if (src.hls && !vEl.canPlayType('application/vnd.apple.mpegurl') && typeof Hls !== 'undefined' && Hls.isSupported?.()) {
      hlsInst?.destroy();
      const inst = new Hls({
        loader: createGmHlsLoader(),
        maxBufferLength: 20,
      });
      inst.loadSource(src.url);
      inst.attachMedia(vEl);
      hlsInst = inst;
    } else {
      vEl.src = playUrl;
      vEl.addEventListener(
        'error',
        () => {
          if (playUrl !== src.url) {
            viaEl.textContent = '本地流异常，已回退直连';
            vEl.src = src.url;
            vEl.play().catch(() => {});
          }
        },
        { once: true },
      );
    }
    vEl.play().catch(() => {
      vEl.muted = true;
      vEl.play().catch(() => {});
    });
  };

  srcListEl.innerHTML = '';
  for (const s of sources) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `jf-pill ${s.url === current.url ? 'is-primary' : 'is-outline'}`;
    btn.textContent = s.label;
    btn.onclick = () => {
      srcListEl.querySelectorAll('.jf-pill').forEach((p) => {
        p.classList.remove('is-primary');
        p.classList.add('is-outline');
      });
      btn.classList.remove('is-outline');
      btn.classList.add('is-primary');
      playSource(s);
    };
    srcListEl.appendChild(btn);
  }

  await playSource(current);
}
