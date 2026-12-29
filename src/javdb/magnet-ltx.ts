/**
 * [D1 Minimal] Magnet toolbox: strictly Copy clean link + Push to 115 only.
 * [D3] Dual-source LTX radar (magnet table + reviews deduplicated by hash).
 */

import { recordLtxDiscovered } from '../services/ltx-index';
import { Pan115 } from '../services/pan115';
import { extractLinksFromText, fetchAllWebReviews, isLtxText, type ReviewItem } from '../services/reviews';
import { escapeHtml, parseBytesLabel, showToast } from '../shared/dom';
import { ICONS } from '../shared/icons';
import { copyText } from '../shared/storage';

export interface MagnetEntry {
  link: string;
  hashKey: string;
  name: string;
  sizeText: string;
  sizeBytes: number;
  date: string;
  source: 'magnet' | 'review';
  isLtx: boolean;
}

export function extractHashKey(link: string): string {
  const s = String(link || '').trim();
  const btih = s.match(/xt=urn:btih:([A-Za-z0-9]{32,40})/i);
  if (btih) return `btih:${btih[1].toLowerCase()}`;
  const ed2k = s.match(/^ed2k:\/\/\|file\|[^|]*\|\d+\|([0-9a-f]{32})\|/i);
  if (ed2k) return `ed2k:${ed2k[1].toLowerCase()}`;
  return s.toLowerCase();
}

export function cleanMagnetLink(link: string): string {
  const s = String(link || '').trim();
  const btih = s.match(/xt=urn:btih:([A-Za-z0-9]{32,40})/i);
  if (btih) return `magnet:?xt=urn:btih:${btih[1].toLowerCase()}`;
  return s;
}

export function collectNativeMagnets(root: ParentNode = document): MagnetEntry[] {
  const out: MagnetEntry[] = [];
  const seen = new Set<string>();
  const rows = root.querySelectorAll('#magnets-content .item, .magnet-name');
  rows.forEach((row) => {
    const linkEl = row.querySelector<HTMLAnchorElement>('a[href^="magnet:"], a[href^="ed2k://"]');
    const link = linkEl?.getAttribute('href') || '';
    if (!link) return;
    const hashKey = extractHashKey(link);
    if (seen.has(hashKey)) return;
    seen.add(hashKey);
    const name = row.querySelector('.name')?.textContent?.trim() || linkEl?.textContent?.trim() || '';
    const meta = row.querySelector('.meta')?.textContent?.trim() || '';
    const sizeMatch = meta.match(/[\d.]+\s*(?:TB|GB|MB|KB|B)/i);
    const sizeText = sizeMatch ? sizeMatch[0] : '';
    const dateMatch = row.textContent?.match(/\d{4}-\d{2}-\d{2}/);
    const isLtx = isLtxText(`${name} ${row.textContent || ''}`);
    out.push({
      link,
      hashKey,
      name: name || hashKey.slice(0, 16),
      sizeText,
      sizeBytes: parseBytesLabel(sizeText),
      date: dateMatch ? dateMatch[0] : '',
      source: 'magnet',
      isLtx,
    });
  });
  return out;
}

