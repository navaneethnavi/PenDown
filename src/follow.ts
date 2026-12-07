import { onValue, ref, serverTimestamp, set, type Database } from 'firebase/database';

/**
 * Follow mode: students' screens scroll with the teacher's.
 * The position is "which paragraph is at the top, and how far into it", not
 * pixels, so it works across screen sizes and fonts.
 */

export interface ScrollPos {
  /** Index of the block (paragraph, list, code block…) at the top of the screen. */
  i: number;
  /** How far into that block the top of the screen is (0..1). */
  f: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function positionFor(blockTops: number[], blockHeights: number[], scrollTop: number): ScrollPos {
  let i = -1;
  for (let k = 0; k < blockTops.length; k++) {
    if (blockTops[k] <= scrollTop) i = k;
    else break;
  }
  if (i < 0) return { i: 0, f: 0 };
  const h = blockHeights[i];
  return { i, f: h > 0 ? clamp((scrollTop - blockTops[i]) / h, 0, 1) : 0 };
}

export function scrollTargetFor(pos: ScrollPos, blockTops: number[], blockHeights: number[], maxScroll: number): number {
  if (!blockTops.length || (pos.i === 0 && pos.f === 0)) return 0;
  if (pos.i >= blockTops.length) return maxScroll;
  return clamp(blockTops[pos.i] + pos.f * blockHeights[pos.i], 0, maxScroll);
}

function layout(editorEl: HTMLElement): { tops: number[]; heights: number[] } {
  const tops: number[] = [];
  const heights: number[] = [];
  for (const child of Array.from(editorEl.children)) {
    const r = child.getBoundingClientRect();
    tops.push(r.top + window.scrollY);
    heights.push(r.height);
  }
  return { tops, heights };
}

const maxScroll = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
const LEAD_EVERY_MS = 250;

/**
 * Teacher: publish where they are, at most 4 times a second. Sends at once only if
 * `sendNow` (follow was just turned on in this tab). Returns a stop function.
 */
export function startLeading(db: Database, pageId: string, editorEl: HTMLElement, sendNow = false): () => void {
  const target = ref(db, `_v2/${pageId}/live/scroll`);
  let last = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  const send = () => {
    timer = null;
    const { tops, heights } = layout(editorEl);
    const p = positionFor(tops, heights, window.scrollY);
    const pos = { i: p.i, f: Math.round(p.f * 1000) / 1000 };
    const key = `${pos.i}:${pos.f}`;
    if (key === last) return;
    last = key;
    void set(target, { ...pos, t: serverTimestamp() }).catch(() => {});
  };
  const onScroll = () => {
    if (!timer) timer = setTimeout(send, LEAD_EVERY_MS);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  // Opening another tab of the page (e.g. the projector) must not move the whole class.
  if (sendNow) send();
  return () => {
    window.removeEventListener('scroll', onScroll);
    if (timer) clearTimeout(timer);
  };
}

const MANUAL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);

/**
 * Student (or anyone who is not the owner): scroll to the teacher's position
 * while follow mode is on. Scrolling by hand pauses it; ui.showResume(true)
 * shows a "Follow teacher" button that calls the returned resume().
 */
export function startFollowing(
  db: Database,
  pageId: string,
  editorEl: HTMLElement,
  ui: { showResume(v: boolean): void },
): { stop(): void; resume(): void } {
  let on = false;
  let paused = false;
  let pos: ScrollPos | null = null;

  const go = (smooth: boolean) => {
    if (!on || paused || !pos) return;
    const { tops, heights } = layout(editorEl);
    window.scrollTo({ top: scrollTargetFor(pos, tops, heights, maxScroll()), behavior: smooth ? 'smooth' : 'auto' });
  };
  const pause = () => {
    if (!on || paused) return;
    paused = true;
    ui.showResume(true);
  };
  const onKey = (ev: KeyboardEvent) => {
    if (MANUAL_KEYS.has(ev.key)) pause();
  };

  const offFollow = onValue(ref(db, `_v2/${pageId}/live/follow`), (s) => {
    on = s.val() === true;
    if (!on) {
      paused = false;
      ui.showResume(false);
    } else go(true);
  });
  const offScroll = onValue(ref(db, `_v2/${pageId}/live/scroll`), (s) => {
    const v = s.val();
    if (v && typeof v.i === 'number' && typeof v.f === 'number') {
      pos = { i: v.i, f: v.f };
      go(true);
    }
  });
  window.addEventListener('wheel', pause, { passive: true });
  window.addEventListener('touchmove', pause, { passive: true });
  window.addEventListener('keydown', onKey);

  return {
    resume() {
      paused = false;
      ui.showResume(false);
      go(false);
    },
    stop() {
      offFollow();
      offScroll();
      window.removeEventListener('wheel', pause);
      window.removeEventListener('touchmove', pause);
      window.removeEventListener('keydown', onKey);
      ui.showResume(false);
    },
  };
}
