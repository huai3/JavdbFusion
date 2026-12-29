/**
 * [D4] Zero-pollution ltxlib.dpdns.org adapter.
 * Runs in strict isolation — NEVER injects JAVDB theme CSS or modules.
 * Fixes root causes of YUJ-011-style misses:
 *  - Extracts movie code from ed2k:// filename or magnet:?dn= when DOM lookup fails
 *  - After pushing, invalidates negative cache and auto-rechecks at 6s/18s/45s to light up ● 115 播放
 *  - Detail page penetrates /api/115/find on local index miss
 */

import ltxlibCss from '../styles/ltxlib.css';
import overlaysCss from '../styles/overlays.css';
import tokensCss from '../styles/tokens.css';
import { openSettingsModal } from '../javdb/settings-modal';
import { CompanionClient } from '../services/companion';
import { batchRecordLtxDiscovered } from '../services/ltx-index';
import { lookupMediaLocal } from '../services/medialib';
import { Pan115, type Pan115Video } from '../services/pan115';
import { openTrailerPlayer } from '../services/trailer';
import { extractCodeFromLink, normalizeCode } from '../shared/code';
import { injectStyle, showToast } from '../shared/dom';
import { ICONS } from '../shared/icons';
import { gmReq, NET_PRIORITY } from '../shared/net';
import { gmGet, STORE_KEYS } from '../shared/storage';

