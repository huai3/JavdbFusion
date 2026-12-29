/**
 * Minimal Cinema × Linear Hybrid single-row topbar.
 */

import { CompanionClient } from '../services/companion';
import { isLtxFilterOn, setLtxFilterOn, syncLtxIndex } from '../services/ltx-index';
import { escapeHtml, showToast } from '../shared/dom';
import { ICONS } from '../shared/icons';
import { openSettingsModal } from './settings-modal';

export function buildHeader(onLtxToggle: (on: boolean) => void): void {
  if (document.getElementById('jf-topbar') || !document.body) return;

  const bar = document.createElement('header');
  bar.id = 'jf-topbar';

  const curQuery = new URLSearchParams(location.search).get('q') || '';
  const ltxOn = isLtxFilterOn();

  bar.innerHTML = `
    <a href="/" class="jf-brand">
      <span>JAVDB</span>
      <span class="jf-brand-ver">v${escapeHtml(__JF_VERSION__)}</span>
    </a>
    <nav class="jf-top-nav" aria-label="主导航">
      <a href="/rankings/movies?p=daily&t=censored" class="jf-pill is-primary">每日排行</a>
      <div class="jf-more-wrap">
        <button type="button" class="jf-pill is-ghost" id="jfMoreBtn">更多 ▾</button>
        <div class="jf-dropdown" id="jfMoreMenu">
          <a href="/">首页</a>
          <a href="/uncensored">无码</a>
          <a href="/western">欧美</a>
          <a href="/actors">演员</a>
          <a href="/rankings/top">TOP 250</a>
          <a href="/users/collection_videos">原生收藏夹</a>
          <a href="/users/lists">我的清单</a>
        </div>
      </div>
      <button type="button" class="jf-pill ${ltxOn ? 'is-ltx' : 'is-ghost'}" id="jfLtxTopBtn" title="点击切换只看 LTX；Shift+点击强制同步官方 LTX 索引">
        <span class="jf-dot" style="${ltxOn ? '' : 'opacity:.45'}"></span>
        <span>只看 LTX</span>
      </button>
    </nav>
    <div class="jf-top-right">
      <form class="jf-search-form" action="/search" method="get">
        ${ICONS.search}
        <input id="jf-search-input" type="search" name="q" value="${escapeHtml(curQuery)}" placeholder="搜索番号 / 演员…" autocomplete="off">
        <span class="jf-kbd">/</span>
      </form>
      <button type="button" class="jf-pill is-outline" id="jfCompPill" hidden title="伴侣 115 本地索引状态">
        <span class="jf-dot" style="background:var(--jf-emby)"></span>
        <span id="jfCompCount">--</span>
      </button>
      <button type="button" class="jf-pill is-ghost" id="jfSetBtn" title="打开设置">${ICONS.settings}</button>
    </div>`;

  document.body.prepend(bar);

  const moreBtn = bar.querySelector<HTMLButtonElement>('#jfMoreBtn')!;
  const moreMenu = bar.querySelector<HTMLElement>('#jfMoreMenu')!;
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    moreMenu.classList.toggle('is-open');
  });
  document.addEventListener('click', () => moreMenu.classList.remove('is-open'));

  const ltxBtn = bar.querySelector<HTMLButtonElement>('#jfLtxTopBtn')!;
  ltxBtn.addEventListener('click', async (e) => {
    if (e.shiftKey) {
      showToast('正在强制同步官方 LTX 索引…', true);
      const n = await syncLtxIndex(20);
      showToast(`LTX 索引已更新：${n} 部`, n > 0);
      onLtxToggle(isLtxFilterOn());
      return;
    }
    const next = !isLtxFilterOn();
    setLtxFilterOn(next);
    ltxBtn.className = `jf-pill ${next ? 'is-ltx' : 'is-ghost'}`;
    const dot = ltxBtn.querySelector<HTMLElement>('.jf-dot');
    if (dot) dot.style.opacity = next ? '1' : '0.45';
    onLtxToggle(next);
  });

  bar.querySelector('#jfSetBtn')?.addEventListener('click', () => openSettingsModal('companion'));

  if (CompanionClient.isConfigured()) {
    const compPill = bar.querySelector<HTMLButtonElement>('#jfCompPill')!;
    const compCount = bar.querySelector<HTMLElement>('#jfCompCount')!;
    compPill.onclick = () => openSettingsModal('companion');
    CompanionClient.status()
      .then((st) => {
        if (!st.ok) return;
        const idx = (st.pan115Index || {}) as { uniqueCodes?: number };
        if (typeof idx.uniqueCodes === 'number') {
          compCount.textContent = String(idx.uniqueCodes);
          compPill.hidden = false;
        }
      })
      .catch(() => {});
  }
}
