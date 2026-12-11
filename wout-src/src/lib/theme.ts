import { useSyncExternalStore } from 'react';

/**
 * Three themes, saved per device:
 * - glacier: Bento layout in cool blue (default for new users)
 * - violet: Bento layout in violet (the earlier "Bento style")
 * - expressive: teal Expressive, follows the system dark mode
 * Bento themes share `data-style="bento"`; Glacier adds `data-palette="glacier"` on top.
 */
export type Theme = 'glacier' | 'violet' | 'expressive';
export const THEMES: { id: Theme; name: string; blurb: string }[] = [
  { id: 'glacier', name: 'Glacier', blurb: 'Cool blue tiles' },
  { id: 'violet', name: 'Violet', blurb: 'Pastel violet tiles' },
  { id: 'expressive', name: 'Expressive', blurb: 'Teal · follows dark mode' },
];
const KEY = 'wout-theme';
const LEGACY_KEY = 'wout-style';
const BENTO_FONT = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';

const isTheme = (v: unknown): v is Theme => v === 'glacier' || v === 'violet' || v === 'expressive';

/** Existing users keep what they had: Bento → Violet, anything else they used → Expressive. New devices get Glacier. */
export function resolveTheme(store: Pick<Storage, 'getItem' | 'length' | 'key'>): Theme {
  const saved = store.getItem(KEY);
  if (isTheme(saved)) return saved;
  const legacy = store.getItem(LEGACY_KEY);
  if (legacy === 'bento') return 'violet';
  if (legacy === 'expressive') return 'expressive';
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k !== KEY && (k.startsWith('wout') || k.startsWith('set-pending-') || k.endsWith('-auth-token'))) return 'expressive';
  }
  return 'glacier';
}

let current: Theme = (() => {
  try {
    const t = resolveTheme(localStorage);
    localStorage.setItem(KEY, t); // pin the choice so later data doesn't flip a new user to Expressive
    return t;
  } catch { return 'glacier'; }
})();
const listeners = new Set<() => void>();

export function getTheme(): Theme { return current; }
/** Bento layout (Glacier or Violet) vs Expressive. */
export function isBento(t: Theme = current) { return t !== 'expressive'; }

export function applyTheme(theme: Theme = current) {
  const root = document.documentElement;
  if (isBento(theme)) {
    root.dataset.style = 'bento';
    if (!document.getElementById('bento-font')) {
      document.head.appendChild(Object.assign(document.createElement('link'), { id: 'bento-font', rel: 'stylesheet', href: BENTO_FONT }));
    }
  } else delete root.dataset.style;
  if (theme === 'glacier') root.dataset.palette = 'glacier'; else delete root.dataset.palette;
  // Status-bar color follows the page background.
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', bg || '#eef3f7'));
}

export function setTheme(theme: Theme) {
  current = theme;
  try { localStorage.setItem(KEY, theme); } catch { /* private mode: applies for this visit only */ }
  applyTheme(theme);
  listeners.forEach(l => l());
}

export function useTheme(): Theme {
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}
