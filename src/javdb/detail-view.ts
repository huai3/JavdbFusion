/**
 * JAVDB Detail View:
 * - Minimal 2-column Cinema × Linear Hybrid Hero
 * - [F3 Retained] Honor gold badges parsed from native .ranking-tags / .panel-block
 * - [E7 Retained] Single DMM/FANZA info link only
 * - [E3 Retained] Original Japanese title + optional Google Translate zh-CN subtitle
 * - 4 clean tabs: 概览 / 磁力 / 短评 / 相关清单
 * - [D3] Dual-source LTX hub placed in Overview + compact collapsible subtitle bar
 * - [E1] True chronological reviews tab with magnet/LTX filter & one-click 115 push
 * - [B1] Detail page auto-penetrates /api/115/find on local index miss (self-healing YUJ-011)
 */

import { lookupMediaLocal } from '../services/medialib';
import { Pan115 } from '../services/pan115';
import { extractLinksFromText, fetchAllWebReviews, sortReviews, type ReviewItem } from '../services/reviews';
import { openTrailerPlayer } from '../services/trailer';
import { extractCodeFromText, normalizeCode } from '../shared/code';
import { escapeHtml, formatBytes, safeHref, showToast } from '../shared/dom';
import { ICONS } from '../shared/icons';
import { copyText } from '../shared/storage';
import { buildLtxHubCard, enhanceNativeMagnetRows } from './magnet-ltx';
import { applyBlockJavdbTranslate, extractOriginalTitle, translateToZhCN } from './title-translate';

interface AwardBadge {
  name: string;
  rankTxt: string;
  href: string;
}

function parseAwards(): AwardBadge[] {
  const out: AwardBadge[] = [];
  const seen = new Set<string>();
  const nodes = document.querySelectorAll<HTMLAnchorElement>(
    '.ranking-tags a, a.tags.has-addons, .panel-block a[href*="/rankings/"]',
  );
  nodes.forEach((a) => {
    const href = a.getAttribute('href') || '';
    const dark = a.querySelector('.tag.is-dark')?.textContent?.trim() || '';
    const warn = a.querySelector('.tag.is-warning')?.textContent?.trim() || '';
    let rankTxt = dark;
    let name = warn || a.textContent?.trim() || '';
    if (!rankTxt) {
      const m = name.match(/No\.?\s*(\d+)/i);
      if (m) rankTxt = `No.${m[1]}`;
    }
    if (rankTxt) name = name.replace(rankTxt, '').trim();
    const key = `${href}|${name}|${rankTxt}`;
    if (!key || seen.has(key) || (!name && !rankTxt)) return;
    seen.add(key);
    out.push({ name: name || '荣誉榜', rankTxt, href });
  });
  return out;
}

function extractMetaField(labelRe: RegExp): string {
  const blocks = document.querySelectorAll('.movie-panel-info .panel-block, .video-meta-panel .panel-block');
  for (const b of Array.from(blocks)) {
    const lbl = b.querySelector('strong')?.textContent?.trim() || '';
    if (labelRe.test(lbl)) {
      const val = b.querySelector('.value')?.textContent?.replace(/\s+/g, ' ').trim() || '';
      if (val) return val;
    }
  }
  return '';
}

function extractDetailCode(): string {
  const codeBlock = extractMetaField(/番號|番号|ID/i);
  const fromBlock = normalizeCode(extractCodeFromText(codeBlock) || codeBlock);
  if (fromBlock) return fromBlock;
  const h2 = document.querySelector('.video-detail h2.title')?.textContent || '';
  return normalizeCode(extractCodeFromText(h2));
}

