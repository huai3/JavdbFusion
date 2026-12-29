/**
 * JAVDB List View:
 * - Clean action bar per card (Trailer / Emby·Jellyfin / 115 Play)
 * - [D3] LTX badge & "Only LTX" filter
 * - [E5] Hidden funnel icon button (collapsed by default) opening sort/min-score popover;
 *        strictly parses .score nodes only (never full card textContent!) and defaults to native order.
 * - [E2] Infinite scroll pagination with same-origin fetch & deduplication.
 */

import { isLtxEnabled, isLtxFilterOn, matchLtxItem } from '../services/ltx-index';
import { checkMediaExists, lookupMediaLocal } from '../services/medialib';
import { Pan115, type Pan115Video } from '../services/pan115';
import { openTrailerPlayer } from '../services/trailer';
import { extractCodeFromText, normalizeCode } from '../shared/code';
import { ICONS } from '../shared/icons';
import { getBoolPref, STORE_KEYS } from '../shared/storage';

export type SortMode = 'native' | 'heat' | 'score' | 'reviews';

export function upgradeCoverUrl(src: string): { hd: string; fallback: string } | null {
  const s = String(src || '').trim();
  if (!s || /^data:/i.test(s) || /\/covers\//i.test(s)) return null;
  if (!/\/(?:thumbs|small_covers)\//i.test(s)) return null;
  return {
    hd: s.replace(/\/(?:thumbs|small_covers)\//i, '/covers/'),
    fallback: s.replace(/\/small_covers\//i, '/thumbs/'),
  };
}

function upgradeCardCover(item: Element): void {
  const img = item.querySelector<HTMLImageElement>('.cover img');
  if (!img || img.dataset.jfHdFailed === '1') return;

  const rawDataSrc = img.getAttribute('data-src') || '';
  const rawSrc = img.getAttribute('src') || '';
  const target = upgradeCoverUrl(rawDataSrc) || upgradeCoverUrl(rawSrc);
  if (!target) return;

  img.dataset.jfFallbackSrc = target.fallback;
  if (img.dataset.jfHdBound !== '1') {
    img.dataset.jfHdBound = '1';
    img.addEventListener('error', () => {
      if (img.dataset.jfHdFailed === '1') return;
      img.dataset.jfHdFailed = '1';
      const fb = img.dataset.jfFallbackSrc;
      if (fb && img.src !== fb) img.src = fb;
    });
  }

  img.referrerPolicy = 'no-referrer';
  img.setAttribute('referrerpolicy', 'no-referrer');
  if (rawDataSrc) {
    const upData = upgradeCoverUrl(rawDataSrc);
    if (upData) img.setAttribute('data-src', upData.hd);
  }
  if (rawSrc) {
    const upSrc = upgradeCoverUrl(rawSrc);
    if (upSrc && img.getAttribute('src') !== upSrc.hd) {
      img.src = upSrc.hd;
    }
  } else {
    img.src = target.hd;
  }
}

const originalOrder = new WeakMap<Element, number>();
let currentSort: SortMode = 'native';
let currentMinScore = 0;

export function parseCardScore(card: Element): { score: number; reviews: number } {
  const scoreEl = card.querySelector('.score .value, .score');
  if (!scoreEl) return { score: 0, reviews: 0 };
  const txt = String(scoreEl.textContent || '').replace(/\s+/g, ' ').trim();
  const sMatch = txt.match(/([0-5](?:\.\d{1,2})?)\s*(?:分|stars?|\/)/i) || txt.match(/^([0-5]\.\d{1,2})\b/);
  const score = sMatch ? parseFloat(sMatch[1]) : 0;
  const rMatch = txt.match(/(\d[\d,]*)\s*(?:人|評價|评价|reviews?)/i);
  const reviews = rMatch ? parseInt(rMatch[1].replace(/,/g, ''), 10) : 0;
  return { score: Number.isFinite(score) && score <= 5 ? score : 0, reviews: Number.isFinite(reviews) ? reviews : 0 };
}

export function applyRatingFilter(list: HTMLElement): void {
  const items = Array.from(list.querySelectorAll<HTMLElement>(':scope > .item'));
  items.forEach((it, idx) => {
    if (!originalOrder.has(it)) originalOrder.set(it, idx);
  });

  for (const it of items) {
    const { score } = parseCardScore(it);
    const hidden = currentMinScore > 0 && score < currentMinScore;
    it.style.display = hidden ? 'none' : '';
  }

  const sorted = items.slice().sort((a, b) => {
    if (currentSort === 'native') {
      return (originalOrder.get(a) ?? 0) - (originalOrder.get(b) ?? 0);
    }
    const sa = parseCardScore(a);
    const sb = parseCardScore(b);
    if (currentSort === 'score') return sb.score - sa.score || sb.reviews - sa.reviews;
    if (currentSort === 'reviews') return sb.reviews - sa.reviews || sb.score - sa.score;
    // heat
    const ha = sa.score * Math.log10(Math.max(10, sa.reviews + 10));
    const hb = sb.score * Math.log10(Math.max(10, sb.reviews + 10));
    return hb - ha;
  });

  for (const node of sorted) {
    list.appendChild(node);
  }
}

function buildHiddenFunnelBar(list: HTMLElement): void {
  if (!getBoolPref(STORE_KEYS.ratingFilterEnabled, true)) return;
  if (list.previousElementSibling?.classList.contains('jf-list-bar')) return;
  // Reset cross-page sort to native whenever entering a fresh list page.
  currentSort = 'native';
  currentMinScore = 0;

  const bar = document.createElement('div');
  bar.className = 'jf-list-bar';
  bar.innerHTML = `
    <button type="button" class="jf-funnel-btn" id="jfFunnelBtn" title="评分与热度筛选（默认收起）" aria-label="评分与热度筛选">
      ${ICONS.funnel}
      <span class="jf-funnel-dot" id="jfFunnelDot" hidden></span>
    </button>
    <div class="jf-filter-pop" id="jfFilterPop">
      <div class="jf-row-between">
        <strong style="color:var(--jf-fg)">评分热度筛选</strong>
        <button type="button" class="jf-pill is-ghost" id="jfFilterReset" style="height:22px;padding:0 6px">重置</button>
      </div>
      <div>
        <div class="jf-filter-label">排序方式（默认遵循原站顺序）</div>
        <div class="jf-filter-row">
          ${(['native', 'heat', 'score', 'reviews'] as SortMode[])
            .map(
              (m) =>
                `<button type="button" class="jf-pill ${m === 'native' ? 'is-primary' : 'is-outline'}" data-sort="${m}">${
                  m === 'native' ? '原站' : m === 'heat' ? '热度' : m === 'score' ? '评分' : '评价数'
                }</button>`,
            )
            .join('')}
        </div>
      </div>
      <div>
        <div class="jf-filter-label">最低评分</div>
        <div class="jf-filter-row">
          ${['0', '4.0', '4.5', '4.8']
            .map(
              (v) =>
                `<button type="button" class="jf-pill ${v === '0' ? 'is-primary' : 'is-outline'}" data-min="${v}">${
                  v === '0' ? '不限' : `≥ ${v}`
                }</button>`,
            )
            .join('')}
        </div>
      </div>
    </div>`;

  list.parentElement?.insertBefore(bar, list);

  const btn = bar.querySelector<HTMLButtonElement>('#jfFunnelBtn')!;
  const pop = bar.querySelector<HTMLElement>('#jfFilterPop')!;
  const dot = bar.querySelector<HTMLElement>('#jfFunnelDot')!;

  const syncUi = () => {
    const active = currentSort !== 'native' || currentMinScore > 0;
    btn.classList.toggle('is-active', active || pop.classList.contains('is-open'));
    dot.hidden = !active;
    pop.querySelectorAll<HTMLButtonElement>('[data-sort]').forEach((b) => {
      b.className = `jf-pill ${b.dataset.sort === currentSort ? 'is-primary' : 'is-outline'}`;
    });
    pop.querySelectorAll<HTMLButtonElement>('[data-min]').forEach((b) => {
      b.className = `jf-pill ${parseFloat(b.dataset.min || '0') === currentMinScore ? 'is-primary' : 'is-outline'}`;
    });
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    pop.classList.toggle('is-open');
    syncUi();
  });
  pop.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => {
    if (pop.classList.contains('is-open')) {
      pop.classList.remove('is-open');
      syncUi();
    }
  });

  pop.querySelectorAll<HTMLButtonElement>('[data-sort]').forEach((b) => {
    b.onclick = () => {
      currentSort = (b.dataset.sort as SortMode) || 'native';
      applyRatingFilter(list);
      syncUi();
    };
  });
  pop.querySelectorAll<HTMLButtonElement>('[data-min]').forEach((b) => {
    b.onclick = () => {
      currentMinScore = parseFloat(b.dataset.min || '0') || 0;
      applyRatingFilter(list);
      syncUi();
    };
  });
  bar.querySelector('#jfFilterReset')?.addEventListener('click', () => {
    currentSort = 'native';
    currentMinScore = 0;
    applyRatingFilter(list);
    syncUi();
  });
}

function cardIdentity(item: Element): { slug: string; code: string } {
  const a = item.querySelector<HTMLAnchorElement>('a.box[href*="/v/"], a[href*="/v/"]');
  const href = a?.getAttribute('href') || '';
  const sm = href.match(/\/v\/([^/?#]+)/);
  const slug = sm ? decodeURIComponent(sm[1]) : '';
  const codeEl = item.querySelector('.video-title strong, .video-number');
  const code = normalizeCode(extractCodeFromText(codeEl?.textContent || item.getAttribute('data-code') || ''));
  return { slug, code };
}

function attach115Button(actionsEl: HTMLElement, code: string, videos: Pan115Video[] | null): void {
  let btn = actionsEl.querySelector<HTMLButtonElement>('.jf-btn-115');
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'jf-pill is-115 jf-btn-115';
    actionsEl.appendChild(btn);
  }
  btn.innerHTML = `<span class="jf-dot"></span>${ICONS.cloudPlay}<span>115 播放</span>`;
  btn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    Pan115.playFromCard(code, videos);
  };
}

let mediaObserver: IntersectionObserver | null = null;

function ensureMediaObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver !== 'function') return null;
  if (mediaObserver) return mediaObserver;
  mediaObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const card = entry.target as HTMLElement;
        mediaObserver?.unobserve(card);
        const code = card.dataset.jfCode || '';
        const btn = card.querySelector<HTMLAnchorElement>('.jf-btn-media');
        if (!code || !btn || btn.dataset.jfHit === '1') continue;
        checkMediaExists(code)
          .then((res) => {
            if (!res?.hit || !btn.isConnected) return;
            const isJf = res.server.type === 'jellyfin';
            btn.className = `jf-pill jf-btn-media ${isJf ? 'is-jellyfin' : 'is-emby'}`;
            btn.href = res.url;
            btn.dataset.jfHit = '1';
            btn.innerHTML = `<span class="jf-dot"></span><span>${isJf ? 'Jellyfin' : 'Emby'}</span>`;
          })
          .catch(() => {});
      }
    },
    { rootMargin: '400px 0px' },
  );
  return mediaObserver;
}

