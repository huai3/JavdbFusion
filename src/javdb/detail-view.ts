/**
 * JAVDB Detail View:
 * - Minimal 2-column Cinema × Linear Hybrid Hero wrapped in #jf-detail-shell
 * - Hides native .video-detail residue (soft-hides panel containing action buttons, keeps modals intact)
 * - [F3 Retained] Honor gold badges parsed from native .ranking-tags / .panel-block
 * - [E7 Retained] Single DMM/FANZA info link only
 * - [E3 Retained] Original Japanese title + optional Google Translate zh-CN subtitle
 * - 5 clean tabs: 概览 / 磁力链接 / 短评 · 真最新 / 相关清单 / 预览图
 * - Moves native .tile-images.preview-images into #jf-pane-preview (preserves Fancybox zoom)
 * - Manages native .columns[data-controller="movie-tab"] cleanly across magnet / list tabs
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

interface LinkItem {
  text: string;
  href: string;
  isMale?: boolean;
}

type DetailTabKey = 'overview' | 'magnet' | 'review' | 'list' | 'preview';

function parseAwards(root: ParentNode = document): AwardBadge[] {
  const out: AwardBadge[] = [];
  const seen = new Set<string>();
  const nodes = root.querySelectorAll<HTMLAnchorElement>(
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

function findPanelBlock(root: ParentNode, labelRe: RegExp): Element | null {
  const blocks = root.querySelectorAll('.movie-panel-info .panel-block, .video-meta-panel .panel-block');
  for (const b of Array.from(blocks)) {
    const lbl = (b.querySelector('strong')?.textContent || '').replace(/[:：\s]/g, '');
    if (labelRe.test(lbl)) return b;
  }
  return null;
}

function extractMetaField(root: ParentNode, labelRe: RegExp): string {
  const b = findPanelBlock(root, labelRe);
  if (!b) return '';
  return b.querySelector('.value')?.textContent?.replace(/\s+/g, ' ').trim() || '';
}

function extractMetaLink(root: ParentNode, labelRe: RegExp): LinkItem | null {
  const b = findPanelBlock(root, labelRe);
  if (!b) return null;
  const a = b.querySelector<HTMLAnchorElement>('.value a[href]');
  if (a) {
    const text = a.textContent?.trim() || '';
    const href = a.getAttribute('href') || '';
    if (text) return { text, href };
  }
  const text = b.querySelector('.value')?.textContent?.replace(/\s+/g, ' ').trim() || '';
  return text ? { text, href: '' } : null;
}

function extractActors(root: ParentNode): LinkItem[] {
  const b = findPanelBlock(root, /演員|演员/);
  if (!b) return [];
  const out: LinkItem[] = [];
  b.querySelectorAll<HTMLAnchorElement>('a[href^="/actors/"]').forEach((a) => {
    const text = a.textContent?.trim() || '';
    const href = a.getAttribute('href') || '';
    if (!text) return;
    const sym = a.nextElementSibling;
    const isMale = Boolean(sym && (sym.classList.contains('male') || /♂/.test(sym.textContent || '')));
    out.push({ text, href, isMale });
  });
  return out;
}

function extractCategories(root: ParentNode): LinkItem[] {
  const b = findPanelBlock(root, /類別|类别|標籤|标签/);
  if (!b) return [];
  const out: LinkItem[] = [];
  const scope = b.querySelector('.value') || b;
  scope.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
    const text = a.textContent?.trim() || '';
    const href = a.getAttribute('href') || '';
    if (text) out.push({ text, href });
  });
  return out.slice(0, 10);
}

function extractDetailCode(root: ParentNode): string {
  const codeBlock = extractMetaField(root, /番號|番号|ID/i);
  const fromBlock = normalizeCode(extractCodeFromText(codeBlock) || codeBlock);
  if (fromBlock) return fromBlock;
  const h2 = root.querySelector('h2.title')?.textContent || '';
  return normalizeCode(extractCodeFromText(h2));
}

function parseTabCount(link: HTMLAnchorElement | null | undefined): string {
  if (!link) return '';
  const m = (link.textContent || '').match(/[（(]\s*(\d+)\s*[)）]/);
  return m ? m[1] : '';
}

function renderLinkOrText(item: LinkItem | null): string {
  if (!item) return '-';
  if (item.href) {
    return `<a class="jf-meta-link" href="${escapeHtml(safeHref(item.href, '#'))}">${escapeHtml(item.text)}</a>`;
  }
  return escapeHtml(item.text);
}

interface NativeActionProxy {
  key: 'wishlist' | 'watched' | 'list';
  label: string;
  findEl: () => HTMLElement | null;
}

function buildNativeActionProxies(detailRoot: HTMLElement): NativeActionProxy[] {
  const candidates: NativeActionProxy[] = [
    {
      key: 'wishlist',
      label: '想看',
      findEl: () =>
        Array.from(detailRoot.querySelectorAll<HTMLElement>('.review-buttons a, .review-buttons button, .panel-block .buttons a, .panel-block .buttons button')).find(
          (el) => /想看|取消想看/.test(el.textContent || ''),
        ) || null,
    },
    {
      key: 'watched',
      label: '看过',
      findEl: () =>
        Array.from(detailRoot.querySelectorAll<HTMLElement>('.review-buttons a, .review-buttons button, .panel-block .buttons a, .panel-block .buttons button')).find(
          (el) => /看過|看过|已看/.test(el.textContent || ''),
        ) || null,
    },
    {
      key: 'list',
      label: '存入清单',
      findEl: () =>
        detailRoot.querySelector<HTMLElement>('.button-collect, .button-uncollect, [data-target="#modal-save-list"], a[href*="/lists/"]') ||
        Array.from(detailRoot.querySelectorAll<HTMLElement>('.review-buttons a, .review-buttons button, .panel-block .buttons a, .panel-block .buttons button')).find(
          (el) => /存入清單|存入清单|收藏清單|清單|清单/.test(el.textContent || ''),
        ) ||
        null,
    },
  ];
  return candidates.filter((c) => c.findEl() !== null);
}

function teardownHiddenVideos(container: Element): void {
  container.querySelectorAll<HTMLVideoElement>('video').forEach((v) => {
    try {
      v.pause();
      v.removeAttribute('src');
      v.querySelectorAll('source').forEach((s) => s.remove());
      v.load();
    } catch {
      // ignore
    }
  });
}

export function initDetailView(): void {
  const detailRoot = document.querySelector<HTMLElement>('.video-detail');
  if (!detailRoot || document.getElementById('jf-detail-shell')) return;

  applyBlockJavdbTranslate();

  // Extract all metadata & links BEFORE hiding native DOM.
  const code = extractDetailCode(detailRoot);
  const slug = location.pathname.match(/^\/v\/([^/?#]+)/)?.[1] || '';
  const origTitle = extractOriginalTitle() || detailRoot.querySelector('h2.title')?.textContent?.trim() || code;
  const coverImg = detailRoot.querySelector<HTMLImageElement>('.column-video-cover img, .video-cover')?.src || '';
  const actors = extractActors(detailRoot);
  const actorText = actors.map((a) => a.text).join(', ') || extractMetaField(detailRoot, /演員|演员/i);
  const makerLink = extractMetaLink(detailRoot, /片商|製作|制作/i);
  const makerText = makerLink?.text || '';
  const directorLink = extractMetaLink(detailRoot, /導演|导演/i);
  const seriesLink = extractMetaLink(detailRoot, /系列/i);
  const categories = extractCategories(detailRoot);
  const date = extractMetaField(detailRoot, /日期/i);
  const duration = extractMetaField(detailRoot, /時長|时长/i);
  const score = extractMetaField(detailRoot, /評分|评分/i);
  const awards = parseAwards(detailRoot);
  const dmmUrl = `https://www.dmm.co.jp/search/=/searchstr=${encodeURIComponent(code)}/`;
  const nativeActions = buildNativeActionProxies(detailRoot);

  // Locate reusable native nodes BEFORE hiding children.
  const nativePreview =
    detailRoot.querySelector<HTMLElement>('.tile-images.preview-images') ||
    document.querySelector<HTMLElement>('.tile-images.preview-images');
  const nativeMovieTab = detailRoot.querySelector<HTMLElement>('.columns[data-controller="movie-tab"]');
  const previewCount = nativePreview
    ? nativePreview.querySelectorAll('.tile-item, .preview-video-container').length
    : 0;
  const reviewCount = parseTabCount(nativeMovieTab?.querySelector<HTMLAnchorElement>('a.review-tab'));
  const listCount = parseTabCount(nativeMovieTab?.querySelector<HTMLAnchorElement>('a.list-tab'));

  // Build unified detail shell wrapper.
  const shell = document.createElement('div');
  shell.id = 'jf-detail-shell';

  // Hero card
  const hero = document.createElement('section');
  hero.id = 'jf-detail-hero';
  const actorsHtml = actors.length
    ? actors
        .slice(0, 14)
        .map(
          (a) =>
            `<a class="jf-meta-link${a.isMale ? ' is-male' : ''}" href="${escapeHtml(safeHref(a.href, '#'))}">${escapeHtml(a.text)}</a>`,
        )
        .join('')
    : escapeHtml(actorText || '-');
  const tagsHtml = categories.length
    ? `<div class="jf-hero-tags">${categories
        .map((c) => `<a class="jf-meta-link is-tag" href="${escapeHtml(safeHref(c.href, '#'))}">${escapeHtml(c.text)}</a>`)
        .join('')}</div>`
    : '';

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
        <div class="jf-hero-meta-full"><strong>演员：</strong><span class="jf-meta-links">${actorsHtml}</span></div>
        <div><strong>片商：</strong>${renderLinkOrText(makerLink)}</div>
        <div><strong>导演：</strong>${renderLinkOrText(directorLink)}</div>
        ${seriesLink ? `<div><strong>系列：</strong>${renderLinkOrText(seriesLink)}</div>` : ''}
        <div><strong>发行：</strong>${escapeHtml(date || '-')}</div>
        ${duration ? `<div><strong>时长：</strong>${escapeHtml(duration)}</div>` : ''}
        <div><strong>评分：</strong>${escapeHtml(score || '-')}</div>
      </div>
      ${tagsHtml}
      <div class="jf-hero-acts" id="jfHeroActs">
        <button type="button" class="jf-pill is-primary" id="jfHeroTrailer">${ICONS.play}<span>播放预告片</span></button>
      </div>
    </div>`;

  shell.appendChild(hero);

  // Build 5 clean tabs (preview tab sits next to 相关清单; hidden when empty).
  const tabsBar = document.createElement('div');
  tabsBar.className = 'jf-detail-tabs';
  const tabBadge = (cnt: string | number) =>
    cnt !== '' && cnt !== 0 ? `<span class="jf-dtab-cnt">${escapeHtml(String(cnt))}</span>` : '';
  tabsBar.innerHTML = `
    <button type="button" class="jf-dtab is-active" data-dtab="overview">概览</button>
    <button type="button" class="jf-dtab" data-dtab="magnet">磁力链接</button>
    <button type="button" class="jf-dtab" data-dtab="review">短评 · 真最新${tabBadge(reviewCount)}</button>
    <button type="button" class="jf-dtab" data-dtab="list">相关清单${tabBadge(listCount)}</button>
    ${previewCount > 0 ? `<button type="button" class="jf-dtab" data-dtab="preview">预览图${tabBadge(previewCount)}</button>` : ''}`;
  shell.appendChild(tabsBar);

  // Build 5 dedicated tab panes inside #jf-detail-shell.
  const overviewPane = document.createElement('div');
  overviewPane.id = 'jf-pane-overview';

  const magnetPane = document.createElement('div');
  magnetPane.id = 'jf-pane-magnet';
  magnetPane.hidden = true;

  const reviewPane = document.createElement('div');
  reviewPane.id = 'jf-pane-review';
  reviewPane.hidden = true;

  const listPane = document.createElement('div');
  listPane.id = 'jf-pane-list';
  listPane.hidden = true;

  const previewPane = document.createElement('div');
  previewPane.id = 'jf-pane-preview';
  previewPane.hidden = true;

  shell.append(overviewPane, magnetPane, reviewPane, listPane, previewPane);

  // Move native preview gallery into #jf-pane-preview (preserves Fancybox zoom bindings).
  if (nativePreview && previewCount > 0) {
    const pvCard = document.createElement('div');
    pvCard.className = 'jf-section-card jf-preview-card';
    pvCard.appendChild(nativePreview);
    previewPane.appendChild(pvCard);

    nativePreview.querySelectorAll<HTMLElement>('.preview-video-container').forEach((pvBox) => {
      if (!pvBox.querySelector('.jf-pv-badge')) {
        const badge = document.createElement('span');
        badge.className = 'jf-pv-badge';
        badge.textContent = '▶ 预告片';
        pvBox.appendChild(badge);
      }
      pvBox.addEventListener(
        'click',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          openTrailerPlayer(code);
        },
        true,
      );
    });
  }

  // Move nativeMovieTab immediately into #jf-pane-magnet (hidden on overview) so it never leaks below.
  if (nativeMovieTab) {
    magnetPane.appendChild(nativeMovieTab);
  }

  // Hide ALL remaining native children inside .video-detail (soft-hide action panel, preserve modals).
  Array.from(detailRoot.children).forEach((ch) => {
    if (ch === nativeMovieTab || ch.matches?.('.columns[data-controller="movie-tab"]')) return;
    if (ch.classList.contains('modal')) return;
    if (ch.querySelector('.panel-block .buttons, .review-buttons')) {
      ch.classList.add('jf-hide-soft');
    } else {
      ch.classList.add('jf-hide-native');
    }
    teardownHiddenVideos(ch);
  });

  // Insert unified shell before native .video-detail.
  detailRoot.parentElement?.insertBefore(shell, detailRoot);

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

  // Native action proxy buttons (想看 / 看过 / 存入清单) so hiding .video-meta-panel keeps core site actions working.
  if (nativeActions.length) {
    const sep = document.createElement('span');
    sep.className = 'jf-acts-spacer';
    acts.appendChild(sep);
    for (const act of nativeActions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'jf-pill is-outline';
      btn.textContent = act.label;
      btn.onclick = () => {
        const real = act.findEl();
        if (real) real.click();
        else showToast(`未找到原站「${act.label}」按钮`, false);
      };
      acts.appendChild(btn);
    }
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
        const trailerBtn = acts.querySelector('#jfHeroTrailer');
        if (trailerBtn && trailerBtn.nextSibling) {
          acts.insertBefore(b115, trailerBtn.nextSibling);
        } else {
          acts.appendChild(b115);
        }

        const bIina = document.createElement('button');
        bIina.type = 'button';
        bIina.className = 'jf-pill is-outline';
        bIina.textContent = 'IINA 直播';
        bIina.onclick = () => Pan115.launchExternalPlayer('iina', v0.pickcode, code);
        b115.insertAdjacentElement('afterend', bIina);
      })
      .catch(() => {});
  }

  const metaObj = { title: origTitle, actor: actorText, maker: makerText };

  // Enhance native magnet rows (strictly Copy + Push 115)
  enhanceNativeMagnetRows(code, metaObj);

  let reviewLoaded = false;
  let reviewSort: 'newest' | 'hottest' | 'native' = 'newest';
  let reviewOnlyMag = false;
  let cachedReviews: ReviewItem[] = [];

  const renderReviews = () => {
    const filtered = reviewOnlyMag
      ? cachedReviews.filter((r) => r.magnets.length || r.ed2ks.length || r.isLtx)
      : cachedReviews;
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
          bPush.onclick = () => Pan115.pushLink(l, { code, ...metaObj });
          actEl.append(bCopy, bPush);
        }
      }
      listEl.appendChild(card);
    }
  };

  const switchTab = (tab: DetailTabKey) => {
    tabsBar.querySelectorAll<HTMLButtonElement>('.jf-dtab').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.dtab === tab);
    });
    overviewPane.hidden = tab !== 'overview';
    magnetPane.hidden = tab !== 'magnet';
    reviewPane.hidden = tab !== 'review';
    listPane.hidden = tab !== 'list';
    previewPane.hidden = tab !== 'preview';

    if (tab === 'magnet') {
      if (nativeMovieTab) {
        if (nativeMovieTab.parentNode !== magnetPane) magnetPane.appendChild(nativeMovieTab);
        const firstTab = nativeMovieTab.querySelector<HTMLAnchorElement>('.tabs li:first-child a');
        const firstLi = firstTab?.closest('li');
        if (firstTab && !firstLi?.classList.contains('is-active')) {
          try {
            firstTab.click();
          } catch {
            // ignore
          }
        }
      }
      enhanceNativeMagnetRows(code, metaObj);
      setTimeout(() => enhanceNativeMagnetRows(code, metaObj), 300);
    } else if (tab === 'list') {
      if (nativeMovieTab) {
        if (nativeMovieTab.parentNode !== listPane) listPane.appendChild(nativeMovieTab);
        const listTabLink = nativeMovieTab.querySelector<HTMLAnchorElement>('a.list-tab');
        if (listTabLink) {
          try {
            listTabLink.click();
          } catch {
            // ignore
          }
        }
      }
    } else if (tab === 'review') {
      if (!reviewLoaded && slug) {
        reviewLoaded = true;
        reviewPane.innerHTML =
          '<div class="jf-section-card" style="font-size:12.5px;color:var(--jf-fg-3)">正在并发抓取短评并按真时间倒序整理…</div>';
        fetchAllWebReviews(slug, { maxPages: 6 })
          .then((res) => {
            cachedReviews = res.items;
            renderReviews();
          })
          .catch(() => {
            reviewPane.innerHTML =
              '<div class="jf-section-card" style="font-size:12.5px;color:var(--jf-err)">短评抓取失败，请稍后重试。</div>';
          });
      }
    }
  };

  tabsBar.querySelectorAll<HTMLButtonElement>('.jf-dtab').forEach((b) => {
    b.addEventListener('click', () => switchTab(b.dataset.dtab as DetailTabKey));
  });

  // Overview pane: LTX dual-source hub + compact collapsible subtitle search bar
  const hub = buildLtxHubCard(code, slug, metaObj, () => switchTab('review'));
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