export function initDetailView(): void {
  const detailRoot = document.querySelector<HTMLElement>('.video-detail');
  if (!detailRoot || document.getElementById('jf-detail-hero')) return;

  applyBlockJavdbTranslate();

  const code = extractDetailCode();
  const slug = location.pathname.match(/^\/v\/([^/?#]+)/)?.[1] || '';
  const origTitle = extractOriginalTitle() || document.querySelector('h2.title')?.textContent?.trim() || code;
  const coverImg = document.querySelector<HTMLImageElement>('.column-video-cover img, .video-cover')?.src || '';
  const actor = extractMetaField(/演員|演员/i);
  const maker = extractMetaField(/片商|製作|制作/i);
  const date = extractMetaField(/日期/i);
  const score = extractMetaField(/評分|评分/i);
  const awards = parseAwards();
  const dmmUrl = `https://www.dmm.co.jp/search/=/searchstr=${encodeURIComponent(code)}/`;

  // Hero card
  const hero = document.createElement('section');
  hero.id = 'jf-detail-hero';
  hero.innerHTML = `
    <div class="jf-hero-cover">
      ${coverImg ? `<img src="${escapeHtml(coverImg)}" referrerpolicy="no-referrer" alt="${escapeHtml(code)}">` : ''}
    </div>
    <div>
      <div class="jf-hero-head">
        <span class="jf-hero-code">${escapeHtml(code || 'DETAIL')}</span>
        ${awards
          .slice(0, 3)
          .map(
            (w) =>
              `<a class="jf-pill is-gold" href="${escapeHtml(safeHref(w.href, '#'))}">${ICONS.trophy}<span>${escapeHtml(
                `${w.name}${w.rankTxt ? ` ${w.rankTxt}` : ''}`,
              )}</span></a>`,
          )
          .join('')}
        <a class="jf-pill is-outline" href="${escapeHtml(dmmUrl)}" target="_blank" rel="noopener">DMM 信息 ${ICONS.external}</a>
      </div>
      <h1 class="jf-hero-title">${escapeHtml(origTitle)}</h1>
      <p class="jf-hero-trans" id="jfHeroTrans" hidden></p>
      <div class="jf-hero-meta">
        <div><strong>演员：</strong>${escapeHtml(actor || '-')}</div>
        <div><strong>片商：</strong>${escapeHtml(maker || '-')}</div>
        <div><strong>发行：</strong>${escapeHtml(date || '-')}</div>
        <div><strong>评分：</strong>${escapeHtml(score || '-')}</div>
      </div>
      <div class="jf-hero-acts" id="jfHeroActs">
        <button type="button" class="jf-pill is-primary" id="jfHeroTrailer">${ICONS.play}<span>播放预告片</span></button>
      </div>
    </div>`;

  detailRoot.parentElement?.insertBefore(hero, detailRoot);

  // [E3] Async Google translation subtitle
  translateToZhCN(origTitle)
    .then((zh) => {
      if (!zh || zh === origTitle) return;
      const el = hero.querySelector<HTMLElement>('#jfHeroTrans');
      if (el) {
        el.textContent = zh;
        el.hidden = false;
      }
    })
    .catch(() => {});

  const acts = hero.querySelector<HTMLElement>('#jfHeroActs')!;
  acts.querySelector('#jfHeroTrailer')?.addEventListener('click', () => openTrailerPlayer(code));

  // Emby / Jellyfin button
  const media = lookupMediaLocal(code);
  if (media) {
    const a = document.createElement('a');
    a.target = '_blank';
    a.rel = 'noopener';
    a.href = media.url;
    if (media.hit) {
      const isJf = media.server.type === 'jellyfin';
      a.className = `jf-pill ${isJf ? 'is-jellyfin' : 'is-emby'}`;
      a.innerHTML = `<span class="jf-dot"></span><span>${isJf ? 'Jellyfin 播放' : 'Emby 播放'}</span>`;
    } else {
      a.className = 'jf-pill is-outline';
      a.innerHTML = `${ICONS.search}<span>媒体库搜索</span>`;
    }
    acts.appendChild(a);
  }

  // 115 Play button with detail-page fallback penetration (fixes YUJ-011-style misses!)
  if (code) {
    Pan115.findVideosByCode(code, { detailFallback: true })
      .then((videos) => {
        if (!videos.length || !acts.isConnected) return;
        const v0 = videos[0];
        const sz = v0.size > 0 ? ` · ${formatBytes(v0.size)}` : '';
        const b115 = document.createElement('button');
        b115.type = 'button';
        b115.className = 'jf-pill is-115';
        b115.innerHTML = `<span class="jf-dot"></span>${ICONS.cloudPlay}<span>115 播放${escapeHtml(sz)}</span>`;
        b115.onclick = () => Pan115.openWebPlayer(code, videos);
        acts.appendChild(b115);

        const bIina = document.createElement('button');
        bIina.type = 'button';
        bIina.className = 'jf-pill is-outline';
        bIina.textContent = 'IINA 直播';
        bIina.onclick = () => Pan115.launchExternalPlayer('iina', v0.pickcode, code);
        acts.appendChild(bIina);
      })
      .catch(() => {});
  }

  // Enhance native magnet rows (strictly Copy + Push 115)
  enhanceNativeMagnetRows(code, { title: origTitle, actor, maker });

  // Build 4 clean tabs: 概览 / 磁力 / 短评 / 相关清单
  const tabsBar = document.createElement('div');
  tabsBar.className = 'jf-detail-tabs';
  tabsBar.innerHTML = `
    <button type="button" class="jf-dtab is-active" data-dtab="overview">概览</button>
    <button type="button" class="jf-dtab" data-dtab="magnet">磁力链接</button>
    <button type="button" class="jf-dtab" data-dtab="review">短评 · 真最新</button>
    <button type="button" class="jf-dtab" data-dtab="list">相关清单</button>`;
  hero.insertAdjacentElement('afterend', tabsBar);

  const overviewPane = document.createElement('div');
  overviewPane.id = 'jf-pane-overview';
  tabsBar.insertAdjacentElement('afterend', overviewPane);

  const reviewPane = document.createElement('div');
  reviewPane.id = 'jf-pane-review';
  reviewPane.hidden = true;
  overviewPane.insertAdjacentElement('afterend', reviewPane);

  // Locate native sections
  const magnetSection = document.querySelector<HTMLElement>('#magnets-content')?.closest<HTMLElement>('.message, .panel, section, div') || document.querySelector<HTMLElement>('#magnets-content');
  const nativeReviewTab = document.querySelector<HTMLAnchorElement>('a.review-tab');
  const nativeListTab = document.querySelector<HTMLAnchorElement>('a.list-tab');

  let reviewLoaded = false;
  let reviewSort: 'newest' | 'hottest' | 'native' = 'newest';
  let reviewOnlyMag = false;
  let cachedReviews: ReviewItem[] = [];

  const renderReviews = () => {
    const filtered = reviewOnlyMag ? cachedReviews.filter((r) => r.magnets.length || r.ed2ks.length || r.isLtx) : cachedReviews;
    const sorted = sortReviews(filtered, reviewSort);
    reviewPane.innerHTML = `
      <div class="jf-section-card">
        <div class="jf-review-bar">
          <div class="jf-row">
            <button type="button" class="jf-pill ${reviewSort === 'newest' ? 'is-primary' : 'is-outline'}" data-rs="newest">真·最新</button>
            <button type="button" class="jf-pill ${reviewSort === 'hottest' ? 'is-primary' : 'is-outline'}" data-rs="hottest">最热</button>
            <button type="button" class="jf-pill ${reviewSort === 'native' ? 'is-primary' : 'is-outline'}" data-rs="native">原站顺序</button>
            <button type="button" class="jf-pill ${reviewOnlyMag ? 'is-ltx' : 'is-outline'}" id="jfRevOnlyMag">只看磁力 / LTX</button>
          </div>
          <span style="font-size:12px;color:var(--jf-fg-3)">${sorted.length} 条短评</span>
        </div>
        <div id="jfRevList"></div>
      </div>`;

    reviewPane.querySelectorAll<HTMLButtonElement>('[data-rs]').forEach((b) => {
      b.onclick = () => {
        reviewSort = b.dataset.rs as 'newest' | 'hottest' | 'native';
        renderReviews();
      };
    });
    reviewPane.querySelector('#jfRevOnlyMag')?.addEventListener('click', () => {
      reviewOnlyMag = !reviewOnlyMag;
      renderReviews();
    });

    const listEl = reviewPane.querySelector<HTMLElement>('#jfRevList')!;
    if (!sorted.length) {
      listEl.innerHTML = '<div style="font-size:12.5px;color:var(--jf-fg-3);padding:12px 0">暂无符合条件的短评。</div>';
      return;
    }
    for (const r of sorted) {
      const card = document.createElement('div');
      card.className = 'jf-review-card';
      const links = extractLinksFromText(r.content);
      const allLinks = [...links.magnets, ...links.ed2ks];
      card.innerHTML = `
        <div class="jf-review-meta">
          <strong>${escapeHtml(r.author || '匿名')}</strong>
          <span>${escapeHtml(r.date || '')}</span>
          <span>👍 ${r.likes}</span>
          ${r.isLtx ? '<span class="jf-pill is-ltx" style="height:18px;font-size:10.5px;padding:0 5px">LTX</span>' : ''}
        </div>
        <div class="jf-review-body">${escapeHtml(r.content)}</div>
        ${allLinks.length ? '<div class="jf-review-acts"></div>' : ''}`;
      if (allLinks.length) {
        const actEl = card.querySelector<HTMLElement>('.jf-review-acts')!;
        for (const l of allLinks.slice(0, 4)) {
          const bCopy = document.createElement('button');
          bCopy.type = 'button';
          bCopy.className = 'jf-pill is-outline';
          bCopy.textContent = /^ed2k:/i.test(l) ? '复制 ed2k' : '复制磁力';
          bCopy.onclick = () => {
            copyText(l);
            showToast('已复制链接', true);
          };
          const bPush = document.createElement('button');
          bPush.type = 'button';
          bPush.className = 'jf-pill is-115';
          bPush.innerHTML = '<span class="jf-dot"></span>推 115';
          bPush.onclick = () => Pan115.pushLink(l, { code, title: origTitle, actor, maker });
          actEl.append(bCopy, bPush);
        }
      }
      listEl.appendChild(card);
    }
  };

  const switchTab = (tab: 'overview' | 'magnet' | 'review' | 'list') => {
    tabsBar.querySelectorAll<HTMLButtonElement>('.jf-dtab').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.dtab === tab);
    });
    overviewPane.hidden = tab !== 'overview';
    reviewPane.hidden = tab !== 'review';
    if (magnetSection) magnetSection.classList.toggle('jf-hidden-pane', tab !== 'magnet');

    if (tab === 'review') {
      nativeReviewTab?.click();
      if (!reviewLoaded && slug) {
        reviewLoaded = true;
        reviewPane.innerHTML = '<div class="jf-section-card" style="font-size:12.5px;color:var(--jf-fg-3)">正在并发抓取短评并按真时间倒序整理…</div>';
        fetchAllWebReviews(slug, { maxPages: 6 })
          .then((res) => {
            cachedReviews = res.items;
            renderReviews();
          })
          .catch(() => {
            reviewPane.innerHTML = '<div class="jf-section-card" style="font-size:12.5px;color:var(--jf-err)">短评抓取失败，请稍后重试。</div>';
          });
      }
    } else if (tab === 'list') {
      nativeListTab?.click();
    }
  };

  tabsBar.querySelectorAll<HTMLButtonElement>('.jf-dtab').forEach((b) => {
    b.addEventListener('click', () => switchTab(b.dataset.dtab as 'overview' | 'magnet' | 'review' | 'list'));
  });

  // Overview pane: LTX dual-source hub + compact collapsible subtitle search bar
  const hub = buildLtxHubCard(code, slug, { title: origTitle, actor, maker }, () => switchTab('review'));
  overviewPane.appendChild(hub);

  const subCard = document.createElement('div');
  subCard.className = 'jf-section-card jf-sub-bar';
  const subUrl = `https://subtitlecat.com/index.php?search=${encodeURIComponent(code)}`;
  subCard.innerHTML = `
    <button type="button" class="jf-sub-toggle" id="jfSubToggle">
      <span>字幕搜索（SubtitleCat · ${escapeHtml(code)}）</span>
      <span id="jfSubArrow">展开 ▼</span>
    </button>
    <div class="jf-sub-body" id="jfSubBody" hidden>
      <a class="jf-pill is-outline" href="${escapeHtml(subUrl)}" target="_blank" rel="noopener">打开 SubtitleCat 搜索 ${escapeHtml(code)} ${ICONS.external}</a>
    </div>`;
  subCard.querySelector('#jfSubToggle')?.addEventListener('click', () => {
    const body = subCard.querySelector<HTMLElement>('#jfSubBody')!;
    const arrow = subCard.querySelector<HTMLElement>('#jfSubArrow')!;
    body.hidden = !body.hidden;
    arrow.textContent = body.hidden ? '展开 ▼' : '收起 ▲';
  });
  overviewPane.appendChild(subCard);

  switchTab('overview');
}
