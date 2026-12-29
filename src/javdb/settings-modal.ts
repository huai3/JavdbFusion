/**
 * Unified single-entry 5-tab Settings Modal:
 * 外观 / 伴侣与 115 / 媒体库 / 预告片 / 浏览增强
 */

import { getMobileToken, isVipBypassEnabled, setMobileToken } from '../core/vip-bypass';
import { CompanionClient } from '../services/companion';
import { syncLtxIndex } from '../services/ltx-index';
import { getServers, saveServers, syncMediaIndex, testServer, type MediaServer } from '../services/medialib';
import { Pan115 } from '../services/pan115';
import { TRAILER_KEYS } from '../services/trailer';
import { escapeHtml, formatBytes, showToast } from '../shared/dom';
import { ICONS } from '../shared/icons';
import {
  applyThemeClass,
  getBoolPref,
  getThemeMode,
  gmGet,
  gmSet,
  setBoolPref,
  setThemeMode,
  STORE_KEYS,
  type ThemeMode,
} from '../shared/storage';

export type SettingsTab = 'appearance' | 'companion' | 'media' | 'trailer' | 'enhance';

export function openSettingsModal(initialTab: SettingsTab = 'companion'): void {
  document.querySelectorAll('.jf-settings-mask').forEach((n) => n.remove());

  let activeTab: SettingsTab = initialTab;
  const mask = document.createElement('div');
  mask.className = 'jf-mask jf-settings-mask';
  mask.innerHTML = `
    <div class="jf-dialog" role="dialog" aria-modal="true" aria-label="JavdbFusion 设置">
      <div class="jf-dialog-head">
        <div class="jf-dialog-title">
          ${ICONS.settings}
          <span>JavdbFusion 设置</span>
          <span class="jf-brand-ver">v${escapeHtml(__JF_VERSION__)}</span>
        </div>
        <button type="button" class="jf-pill is-ghost" id="jfSetClose">${ICONS.close}</button>
      </div>
      <div class="jf-dialog-tabs">
        <button type="button" class="jf-dtab" data-stab="appearance">外观</button>
        <button type="button" class="jf-dtab" data-stab="companion">伴侣与 115</button>
        <button type="button" class="jf-dtab" data-stab="media">媒体库</button>
        <button type="button" class="jf-dtab" data-stab="trailer">预告片</button>
        <button type="button" class="jf-dtab" data-stab="enhance">浏览增强</button>
      </div>
      <div class="jf-dialog-body" id="jfSetBody"></div>
    </div>`;
  document.body.appendChild(mask);

  const close = () => mask.remove();
  mask.querySelector('#jfSetClose')?.addEventListener('click', close);
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });

  const bodyEl = mask.querySelector<HTMLElement>('#jfSetBody')!;

  const renderTabs = () => {
    mask.querySelectorAll<HTMLButtonElement>('[data-stab]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.stab === activeTab);
    });
  };

  const renderBody = () => {
    renderTabs();
    if (activeTab === 'appearance') {
      const mode = getThemeMode();
      bodyEl.innerHTML = `
        <div class="jf-kv">视觉系统：<strong>Cinema × Linear Hybrid</strong>（深炭黑 #0B0C0F / 暖纸白 #F7F6F2 · 零毛玻璃 · 零 3D 倾斜）。</div>
        <div class="jf-field">
          <label>颜色模式</label>
          <div class="jf-row">
            ${(['auto', 'dark', 'light'] as ThemeMode[])
              .map(
                (m) =>
                  `<button type="button" class="jf-pill ${mode === m ? 'is-primary' : 'is-outline'}" data-theme-pick="${m}">${
                    m === 'auto' ? '跟随系统' : m === 'dark' ? '深色' : '浅色'
                  }</button>`,
              )
              .join('')}
          </div>
        </div>`;
      bodyEl.querySelectorAll<HTMLButtonElement>('[data-theme-pick]').forEach((btn) => {
        btn.onclick = () => {
          setThemeMode(btn.dataset.themePick as ThemeMode);
          applyThemeClass();
          renderBody();
        };
      });
      return;
    }

    if (activeTab === 'companion') {
      const c = CompanionClient.conf();
      const p = Pan115.conf();
      bodyEl.innerHTML = `
        <div class="jf-row-between">
          <label class="jf-switch"><input type="checkbox" id="jfCpOn" ${c.enabled ? 'checked' : ''}>启用 Go 伴侣代理 v2.0</label>
          <span class="jf-pill is-outline" id="jfCpStatus">未检测</span>
        </div>
        <div class="jf-grid-2">
          <div class="jf-field">
            <label>伴侣地址（Mac 本机或 xc-wrt）</label>
            <input class="jf-inp" id="jfCpUrl" value="${escapeHtml(c.url)}" placeholder="http://10.0.0.1:18755">
          </div>
          <div class="jf-field">
            <label>安全 Token（仅存 GM 沙箱）</label>
            <div class="jf-row">
              <input class="jf-inp" style="flex:1" type="password" id="jfCpTok" value="${escapeHtml(c.token)}" placeholder="64 位十六进制 Token">
              <button type="button" class="jf-pill is-outline" id="jfCpTokEye">显示</button>
            </div>
          </div>
        </div>
        <div class="jf-row">
          <button type="button" class="jf-pill is-primary" id="jfCpSave">保存并检测</button>
          <button type="button" class="jf-pill is-115" id="jfCpSyncInc">⚡ 115 增量快扫</button>
          <button type="button" class="jf-pill is-outline" id="jfCpSyncFull">📚 全量对账</button>
          <a class="jf-pill is-ghost" href="${escapeHtml(c.url)}/ui" target="_blank" rel="noopener">打开控制台 ↗</a>
        </div>
        <div class="jf-kv" id="jfCpInfo">同步策略：优先使用 115 全局 <code>type=4</code> 视频流（默认每 10 分钟自动增量同步）。</div>
        <div class="jf-field">
          <label>更新伴侣 115 Cookie（支持直接粘贴 Chrome Copy as cURL）</label>
          <textarea class="jf-ta" id="jfCpCookie" placeholder="curl 'https://115.com/...' -H 'cookie: UID=...; CID=...; SEID=...'"></textarea>
          <div class="jf-row">
            <button type="button" class="jf-pill is-outline" id="jfCpPushCookie">同步 Cookie 到伴侣</button>
            <button type="button" class="jf-pill is-outline" id="jfCpCheckCookie">体检 Cookie</button>
          </div>
        </div>
        <div class="jf-grid-2">
          <div class="jf-field">
            <label>115 默认保存目录 CID</label>
            <input class="jf-inp" id="jfP115Cid" value="${escapeHtml(p.cid)}" placeholder="留空表示根目录">
          </div>
          <div class="jf-field">
            <label>列表卡「115 播放」点击行为</label>
            <select class="jf-sel" id="jfP115CardMode">
              <option value="inline" ${p.cardPlayMode === 'inline' ? 'selected' : ''}>页内影院播放器（推荐）</option>
              <option value="iina" ${p.cardPlayMode === 'iina' ? 'selected' : ''}>直调 IINA</option>
              <option value="default" ${p.cardPlayMode === 'default' ? 'selected' : ''}>默认外部播放器</option>
              <option value="115vod" ${p.cardPlayMode === '115vod' ? 'selected' : ''}>115 官方云播</option>
            </select>
          </div>
          <div class="jf-field">
            <label>自动归档目录模板</label>
            <input class="jf-inp" id="jfP115Dir" value="${escapeHtml(p.dirTpl)}">
          </div>
          <div class="jf-field">
            <label>自动归档文件名模板</label>
            <input class="jf-inp" id="jfP115File" value="${escapeHtml(p.fileTpl)}">
          </div>
        </div>
        <div class="jf-row">
          <label class="jf-switch"><input type="checkbox" id="jfCpVidProxy" ${c.videoProxy ? 'checked' : ''}>预告片秒拖缓存</label>
          <label class="jf-switch"><input type="checkbox" id="jfCpQueue" ${c.queue115 ? 'checked' : ''}>115 守护队列</label>
          <label class="jf-switch"><input type="checkbox" id="jfP115ListBtn" ${p.listPlayBtn ? 'checked' : ''}>列表显示 115 播放</label>
          <label class="jf-switch"><input type="checkbox" id="jfP115Arch" ${p.autoSilentArchive ? 'checked' : ''}>离线完成自动归档</label>
        </div>`;

      const statusBadge = bodyEl.querySelector<HTMLElement>('#jfCpStatus')!;
      const infoEl = bodyEl.querySelector<HTMLElement>('#jfCpInfo')!;
      const refreshStatus = async () => {
        statusBadge.textContent = '检测中…';
        const st = await CompanionClient.status();
        if (!st.ok) {
          statusBadge.textContent = `离线 (${st.error || 'err'})`;
          return;
        }
        const ver = String(st.version || '?');
        const idx = (st.pan115Index || {}) as { uniqueCodes?: number; totalVideos?: number; syncMode?: string; skippedDirs?: number; autoSyncIntervalMin?: number };
        const media = (st.media || {}) as { diskBytes?: number };
        statusBadge.textContent = `在线 v${ver}`;
        infoEl.textContent = `索引：${idx.uniqueCodes || 0} 番号 / ${idx.totalVideos || 0} 部 (${idx.syncMode || '-'}) · 自动增量 ${idx.autoSyncIntervalMin ?? 0}m · 缓存 ${formatBytes(media.diskBytes || 0)}${idx.skippedDirs ? ` · 跳过 ${idx.skippedDirs} 目录` : ''}`;
      };

      bodyEl.querySelector('#jfCpTokEye')?.addEventListener('click', () => {
        const inp = bodyEl.querySelector<HTMLInputElement>('#jfCpTok')!;
        inp.type = inp.type === 'password' ? 'text' : 'password';
      });
      bodyEl.querySelector('#jfCpSave')?.addEventListener('click', () => {
        CompanionClient.setConf(CompanionClient.KEYS.enabled, bodyEl.querySelector<HTMLInputElement>('#jfCpOn')!.checked);
        CompanionClient.setConf(CompanionClient.KEYS.url, bodyEl.querySelector<HTMLInputElement>('#jfCpUrl')!.value);
        CompanionClient.setConf(CompanionClient.KEYS.token, bodyEl.querySelector<HTMLInputElement>('#jfCpTok')!.value);
        CompanionClient.setConf(CompanionClient.KEYS.videoProxy, bodyEl.querySelector<HTMLInputElement>('#jfCpVidProxy')!.checked);
        CompanionClient.setConf(CompanionClient.KEYS.queue115, bodyEl.querySelector<HTMLInputElement>('#jfCpQueue')!.checked);
        Pan115.setConf(Pan115.KEYS.cid, bodyEl.querySelector<HTMLInputElement>('#jfP115Cid')!.value.trim());
        Pan115.setConf(Pan115.KEYS.dirTpl, bodyEl.querySelector<HTMLInputElement>('#jfP115Dir')!.value);
        Pan115.setConf(Pan115.KEYS.fileTpl, bodyEl.querySelector<HTMLInputElement>('#jfP115File')!.value);
        Pan115.setConf(Pan115.KEYS.cardPlayMode, bodyEl.querySelector<HTMLSelectElement>('#jfP115CardMode')!.value);
        Pan115.setConf(Pan115.KEYS.listPlayBtn, bodyEl.querySelector<HTMLInputElement>('#jfP115ListBtn')!.checked);
        Pan115.setConf(Pan115.KEYS.autoSilentArchive, bodyEl.querySelector<HTMLInputElement>('#jfP115Arch')!.checked);
        showToast('伴侣与 115 设置已保存', true);
        refreshStatus();
      });
      bodyEl.querySelector('#jfCpSyncInc')?.addEventListener('click', async () => {
        const r = await CompanionClient.sync115Index('', 'incremental');
        showToast(r.ok ? '已触发 115 增量快扫' : `同步失败：${r.error || 'err'}`, r.ok);
        setTimeout(refreshStatus, 1500);
      });
      bodyEl.querySelector('#jfCpSyncFull')?.addEventListener('click', async () => {
        const r = await CompanionClient.sync115Index('', 'full');
        showToast(r.ok ? '已触发 115 type=4 全量对账' : `同步失败：${r.error || 'err'}`, r.ok);
        setTimeout(refreshStatus, 2000);
      });
      bodyEl.querySelector('#jfCpPushCookie')?.addEventListener('click', async () => {
        const raw = bodyEl.querySelector<HTMLTextAreaElement>('#jfCpCookie')!.value.trim();
        if (!raw) return showToast('请先粘贴 Cookie 或 cURL', false);
        const r = await CompanionClient.sync115Cookie(raw);
        if (r.ok) {
          bodyEl.querySelector<HTMLTextAreaElement>('#jfCpCookie')!.value = '';
          showToast('115 Cookie 已清洗并同步到伴侣', true);
          refreshStatus();
        } else {
          showToast(`同步失败：${r.error || 'err'}`, false);
        }
      });
      bodyEl.querySelector('#jfCpCheckCookie')?.addEventListener('click', async () => {
        const r = await CompanionClient.check115Cookie();
        const chk = r.check as { valid?: boolean; message?: string } | undefined;
        showToast(chk?.message || (r.ok ? '检测完成' : '检测失败'), Boolean(chk?.valid));
      });

      if (CompanionClient.isConfigured()) refreshStatus();
      return;
    }

    if (activeTab === 'media') {
      const servers = getServers();
      bodyEl.innerHTML = `
        <div id="jfSrvList" style="display:flex;flex-direction:column;gap:8px"></div>
        <div class="jf-kv">
          <div class="jf-grid-2">
            <div class="jf-field"><label>名称</label><input class="jf-inp" id="jfSrvName" placeholder="Home Emby"></div>
            <div class="jf-field"><label>类型</label><select class="jf-sel" id="jfSrvType"><option value="emby">Emby</option><option value="jellyfin">Jellyfin</option></select></div>
            <div class="jf-field"><label>服务器地址</label><input class="jf-inp" id="jfSrvUrl" placeholder="http://10.0.0.3:8096"></div>
            <div class="jf-field"><label>API Key</label><input class="jf-inp" type="password" id="jfSrvKey" placeholder="填入 API Key"></div>
          </div>
          <div class="jf-row" style="margin-top:10px">
            <button type="button" class="jf-pill is-primary" id="jfSrvAdd">添加服务器</button>
          </div>
        </div>`;

      const listEl = bodyEl.querySelector<HTMLElement>('#jfSrvList')!;
      if (!servers.length) {
        listEl.innerHTML = '<div class="jf-kv">暂未配置 Emby / Jellyfin 服务器。</div>';
      } else {
        for (const s of servers) {
          const row = document.createElement('div');
          row.className = 'jf-ltx-row';
          row.innerHTML = `
            <div>
              <span class="jf-pill ${s.type === 'jellyfin' ? 'is-jellyfin' : 'is-emby'}"><span class="jf-dot"></span>${escapeHtml(s.type)}</span>
              <strong style="margin-left:6px">${escapeHtml(s.name)}</strong>
              <span class="jf-ltx-row-meta">${escapeHtml(s.baseUrl)}</span>
            </div>
            <div class="jf-row">
              <button type="button" class="jf-pill is-outline" data-act="test">测试</button>
              <button type="button" class="jf-pill is-115" data-act="sync">同步索引</button>
              <button type="button" class="jf-pill is-ghost" data-act="del">删除</button>
            </div>`;
          row.querySelector('[data-act="test"]')?.addEventListener('click', async () => {
            const res = await testServer(s);
            showToast(res.ok ? `连接成功：${res.name} v${res.version}` : `连接失败：${res.error}`, res.ok);
          });
          row.querySelector('[data-act="sync"]')?.addEventListener('click', async () => {
            showToast(`正在同步 ${s.name}…`, true);
            try {
              const cnt = await syncMediaIndex(s);
              showToast(`同步完成：共索引 ${cnt} 个番号`, true);
            } catch (err) {
              showToast(err instanceof Error ? err.message : '同步失败', false);
            }
          });
          row.querySelector('[data-act="del"]')?.addEventListener('click', () => {
            saveServers(getServers().filter((x) => x.id !== s.id));
            renderBody();
          });
          listEl.appendChild(row);
        }
      }

      bodyEl.querySelector('#jfSrvAdd')?.addEventListener('click', () => {
        const name = bodyEl.querySelector<HTMLInputElement>('#jfSrvName')!.value.trim();
        const type = bodyEl.querySelector<HTMLSelectElement>('#jfSrvType')!.value as 'emby' | 'jellyfin';
        const baseUrl = bodyEl.querySelector<HTMLInputElement>('#jfSrvUrl')!.value.trim().replace(/\/+$/, '');
        const apiKey = bodyEl.querySelector<HTMLInputElement>('#jfSrvKey')!.value.trim();
        if (!baseUrl || !apiKey) return showToast('地址与 API Key 不能为空', false);
        const srv: MediaServer = { id: `srv_${Date.now()}`, name: name || type.toUpperCase(), type, baseUrl, apiKey, enabled: true };
        saveServers([...getServers(), srv]);
        showToast('已添加媒体服务器', true);
        renderBody();
      });
      return;
    }

    if (activeTab === 'trailer') {
      const c = CompanionClient.conf();
      bodyEl.innerHTML = `
        <div class="jf-row" style="flex-direction:column;align-items:flex-start;gap:10px">
          <label class="jf-switch"><input type="checkbox" id="jfTrDef" ${c.defaultIina ? 'checked' : ''}>默认跳过网页播，直接唤起 IINA/mpv</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrTop" ${c.playerOnTop ? 'checked' : ''}>IINA 置顶浮窗模式</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrSm" ${gmGet<boolean>(TRAILER_KEYS.preferSmooth, false) ? 'checked' : ''}>流畅优先（优先 ≤720p MP4）</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrD" ${gmGet<boolean>(TRAILER_KEYS.useDmm, true) !== false ? 'checked' : ''}>启用 DMM/FANZA 高清源</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrS" ${gmGet<boolean>(TRAILER_KEYS.useStudio, true) !== false ? 'checked' : ''}>启用厂商直链（1Pondo / Carib / HEYZO）</label>
          <label class="jf-switch"><input type="checkbox" id="jfTrJ" ${gmGet<boolean>(TRAILER_KEYS.useJavspyl, true) !== false ? 'checked' : ''}>启用 javspyl 兜底</label>
        </div>`;
      bodyEl.querySelector('#jfTrDef')?.addEventListener('change', (e) => CompanionClient.setConf(CompanionClient.KEYS.defaultIina, (e.target as HTMLInputElement).checked));
      bodyEl.querySelector('#jfTrTop')?.addEventListener('change', (e) => CompanionClient.setConf(CompanionClient.KEYS.playerOnTop, (e.target as HTMLInputElement).checked));
      bodyEl.querySelector('#jfTrSm')?.addEventListener('change', (e) => gmSet(TRAILER_KEYS.preferSmooth, (e.target as HTMLInputElement).checked));
      bodyEl.querySelector('#jfTrD')?.addEventListener('change', (e) => gmSet(TRAILER_KEYS.useDmm, (e.target as HTMLInputElement).checked));
      bodyEl.querySelector('#jfTrS')?.addEventListener('change', (e) => gmSet(TRAILER_KEYS.useStudio, (e.target as HTMLInputElement).checked));
      bodyEl.querySelector('#jfTrJ')?.addEventListener('change', (e) => gmSet(TRAILER_KEYS.useJavspyl, (e.target as HTMLInputElement).checked));
      return;
    }

    // enhance tab
    bodyEl.innerHTML = `
      <div class="jf-row" style="flex-direction:column;align-items:flex-start;gap:10px">
        <label class="jf-switch"><input type="checkbox" id="jfEnhOrig" ${getBoolPref(STORE_KEYS.translateOrig, true) ? 'checked' : ''}>[E3] 屏蔽机翻，还原日文原标题</label>
        <label class="jf-switch"><input type="checkbox" id="jfEnhTrans" ${getBoolPref(STORE_KEYS.translateGoogle, true) ? 'checked' : ''}>[E3] 详情页附 Google 中文译文</label>
        <label class="jf-switch"><input type="checkbox" id="jfEnhInf" ${getBoolPref(STORE_KEYS.infiniteScroll, true) ? 'checked' : ''}>[E2] 列表页无限滚动自动翻页</label>
        <label class="jf-switch"><input type="checkbox" id="jfEnhRate" ${getBoolPref(STORE_KEYS.ratingFilterEnabled, true) ? 'checked' : ''}>[E5] 启用右上角隐藏式评分筛选漏斗</label>
        <label class="jf-switch"><input type="checkbox" id="jfEnhVip" ${isVipBypassEnabled() ? 'checked' : ''}>[F8] 启用非 VIP 限制绕过（/plans 跳转 + 移动端 API）</label>
      </div>
      <div class="jf-field">
        <label>移动端 Token（F8 可选，仅存 GM 沙箱）</label>
        <div class="jf-row">
          <input class="jf-inp" style="flex:1" type="password" id="jfMobTok" value="${escapeHtml(getMobileToken())}" placeholder="非 VIP 抓评/清单可选填入">
          <button type="button" class="jf-pill is-outline" id="jfSaveMobTok">保存</button>
        </div>
      </div>
      <div class="jf-row">
        <button type="button" class="jf-pill is-ltx" id="jfSyncLtx">同步官方 LTX 标签索引</button>
      </div>`;
    bodyEl.querySelector('#jfEnhOrig')?.addEventListener('change', (e) => setBoolPref(STORE_KEYS.translateOrig, (e.target as HTMLInputElement).checked));
    bodyEl.querySelector('#jfEnhTrans')?.addEventListener('change', (e) => setBoolPref(STORE_KEYS.translateGoogle, (e.target as HTMLInputElement).checked));
    bodyEl.querySelector('#jfEnhInf')?.addEventListener('change', (e) => setBoolPref(STORE_KEYS.infiniteScroll, (e.target as HTMLInputElement).checked));
    bodyEl.querySelector('#jfEnhRate')?.addEventListener('change', (e) => setBoolPref(STORE_KEYS.ratingFilterEnabled, (e.target as HTMLInputElement).checked));
    bodyEl.querySelector('#jfEnhVip')?.addEventListener('change', (e) => setBoolPref(STORE_KEYS.vipBypass, (e.target as HTMLInputElement).checked));
    bodyEl.querySelector('#jfSaveMobTok')?.addEventListener('click', () => {
      setMobileToken(bodyEl.querySelector<HTMLInputElement>('#jfMobTok')!.value);
      showToast('已保存移动端 Token', true);
    });
    bodyEl.querySelector('#jfSyncLtx')?.addEventListener('click', async () => {
      showToast('正在同步官方 LTX 标签页…', true);
      const n = await syncLtxIndex(20);
      showToast(`LTX 官方索引同步完成：${n} 部`, n > 0);
    });
  };

  mask.querySelectorAll<HTMLButtonElement>('[data-stab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.stab as SettingsTab;
      renderBody();
    });
  });

  renderBody();
}