export function decorateListItems(items: Element[]): void {
  const show115 = Pan115.conf().listPlayBtn;
  const ltxOn = isLtxEnabled();
  const batch115: Array<{ code: string; actionsEl: HTMLElement }> = [];
  const obs = ensureMediaObserver();

  for (const item of items) {
    if (!(item instanceof HTMLElement)) continue;
    upgradeCardCover(item);
    const { slug, code } = cardIdentity(item);
    if (!code) continue;
    item.dataset.jfCode = code;

    // [D3] LTX highlight & badge
    if (ltxOn) {
      const m = matchLtxItem(slug, code);
      item.classList.toggle('jf-ltx-hit', m.hit);
      const cover = item.querySelector('.cover');
      if (cover) {
        let badge = cover.querySelector<HTMLElement>('.jf-ltx-badge');
        if (m.hit) {
          if (!badge) {
            badge = document.createElement('span');
            badge.className = 'jf-ltx-badge';
            cover.appendChild(badge);
          }
          badge.textContent = m.discoveredCount > 0 ? `LTX·${m.discoveredCount}` : 'LTX';
        } else {
          badge?.remove();
        }
      }
    }

    const box = item.querySelector('a.box, .box') || item;
    let tagsEl = box.querySelector<HTMLElement>(':scope > .tags');
    if (!tagsEl) {
      tagsEl = document.createElement('div');
      tagsEl.className = 'tags has-addons';
      box.appendChild(tagsEl);
    }

    let actionsEl = tagsEl.querySelector<HTMLElement>('.jf-card-actions');
    if (actionsEl) continue;
    actionsEl = document.createElement('div');
    actionsEl.className = 'jf-card-actions';

    // 1. Trailer button
    const trBtn = document.createElement('button');
    trBtn.type = 'button';
    trBtn.className = 'jf-pill is-outline';
    trBtn.innerHTML = `${ICONS.play}<span>预告片</span>`;
    trBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openTrailerPlayer(code);
    };
    actionsEl.appendChild(trBtn);

    // 2. Emby / Jellyfin button
    const mediaLocal = lookupMediaLocal(code);
    if (mediaLocal) {
      const a = document.createElement('a');
      a.target = '_blank';
      a.rel = 'noopener';
      a.href = mediaLocal.url;
      if (mediaLocal.hit) {
        const isJf = mediaLocal.server.type === 'jellyfin';
        a.className = `jf-pill jf-btn-media ${isJf ? 'is-jellyfin' : 'is-emby'}`;
        a.dataset.jfHit = '1';
        a.innerHTML = `<span class="jf-dot"></span><span>${isJf ? 'Jellyfin' : 'Emby'}</span>`;
      } else {
        a.className = 'jf-pill is-outline jf-btn-media';
        a.innerHTML = `${ICONS.search}<span>媒体库</span>`;
        obs?.observe(item);
      }
      a.onclick = (e) => e.stopPropagation();
      actionsEl.appendChild(a);
    }

    // 3. 115 Play button (instant cache + batch index lookup)
    if (show115) {
      const cached = Pan115.getCachedVideos(code);
      if (cached && cached.length) {
        attach115Button(actionsEl, code, cached);
      } else if (Pan115.hasCachedHit(code)) {
        attach115Button(actionsEl, code, null);
      }
      batch115.push({ code, actionsEl });
    }

    tagsEl.appendChild(actionsEl);
  }

  if (show115 && batch115.length) {
    Pan115.lookupIndexCodes(batch115.map((b) => b.code))
      .then((res) => {
        for (const b of batch115) {
          if (!b.actionsEl.isConnected) continue;
          const vids = res.hits[b.code];
          if (vids && vids.length) {
            attach115Button(b.actionsEl, b.code, vids);
          } else if (res.ready && !Pan115.hasCachedHit(b.code)) {
            b.actionsEl.querySelector('.jf-btn-115')?.remove();
          }
        }
      })
      .catch(() => {});
  }
}

