/**
 * Presentation mode: big text, no toolbar or header, full screen where the
 * browser allows it (iPad Safari may refuse: then it is just big and clean).
 * Esc, the Exit button, or leaving full screen ends it. Editors can still type.
 */

let presenting = false;
let wasFullscreen = false;

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') exitPresentation();
}

function onFullscreenChange(): void {
  if (document.fullscreenElement) wasFullscreen = true;
  else if (wasFullscreen) exitPresentation(); // the user left full screen (e.g. Esc in the browser)
}

export function isPresenting(): boolean {
  return presenting;
}

export function enterPresentation(): void {
  if (presenting) return;
  presenting = true;
  wasFullscreen = false;
  document.body.classList.add('presenting');

  const exit = document.createElement('button');
  exit.type = 'button';
  exit.className = 'present-exit no-print';
  exit.textContent = 'Exit';
  exit.setAttribute('aria-label', 'Exit presentation mode');
  exit.addEventListener('click', () => exitPresentation());
  document.body.append(exit);

  document.addEventListener('keydown', onKey);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  const root = document.documentElement;
  if (typeof root.requestFullscreen === 'function') {
    try {
      // Some older browsers return nothing instead of a promise.
      const p = root.requestFullscreen() as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch {
      // refused (iPad Safari, or not allowed): stay in big-text mode without full screen
    }
  }
}

export function exitPresentation(): void {
  if (!presenting) return;
  presenting = false;
  document.body.classList.remove('presenting');
  document.querySelector('button.present-exit')?.remove();
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('fullscreenchange', onFullscreenChange);
  if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
    try {
      (document.exitFullscreen() as Promise<void> | undefined)?.catch?.(() => {});
    } catch {
      // already left
    }
  }
}