export function mergeLtxEntries(nativeMagnets: MagnetEntry[], reviews: ReviewItem[]): MagnetEntry[] {
  const map = new Map<string, MagnetEntry>();
  const push = (e: MagnetEntry) => {
    if (!e.hashKey) return;
    if (!map.has(e.hashKey)) map.set(e.hashKey, e);
  };
  for (const m of nativeMagnets) {
    if (m.isLtx) push(m);
  }
  for (const r of reviews) {
    const links = extractLinksFromText(r.content);
    const allLinks = [...links.magnets, ...links.ed2ks];
    for (const l of allLinks) {
      if (!r.isLtx && !isLtxText(l)) continue;
      let label = '';
      const ed2kName = l.match(/^ed2k:\/\/\|file\|([^|]+)\|/i);
      if (ed2kName) {
        try {
          label = decodeURIComponent(ed2kName[1]);
        } catch {
          label = ed2kName[1];
        }
      }
      push({
        link: l,
        hashKey: extractHashKey(l),
        name: label || `${r.author || '短评'} 分享`,
        sizeText: '',
        sizeBytes: 0,
        date: r.date,
        source: 'review',
        isLtx: true,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.sizeBytes - a.sizeBytes || b.date.localeCompare(a.date));
}

export function enhanceNativeMagnetRows(code: string, meta: { title?: string; actor?: string; maker?: string }): void {
  const rows = document.querySelectorAll('#magnets-content .item');
  rows.forEach((row) => {
    if (row.querySelector('.jf-mag-tools')) return;
    const linkEl = row.querySelector<HTMLAnchorElement>('a[href^="magnet:"], a[href^="ed2k://"]');
    const rawLink = linkEl?.getAttribute('href') || '';
    if (!rawLink) return;
    if (isLtxText(row.textContent || '')) row.classList.add('jf-is-ltx');

    const tools = document.createElement('span');
    tools.className = 'jf-mag-tools';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'jf-pill is-outline';
    copyBtn.innerHTML = `${ICONS.copy}<span>复制</span>`;
    copyBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      copyText(cleanMagnetLink(rawLink));
      showToast('已复制精简链接', true);
    };

    const pushBtn = document.createElement('button');
    pushBtn.type = 'button';
    pushBtn.className = 'jf-pill is-115';
    pushBtn.innerHTML = '<span class="jf-dot"></span><span>推 115</span>';
    pushBtn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      pushBtn.disabled = true;
      const r = await Pan115.pushLink(rawLink, { code, ...meta });
      pushBtn.disabled = false;
      if (r.ok) pushBtn.innerHTML = '<span class="jf-dot"></span><span>已推送</span>';
    };

    tools.append(copyBtn, pushBtn);
    const target = row.querySelector('.buttons, .magnet-name') || row;
    target.appendChild(tools);
  });
}

export function buildLtxHubCard(
  code: string,
  slug: string,
  meta: { title?: string; actor?: string; maker?: string },
  onOpenReviewsTab: () => void,
): HTMLElement {
  const card = document.createElement('div');
  card.className = 'jf-section-card';
  card.id = 'jf-ltx-hub';
  card.innerHTML = `
    <div class="jf-ltx-hub-head">
      <div class="jf-row">
        <span class="jf-pill is-ltx"><span class="jf-dot"></span>LTX 双源汇总</span>
        <span style="font-size:12px;color:var(--jf-fg-2)" id="jfLtxSummary">扫描磁力表与短评…</span>
      </div>
      <div class="jf-row">
        <button type="button" class="jf-pill is-outline" id="jfLtxToReviews">看短评</button>
        <button type="button" class="jf-pill is-outline" id="jfLtxCopyAll" disabled>复制全部</button>
        <button type="button" class="jf-pill is-115" id="jfLtxPushAll" disabled>全部推 115</button>
      </div>
    </div>
    <div class="jf-ltx-hub-list" id="jfLtxList"></div>
    <div class="jf-ltx-warn" id="jfLtxWarn" hidden></div>`;

  card.querySelector('#jfLtxToReviews')?.addEventListener('click', onOpenReviewsTab);

  let currentEntries: MagnetEntry[] = [];
  const render = (entries: MagnetEntry[], partial: boolean) => {
    currentEntries = entries;
    const summaryEl = card.querySelector<HTMLElement>('#jfLtxSummary')!;
    const listEl = card.querySelector<HTMLElement>('#jfLtxList')!;
    const warnEl = card.querySelector<HTMLElement>('#jfLtxWarn')!;
    const copyAllBtn = card.querySelector<HTMLButtonElement>('#jfLtxCopyAll')!;
    const pushAllBtn = card.querySelector<HTMLButtonElement>('#jfLtxPushAll')!;

    if (entries.length) {
      summaryEl.textContent = `磁力表 + 短评去重 · ${entries.length} 条可用`;
      copyAllBtn.disabled = false;
      pushAllBtn.disabled = false;
      recordLtxDiscovered(slug, code, entries.length);
      listEl.innerHTML = '';
      for (const it of entries) {
        const row = document.createElement('div');
        row.className = 'jf-ltx-row';
        const srcTag = it.source === 'review' ? '短评' : '磁力表';
        const protocol = /^ed2k:/i.test(it.link) ? 'ed2k' : 'magnet';
        row.innerHTML = `
          <div style="min-width:0;flex:1">
            <span class="jf-ltx-row-name">${escapeHtml(it.name)}</span>
            <span class="jf-ltx-row-meta">${escapeHtml(protocol)}${it.sizeText ? ` · ${escapeHtml(it.sizeText)}` : ''} · ${srcTag}${it.date ? ` · ${escapeHtml(it.date)}` : ''}</span>
          </div>
          <div class="jf-row">
            <button type="button" class="jf-pill is-outline" data-act="copy">复制</button>
            <button type="button" class="jf-pill is-115" data-act="push"><span class="jf-dot"></span>推 115</button>
          </div>`;
        row.querySelector('[data-act="copy"]')?.addEventListener('click', () => {
          copyText(cleanMagnetLink(it.link));
          showToast('已复制链接', true);
        });
        row.querySelector<HTMLButtonElement>('[data-act="push"]')?.addEventListener('click', async (ev) => {
          const btn = ev.currentTarget as HTMLButtonElement;
          btn.disabled = true;
          const r = await Pan115.pushLink(it.link, { code, ...meta });
          btn.disabled = false;
          if (r.ok) btn.innerHTML = '<span class="jf-dot"></span>已推送';
        });
        listEl.appendChild(row);
      }
    } else {
      summaryEl.textContent = partial ? '暂未扫到 LTX（部分短评未拉全）' : '暂未发现 LTX 资源';
      copyAllBtn.disabled = true;
      pushAllBtn.disabled = true;
      listEl.innerHTML = '';
    }

    if (partial) {
      warnEl.hidden = false;
      warnEl.textContent = '部分短评页请求失败或被限流，当前结果可能不完整。';
    } else {
      warnEl.hidden = true;
      warnEl.textContent = '';
    }
  };

  card.querySelector('#jfLtxCopyAll')?.addEventListener('click', () => {
    if (!currentEntries.length) return;
    copyText(currentEntries.map((e) => cleanMagnetLink(e.link)).join('\n'));
    showToast(`已复制 ${currentEntries.length} 条 LTX 链接`, true);
  });

  card.querySelector('#jfLtxPushAll')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget as HTMLButtonElement;
    if (!currentEntries.length) return;
    btn.disabled = true;
    let ok = 0;
    for (const it of currentEntries) {
      const r = await Pan115.pushLink(it.link, { code, ...meta });
      if (r.ok) ok++;
    }
    btn.disabled = false;
    showToast(`已批量提交 ${ok}/${currentEntries.length} 条到 115`, ok > 0);
  });

  const nativeMags = collectNativeMagnets();
  render(mergeLtxEntries(nativeMags, []), false);

  if (slug && !document.hidden) {
    fetchAllWebReviews(slug, {
      maxPages: 4,
      onProgress: (res) => {
        if (card.isConnected) render(mergeLtxEntries(collectNativeMagnets(), res.items), res.partial);
      },
    })
      .then((res) => {
        if (card.isConnected) render(mergeLtxEntries(collectNativeMagnets(), res.items), res.partial);
      })
      .catch(() => {});
  }

  return card;
}