export function applyLtxOnlyClass(on: boolean): void {
  document.querySelectorAll('.movie-list').forEach((list) => {
    list.classList.toggle('jf-ltx-only', on);
  });
}

function setupInfiniteScroll(list: HTMLElement): void {
  if (!getBoolPref(STORE_KEYS.infiniteScroll, true)) return;
  if (list.dataset.jfInfInit === '1') return;
  list.dataset.jfInfInit = '1';

  const seen = new Set<string>();
  list.querySelectorAll('.item').forEach((it) => {
    const id = cardIdentity(it);
    if (id.slug) seen.add(`s:${id.slug}`);
    if (id.code) seen.add(`c:${id.code}`);
  });

  const sentinel = document.createElement('div');
  sentinel.className = 'jf-scroll-status';
  sentinel.textContent = '';
  list.parentElement?.appendChild(sentinel);

  let loading = false;
  let nextUrl = document.querySelector<HTMLAnchorElement>('a.pagination-next[href]:not(.is-disabled)')?.getAttribute('href') || '';
  if (!nextUrl) return;

  const loadNext = async () => {
    if (loading || !nextUrl) return;
    loading = true;
    sentinel.textContent = '正在加载下一页…';
    try {
      const resp = await fetch(nextUrl, { credentials: 'same-origin' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const incoming = Array.from(doc.querySelectorAll('.movie-list .item'));
      const added: Element[] = [];
      for (const el of incoming) {
        const id = cardIdentity(el);
        const dup = (id.slug && seen.has(`s:${id.slug}`)) || (id.code && seen.has(`c:${id.code}`));
        if (dup) continue;
        if (id.slug) seen.add(`s:${id.slug}`);
        if (id.code) seen.add(`c:${id.code}`);
        const imported = document.importNode(el, true);
        list.appendChild(imported);
        added.push(imported);
      }
      if (added.length) decorateListItems(added);
      const nextA = doc.querySelector<HTMLAnchorElement>('a.pagination-next[href]:not(.is-disabled)');
      nextUrl = nextA?.getAttribute('href') || '';
      sentinel.textContent = nextUrl ? '' : '已到底部';
    } catch {
      sentinel.textContent = '加载失败，稍后滚动重试';
    } finally {
      loading = false;
    }
  };

  if (typeof IntersectionObserver === 'function') {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadNext();
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(sentinel);
  }
}

export function initListView(): void {
  const lists = Array.from(document.querySelectorAll<HTMLElement>('.movie-list'));
  if (!lists.length) return;
  const ltxOn = isLtxFilterOn();
  for (const list of lists) {
    list.classList.toggle('jf-ltx-only', ltxOn);
    buildHiddenFunnelBar(list);
    decorateListItems(Array.from(list.querySelectorAll('.item')));
    setupInfiniteScroll(list);
    if (list.dataset.jfModeObs !== '1' && typeof MutationObserver === 'function') {
      list.dataset.jfModeObs = '1';
      new MutationObserver(() => {
        list.querySelectorAll('.item').forEach((it) => upgradeCardCover(it));
      }).observe(list, { attributes: true, attributeFilter: ['class'] });
    }
  }
}
