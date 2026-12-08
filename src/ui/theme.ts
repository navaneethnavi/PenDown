/**
 * Light/dark mode. Follows the device by default; the toggle stores an
 * override in localStorage and mirrors it into <meta name="color-scheme">,
 * which the CSS maps back to `color-scheme`. A tiny inline script in
 * index.html applies the stored value before first paint (no flash).
 */

export type Scheme = 'light' | 'dark';
export const SCHEME_KEY = 'pendown.color-scheme';

// Used only when storage is blocked (private mode, site data off): the choice lasts this visit.
let blocked = false;
let memory: Scheme | null = null;

const meta = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');

export function systemScheme(): Scheme {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function stored(): Scheme | null {
  if (blocked) return memory;
  try {
    const v = localStorage.getItem(SCHEME_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return memory;
  }
}

function store(v: Scheme | null): void {
  memory = v;
  try {
    if (v) localStorage.setItem(SCHEME_KEY, v);
    else localStorage.removeItem(SCHEME_KEY);
    blocked = false;
  } catch {
    blocked = true;
  }
}

export function renderedScheme(): Scheme {
  return stored() ?? systemScheme();
}

/** Title-bar colour of the installed app: the page background (--bg) of each scheme. */
export const THEME_COLORS: Record<Scheme, string> = { light: '#ffffff', dark: '#15171a' };

export function applyScheme(): void {
  const m = meta();
  const s = stored();
  if (m) m.content = s ?? 'light dark';
  // index.html has one theme-color per system scheme; a manual choice applies to both.
  for (const t of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    t.content = THEME_COLORS[s ?? ((t.getAttribute('media') ?? '').includes('dark') ? 'dark' : 'light')];
  }
}

/** Switch to the opposite of what is shown. Choosing the device's own scheme clears the override. */
export function toggleScheme(): Scheme {
  const target: Scheme = renderedScheme() === 'dark' ? 'light' : 'dark';
  store(target === systemScheme() ? null : target);
  applyScheme();
  return target;
}

/** Keep tabs in sync when the choice changes in another tab. */
export function watchScheme(onChange: () => void): void {
  window.addEventListener('storage', (e) => {
    if (e.key === SCHEME_KEY) {
      memory = null;
      applyScheme();
      onChange();
    }
  });
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', onChange);
}