const DEFAULT_JAVDB_ORIGIN = 'https://javdb580.com';
const DETAIL_ROUTE_RE = /^\/movie\/([^/?#]+)/i;
const handledEvtIds = new Set<string>();
const pendingDiscovered = new Map<string, { slug: string; code: string }>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function isMovieDetailRoute(): boolean {
  if (DETAIL_ROUTE_RE.test(location.pathname || '')) return true;
  return Boolean(document.querySelector('.detail-title') && document.querySelector('.quick-acts, .resource-acts'));
}

function getJavdbOrigin(): string {
  const raw = String(gmGet<string>(STORE_KEYS.lastJavdbOrigin, '') || '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(raw) ? raw : DEFAULT_JAVDB_ORIGIN;
}

function syncThemeClass(): void {
  const root = document.documentElement;
  if (!root) return;
  const dt = String(root.dataset.theme || root.getAttribute('data-theme') || '').toLowerCase();
  const isLight = dt === 'light' || (dt === '' && root.classList.contains('light'));
  root.classList.toggle('jf-ltxlib-light', isLight);
  root.classList.toggle('jf-light', isLight);
  root.classList.toggle('jf-dark', !isLight);
}

function extractCardMeta(card: Element | null) {
  if (!card) return { code: '', title: '', actor: '', maker: '', slug: '' };
  const rawCode = String((card as HTMLElement).dataset.code || '').trim();
  const code = normalizeCode(rawCode) || rawCode.toUpperCase();
  const titleEl = card.querySelector('a.title-btn, .title, .card-title, h3, h4');
  const actorNodes = card.querySelectorAll('button.tag-name, .actor, .actors, [data-actor]');
  const actors: string[] = [];
  for (let i = 0; i < actorNodes.length && actors.length < 3; i++) {
    const t = String(actorNodes[i].textContent || '').replace(/\s+/g, ' ').trim();
    if (t && !actors.includes(t)) actors.push(t);
  }
  const makerEl = card.querySelector('button.maker, .maker, .studio, [data-maker]');
  const detailA = card.querySelector<HTMLAnchorElement>('a.detail[href*="/v/"], a[href*="/v/"]');
  const sm = (detailA?.getAttribute('href') || '').match(/\/v\/([^/?#]+)/);
  return {
    code,
    title: titleEl ? String(titleEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
    actor: actors.join(' '),
    maker: makerEl ? String(makerEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
    slug: sm ? decodeURIComponent(sm[1]) : '',
  };
}

function extractDetailPageMeta() {
  const codeBtn = document.querySelector('button.code-pill');
  let rawCode = String(codeBtn?.textContent || '').replace(/\s+/g, ' ').trim();
  if (!rawCode) {
    const pm = location.pathname.match(DETAIL_ROUTE_RE);
    if (pm) {
      try {
        rawCode = decodeURIComponent(pm[1]).trim();
      } catch {
        rawCode = pm[1].trim();
      }
    }
  }
  const code = normalizeCode(rawCode) || rawCode.toUpperCase();
  const titleEl = document.querySelector('h1.detail-title');
  const actorNodes = document.querySelectorAll('button.actor-chip');
  const actors: string[] = [];
  for (let i = 0; i < actorNodes.length && actors.length < 5; i++) {
    const t = String(actorNodes[i].textContent || '').replace(/\s+/g, ' ').trim();
    if (t && !actors.includes(t)) actors.push(t);
  }
  const makerEl = document.querySelector('button.meta-link');
  const detailA = document.querySelector<HTMLAnchorElement>('a[href*="/v/"]');
  const sm = (detailA?.getAttribute('href') || '').match(/\/v\/([^/?#]+)/);
  return {
    code,
    title: titleEl ? String(titleEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
    actor: actors.join(' '),
    maker: makerEl ? String(makerEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
    slug: sm ? decodeURIComponent(sm[1]) : '',
  };
}

function findCardForLink(url: string, preferredCode?: string): Element | null {
  const codeNorm = normalizeCode(preferredCode || '');
  const cards = document.querySelectorAll('article.card[data-code]');
  if (codeNorm) {
    for (let i = 0; i < cards.length; i++) {
      if (normalizeCode((cards[i] as HTMLElement).dataset.code || '') === codeNorm) return cards[i];
    }
  }
  const s = String(url || '');
  if (s) {
    const btih = s.match(/xt=urn:btih:([a-f0-9]{32,40})/i)?.[1]?.toLowerCase() || '';
    const ed2k = s.match(/^ed2k:\/\/\|file\|[^|]+\|\d+\|([a-f0-9]{32})\|/i)?.[1]?.toLowerCase() || '';
    for (let i = 0; i < cards.length; i++) {
      const links = cards[i].querySelectorAll('a[href^="magnet:"], a[href^="ed2k://"], [data-url], [data-link]');
      for (let j = 0; j < links.length; j++) {
        const h = String(links[j].getAttribute('href') || links[j].getAttribute('data-url') || links[j].getAttribute('data-link') || '');
        if (h === s || (btih && h.toLowerCase().includes(btih)) || (ed2k && h.toLowerCase().includes(ed2k))) {
          return cards[i];
        }
      }
    }
  }
  return null;
}

function attach115Button(container: HTMLElement, code: string, videos: Pan115Video[] | null): void {
  let b115 = container.querySelector<HTMLButtonElement>('.jf-pill.is-115');
  if (!b115) {
    b115 = document.createElement('button');
    b115.type = 'button';
    b115.className = 'jf-pill is-115';
    const mediaBtn = container.querySelector('.jf-btn-media');
    if (mediaBtn?.nextSibling) container.insertBefore(b115, mediaBtn.nextSibling);
    else container.appendChild(b115);
  }
  b115.dataset.jfCode = code;
  b115.innerHTML = `<span class="jf-dot"></span>${ICONS.cloudPlay}<span>115 播放</span>`;
  if (videos?.length) {
    const v0 = videos[0];
    const sz = v0.size > 0 ? ` (${Pan115.formatBytes(v0.size)})` : '';
    b115.title = `115 已存：${v0.name}${sz}`;
  }
  b115.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    Pan115.playFromCard(code, videos);
  };
}

function schedulePostPushRecheck(code: string): void {
  const norm = normalizeCode(code);
  if (!norm) return;
  Pan115.invalidateCode(norm);
  for (const delayMs of [6000, 18_000, 45_000]) {
    setTimeout(async () => {
      try {
        const videos = await Pan115.findVideosByCode(norm, { detailFallback: true });
        if (!videos.length) return;
        document.querySelectorAll<HTMLElement>('.jf-ltxlib-bar, .jf-ltxlib-detail-bar').forEach((bar) => {
          if (bar.dataset.jfCode === norm) attach115Button(bar, norm, videos);
        });
      } catch {
        // ignore
      }
    }, delayMs);
  }
}

async function push115BrowserBatch(urls: string[], cid: string) {
  let added = 0;
  let dup = 0;
  let failed = 0;
  for (let i = 0; i < urls.length; i += 50) {
    const chunk = urls.slice(i, i + 50);
    const form = new URLSearchParams({ ac: 'add_task_urls' });
    chunk.forEach((u, idx) => form.set(`url[${idx}]`, u));
    if (cid) form.set('wp_path_id', cid);
    try {
      const resp = await gmReq({
        method: 'POST',
        url: 'https://clouddownload.115.com/web/',
        timeout: 15_000,
        bucket: 'pan115',
        priority: NET_PRIORITY.CRITICAL,
        pauseWhenHidden: false,
        bypassCache: true,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json',
          Origin: 'https://115.com',
          Referer: 'https://115.com/?tab=offline&mode=wangpan',
        },
        data: form.toString(),
      });
      const json = JSON.parse(resp.responseText || '{}') as {
        state?: boolean;
        errcode?: number;
        errno?: number;
        result?: Array<{ state?: boolean; errcode?: number; errno?: number; error_msg?: string; msg?: string }>;
      };
      if (Array.isArray(json.result) && json.result.length) {
        for (const it of json.result) {
          if (it.state) added++;
          else if (Number(it.errcode || it.errno || 0) === 10008 || /已存在|重复/.test(String(it.error_msg || it.msg || ''))) dup++;
          else failed++;
        }
      } else if (json.state) {
        added += chunk.length;
      } else {
        failed += chunk.length;
      }
    } catch {
      failed += chunk.length;
    }
  }
  const ok = (added > 0 || dup > 0) && failed === 0;
  return { ok: ok || added > 0, added, dup, failed, message: `115 离线：成功 ${added}，已存在 ${dup}，失败 ${failed}` };
}

function resolveMetaForUrl(url: string, detail: Record<string, unknown>) {
  const preferredCode = String(detail.code || '');
  let card = findCardForLink(url, preferredCode);
  const inferredFromLink = extractCodeFromLink(url);
  if (!card && inferredFromLink) {
    card = findCardForLink(url, inferredFromLink);
  }
  const meta = card ? extractCardMeta(card) : isMovieDetailRoute() ? extractDetailPageMeta() : extractCardMeta(null);
  const code = normalizeCode(meta.code || preferredCode || inferredFromLink);
  return {
    code,
    title: meta.title || String(detail.title || ''),
    actor: meta.actor,
    maker: meta.maker,
  };
}

function replyLtxEvent(detail: Record<string, unknown>): void {
  const obj = { ...detail };
  if (!obj.msg && obj.message) obj.msg = obj.message;
  if (!obj.message && obj.msg) obj.message = obj.msg;
  document.dispatchEvent(new CustomEvent('ltx115:result', { detail: JSON.stringify(obj), bubbles: true }));
}

function rememberEvt(id: unknown): boolean {
  if (!id) return true;
  const k = String(id);
  if (handledEvtIds.has(k)) return false;
  handledEvtIds.add(k);
  if (handledEvtIds.size > 200) {
    const oldest = handledEvtIds.values().next().value;
    if (oldest !== undefined) handledEvtIds.delete(oldest);
  }
  return true;
}

function queueDiscovered(slug: string, code: string): void {
  if (!slug && !code) return;
  const key = slug || code;
  if (pendingDiscovered.has(key)) return;
  pendingDiscovered.set(key, { slug, code });
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    const batch = Array.from(pendingDiscovered.values());
    pendingDiscovered.clear();
    batchRecordLtxDiscovered(batch);
  }, 800);
}

function rewriteJavdbLinks(): void {
  const origin = getJavdbOrigin();
  document.querySelectorAll<HTMLAnchorElement>('a[href*="javdb.com/"]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    if (!/^https?:\/\/(?:www\.)?javdb\.com\//i.test(href)) return;
    const next = href.replace(/^https?:\/\/(?:www\.)?javdb\.com/i, origin);
    if (next !== href) a.setAttribute('href', next);
  });
}

function buildActionPills(code: string, isDetail: boolean): HTMLElement {
  const bar = document.createElement('div');
  bar.className = isDetail ? 'jf-ltxlib-detail-bar' : 'jf-ltxlib-bar';
  bar.dataset.jfCode = code;

  const trBtn = document.createElement('button');
  trBtn.type = 'button';
  trBtn.className = `jf-pill ${isDetail ? 'is-primary' : 'is-outline'}`;
  trBtn.innerHTML = `${ICONS.play}<span>预告片</span>`;
  trBtn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openTrailerPlayer(code);
  };
  bar.appendChild(trBtn);

  const media = lookupMediaLocal(code);
  if (media) {
    const a = document.createElement('a');
    a.target = '_blank';
    a.rel = 'noopener';
    a.href = media.url;
    if (media.hit) {
      const isJf = media.server.type === 'jellyfin';
      a.className = `jf-pill jf-btn-media ${isJf ? 'is-jellyfin' : 'is-emby'}`;
      a.innerHTML = `<span class="jf-dot"></span><span>${isJf ? 'Jellyfin' : 'Emby'}</span>`;
    } else {
      a.className = 'jf-pill is-outline jf-btn-media';
      a.innerHTML = `${ICONS.search}<span>媒体库</span>`;
    }
    a.onclick = (e) => e.stopPropagation();
    bar.appendChild(a);
  }

  const cachedVids = Pan115.getCachedVideos(code);
  if (cachedVids?.length) {
    attach115Button(bar, code, cachedVids);
  } else if (Pan115.hasCachedHit(code)) {
    attach115Button(bar, code, null);
  }

  return bar;
}

function scanPage(): void {
  syncThemeClass();
  rewriteJavdbLinks();

  const cards = Array.from(document.querySelectorAll<HTMLElement>('article.card[data-code]'));
  const codes: string[] = [];
  for (const card of cards) {
    const rawCode = String(card.dataset.code || '').trim();
    const code = normalizeCode(rawCode) || rawCode.toUpperCase();
    if (!code) continue;
    const detailA = card.querySelector<HTMLAnchorElement>('a.detail[href*="/v/"], a[href*="/v/"]');
    const sm = (detailA?.getAttribute('href') || '').match(/\/v\/([^/?#]+)/);
    queueDiscovered(sm ? decodeURIComponent(sm[1]) : '', code);

    const old = card.querySelector<HTMLElement>(':scope > .jf-ltxlib-bar');
    if (old && old.dataset.jfCode === code) {
      codes.push(code);
      continue;
    }
    old?.remove();
    card.appendChild(buildActionPills(code, false));
    codes.push(code);
  }

  if (isMovieDetailRoute()) {
    const anchor = document.querySelector('.quick-acts') || document.querySelector('.resource-acts');
    const meta = extractDetailPageMeta();
    if (anchor?.parentNode && meta.code) {
      queueDiscovered(meta.slug, meta.code);
      const existing = document.querySelector<HTMLElement>('.jf-ltxlib-detail-bar');
      if (!existing || existing.dataset.jfCode !== meta.code || existing.previousElementSibling !== anchor) {
        existing?.remove();
        anchor.parentNode.insertBefore(buildActionPills(meta.code, true), anchor.nextSibling);
      }
      // Detail page penetrates /api/115/find on local index miss (fixes YUJ-011 immediately!)
      Pan115.findVideosByCode(meta.code, { detailFallback: true })
        .then((vids) => {
          const dBar = document.querySelector<HTMLElement>('.jf-ltxlib-detail-bar');
          if (dBar?.isConnected && dBar.dataset.jfCode === meta.code && vids.length) {
            attach115Button(dBar, meta.code, vids);
          }
        })
        .catch(() => {});
    }
  }

  if (codes.length && Pan115.conf().listPlayBtn && CompanionClient.isActive()) {
    Pan115.lookupIndexCodes(codes)
      .then((res) => {
        for (const card of cards) {
          const bar = card.querySelector<HTMLElement>(':scope > .jf-ltxlib-bar');
          if (!bar?.isConnected) continue;
          const vids = res.hits[bar.dataset.jfCode || ''];
          if (vids?.length) attach115Button(bar, bar.dataset.jfCode || '', vids);
        }
      })
      .catch(() => {});
  }
}

export function initLtxLibAdapter(): void {
  if (window.__jfLtxLibInited) return;
  window.__jfLtxLibInited = true;

  // Inject ONLY minimal tokens, overlays & ltxlib CSS — zero JAVDB theme CSS!
  injectStyle('jf-tokens-css', tokensCss);
  injectStyle('jf-overlays-css', overlaysCss);
  injectStyle('jf-ltxlib-css', ltxlibCss);
  syncThemeClass();

  if (document.documentElement) {
    document.documentElement.dataset.ltx115 = '3';
  }

  document.addEventListener(
    'ltx115:add',
    async (ev: Event) => {
      const raw = (ev as CustomEvent).detail;
      const detail = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown> | null;
      if (!detail || !rememberEvt(detail.id)) return;
      const urls = (Array.isArray(detail.urls) ? detail.urls : detail.url ? [detail.url] : [])
        .map((u) => String(u || '').trim())
        .filter(Boolean);
      if (!urls.length) {
        replyLtxEvent({ id: detail.id, ok: false, msg: '没有可推送的链接' });
        return;
      }
      const target = (detail.target || {}) as { cid?: string; wp_path_id?: string };
      const cid = String(target.cid || target.wp_path_id || detail.cid || Pan115.conf().cid || '').trim();
      const useComp = CompanionClient.isActive() && CompanionClient.conf().queue115 && CompanionClient.getLastHasCookie() !== false;

      if (useComp) {
        let added = 0;
        let dup = 0;
        const fallback: string[] = [];
        const touchedCodes = new Set<string>();
        for (const u of urls) {
          const meta = resolveMetaForUrl(u, detail);
          if (meta.code) touchedCodes.add(meta.code);
          const pConf = Pan115.conf();
          const r = await CompanionClient.enqueue115({
            link: u,
            code: meta.code,
            title: meta.title,
            actor: meta.actor,
            maker: meta.maker,
            cid,
            autoArchive: pConf.autoSilentArchive,
            dirTpl: pConf.dirTpl,
            folderTpl: pConf.folderTpl,
            fileTpl: pConf.fileTpl,
            cleanJunk: pConf.autoClean,
          });
          if (r.ok) {
            if (r.deduplicated) dup++;
            else added++;
          } else {
            fallback.push(u);
          }
        }
        for (const c of touchedCodes) schedulePostPushRecheck(c);

        if (!fallback.length) {
          const msg = `115 守护队列：入队 ${added}${dup ? `，已存在 ${dup}` : ''}`;
          showToast(msg, true);
          replyLtxEvent({ id: detail.id, ok: true, added, dup, failed: 0, companion: true, msg });
          return;
        }
        const fb = await push115BrowserBatch(fallback, cid);
        showToast(fb.message, fb.ok);
        replyLtxEvent({ id: detail.id, ...fb, added: added + fb.added, dup: dup + fb.dup });
        return;
      }

      const res = await push115BrowserBatch(urls, cid);
      for (const u of urls) {
        const meta = resolveMetaForUrl(u, detail);
        if (meta.code) schedulePostPushRecheck(meta.code);
      }
      showToast(res.message, res.ok);
      replyLtxEvent({ id: detail.id, ...res });
    },
    true,
  );

  document.addEventListener(
    'ltx115:test',
    async (ev: Event) => {
      const raw = (ev as CustomEvent).detail;
      const detail = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown> | null;
      if (!detail || !rememberEvt(detail.id)) return;
      if (CompanionClient.isConfigured()) {
        const h = await CompanionClient.health();
        if (h.ok) {
          replyLtxEvent({ id: detail.id, ok: true, msg: `伴侣 v${String(h.version || '?')} 在线` });
          return;
        }
      }
      replyLtxEvent({ id: detail.id, ok: false, msg: '伴侣未连接或未配置' });
    },
    true,
  );

  if (document.body && !document.getElementById('jf-ltxlib-fab')) {
    const fab = document.createElement('button');
    fab.id = 'jf-ltxlib-fab';
    fab.type = 'button';
    fab.textContent = '⚡ 融合设置';
    fab.onclick = () => openSettingsModal('companion');
    document.body.appendChild(fab);
  }

  try {
    GM_registerMenuCommand('⚡ 融合设置（伴侣 / 媒体库 / 115）', () => openSettingsModal('companion'));
  } catch {
    // ignore
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(scanPage, 220);
  };
  if (document.body) {
    new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of Array.from(m.addedNodes)) {
          if (!(n instanceof Element)) continue;
          if (n.classList.contains('jf-ltxlib-bar') || n.classList.contains('jf-ltxlib-detail-bar') || n.id === 'jf-ltxlib-fab') continue;
          if (n.matches('article.card[data-code], .quick-acts, .resource-acts, .detail-title') || n.querySelector('article.card[data-code], .quick-acts')) {
            schedule();
            return;
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.documentElement) {
    new MutationObserver(syncThemeClass).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  }
  window.addEventListener('popstate', schedule);
  scanPage();
}
