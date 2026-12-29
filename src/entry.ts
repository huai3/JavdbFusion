/**
 * JavdbFusion v8.0 Entry Router
 * Hard-isolates ltxlib.dpdns.org (zero JAVDB CSS/module execution) from JAVDB mirrors.
 */

import tokensCss from './styles/tokens.css';
import javdbCss from './styles/javdb.css';
import overlaysCss from './styles/overlays.css';
import {
  beginSkinBoot,
  clearSkinBoot,
  isAllowedJavdbHost,
  isAuthRoute,
  isCloudflareChallengePage,
  isDetailRoute,
  isLtxLibHost,
} from './core/boot';
import { bindSearchShortcut, ensureImageNoReferrer, tryClickAgeGate } from './core/guards';
import { maybeBypassPlansRedirect } from './core/vip-bypass';
import { initDetailView } from './javdb/detail-view';
import { buildHeader } from './javdb/header';
import { applyLtxOnlyClass, initListView } from './javdb/list-view';
import { openSettingsModal } from './javdb/settings-modal';
import { applyBlockJavdbTranslate } from './javdb/title-translate';
import { initLtxLibAdapter } from './ltxlib/adapter';
import { injectStyle } from './shared/dom';
import { applyThemeClass, gmSet, migrateLegacyStorage, STORE_KEYS } from './shared/storage';

(function main() {
  if (window.__jfBooted) return;
  window.__jfBooted = true;
  window.__jfVersion = __JF_VERSION__;

  const onLtxLib = isLtxLibHost();
  if (!onLtxLib && !isAllowedJavdbHost()) return;

  migrateLegacyStorage();

  // Keep auth pages 100% untouched (native Rails POST + CSRF + Referer intact).
  if (!onLtxLib && isAuthRoute()) {
    document.querySelector('meta[name="referrer"][content="no-referrer"]')?.remove();
    return;
  }

  // Branch 1: ltxlib.dpdns.org — zero JAVDB skin/theme execution.
  if (onLtxLib) {
    const startLtx = () => initLtxLibAdapter();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startLtx, { once: true });
    } else {
      startLtx();
    }
    return;
  }

  // Branch 2: JAVDB & mirrors — minimal Cinema × Linear Hybrid theme.
  if (document.documentElement) beginSkinBoot();
  else document.addEventListener('readystatechange', beginSkinBoot, { once: true });

  ensureImageNoReferrer();

  const startJavdb = () => {
    if (window.__jfJavdbInited) return;
    window.__jfJavdbInited = true;

    try {
      gmSet(STORE_KEYS.lastJavdbOrigin, location.origin);
    } catch {
      // ignore
    }

    if (isCloudflareChallengePage()) {
      clearSkinBoot();
      return;
    }
    if (maybeBypassPlansRedirect()) return;

    tryClickAgeGate();
    applyThemeClass();

    // Inject Cinema × Linear Hybrid styles (no backdrop-filter, no 3D tilt).
    injectStyle('jf-tokens-css', tokensCss);
    injectStyle('jf-javdb-css', javdbCss);
    injectStyle('jf-overlays-css', overlaysCss);
    document.body?.classList.add('jf-active');

    bindSearchShortcut();
    buildHeader((ltxOn) => applyLtxOnlyClass(ltxOn));

    if (isDetailRoute()) {
      applyBlockJavdbTranslate();
      initDetailView();
    } else {
      initListView();
    }

    // Keep newly inserted <img> tags protected with referrerpolicy="no-referrer".
    if (document.body) {
      new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of Array.from(m.addedNodes)) {
            if (n instanceof Element) ensureImageNoReferrer(n);
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    }

    try {
      GM_registerMenuCommand('⚙️ JavdbFusion 设置', () => openSettingsModal('companion'));
      GM_registerMenuCommand('🎨 外观与主题切换', () => openSettingsModal('appearance'));
    } catch {
      // ignore
    }

    clearSkinBoot();
  };

  if (document.readyState === 'loading') {
    if (isDetailRoute()) applyBlockJavdbTranslate();
    document.addEventListener('DOMContentLoaded', startJavdb, { once: true });
  } else {
    startJavdb();
  }
})();
