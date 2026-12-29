/**
 * Lightweight browser guards:
 * - Element-level img[referrerpolicy="no-referrer"] (never mutates document <meta name="referrer">).
 * - Modal-scoped over-18 confirmation auto-click.
 * - "/" quick search focus shortcut.
 */

export function ensureImageNoReferrer(scope?: Document | Element): void {
  try {
    const root = scope || document;
    if (!scope) {
      const meta = document.querySelector('meta[name="referrer"][content="no-referrer"]');
      meta?.remove();
    } else if (root instanceof Element && root.matches('meta[name="referrer"][content="no-referrer"]')) {
      root.remove();
    }
    const imgs =
      root instanceof Document
        ? Array.from(root.images || root.querySelectorAll('img'))
        : root instanceof HTMLImageElement
          ? [root]
          : Array.from(root.querySelectorAll('img'));

    for (const img of imgs) {
      if (img.classList.contains('rucaptcha-image') || img.closest('.rucaptcha-image, #rucaptcha')) continue;
      if (img.getAttribute('referrerpolicy') !== 'no-referrer') {
        img.setAttribute('referrerpolicy', 'no-referrer');
        img.referrerPolicy = 'no-referrer';
      }
    }
  } catch {
    // ignore
  }
}

export function tryClickAgeGate(): boolean {
  try {
    const modal = document.querySelector('.modal.is-active, .over18-modal, #over18-modal');
    if (modal) {
      const btn = modal.querySelector<HTMLElement>(
        'a[href*="over18"], button.is-success, a.button.is-success, [data-action*="over18"]',
      );
      if (btn) {
        btn.click();
        return true;
      }
    }
    const direct = document.querySelector<HTMLElement>('a[href*="/over18"][class*="button"], a[href*="over18=1"]');
    if (direct && !direct.closest('.movie-list, .video-detail')) {
      direct.click();
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function bindSearchShortcut(): void {
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) {
      return;
    }
    const searchInput = document.querySelector<HTMLInputElement>(
      '#jf-search-input, input[name="q"], input.input[type="search"], form[action*="/search"] input[type="text"]',
    );
    if (searchInput) {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });
}
