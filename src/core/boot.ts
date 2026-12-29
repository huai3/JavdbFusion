import { applyThemeClass } from '../shared/storage';

const BOOT_STYLE_ID = 'jf-boot-hide';

export function isLtxLibHost(): boolean {
  return /^ltxlib\.dpdns\.org$/i.test(location.hostname);
}

export function isAllowedJavdbHost(): boolean {
  return /(?:^|\.)(?:javdb[a-z0-9]*|jdforrepam)\.com$/i.test(location.hostname);
}

export function isAuthRoute(): boolean {
  return /^\/(login|user_sessions|users\/(?:sign_in|sign_up|new|password))/i.test(location.pathname);
}

export function isDetailRoute(): boolean {
  return /^\/v\//.test(location.pathname);
}

export function isCloudflareChallengePage(): boolean {
  try {
    if (
      document.querySelector(
        '#challenge-running, #challenge-stage, #challenge-form, .cf-turnstile, #turnstile-wrapper, iframe[src*="challenges.cloudflare.com"]',
      )
    ) {
      return true;
    }
    const title = String(document.title || '');
    if (/Just a moment|Attention Required|请稍候|安全检查/i.test(title) && !document.querySelector('nav.navbar, .movie-list, .video-detail')) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function beginSkinBoot(): void {
  try {
    const root = document.documentElement;
    if (!root) return;
    applyThemeClass(root);
    root.classList.add('jf-boot-pending');
    if (!document.getElementById(BOOT_STYLE_ID)) {
      const style = document.createElement('style');
      style.id = BOOT_STYLE_ID;
      style.textContent = 'html.jf-boot-pending body{visibility:hidden!important}';
      (document.head || root).appendChild(style);
    }
    setTimeout(clearSkinBoot, 3500);
  } catch {
    // ignore
  }
}

export function clearSkinBoot(): void {
  try {
    document.documentElement?.classList.remove('jf-boot-pending');
    document.getElementById(BOOT_STYLE_ID)?.remove();
  } catch {
    // ignore
  }
}
