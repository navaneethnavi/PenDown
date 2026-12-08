/** Test helper: a Firebase-style push ID dated `t` (ms). */
const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
let n = 0;

export function idAt(t: number): string {
  let head = '';
  for (let i = 0; i < 8; i++) {
    head = PUSH_CHARS[t % 64] + head;
    t = Math.floor(t / 64);
  }
  const tail = String(++n).padStart(12, '0');
  return head + tail;
}

export const DAY = 86_400_000;
export const NOW = Date.UTC(2026, 11, 8);

const H = 3_600_000;

/** A small database: stale, owned, recent and custom pages, prunable updates. */
export function fixture() {
  const v1Stale = idAt(NOW - 200 * DAY);
  const v2Stale = idAt(NOW - 100 * DAY);
  const both = idAt(NOW - 300 * DAY);
  const owned = idAt(NOW - 400 * DAY);
  const recent = idAt(NOW - 90 * DAY);
  const u = (d: number) => idAt(NOW - d);
  const oldU1 = u(10 * DAY);
  const oldU2 = u(9 * DAY);
  const freshBefore = u(2 * H);
  const upTo = u(H);
  const after = u(60_000);
  const recentOld = u(50 * DAY);
  const recentUpTo = u(40 * DAY);
  const data: Record<string, unknown> = {
    _config: { teachers: { x: true } },
    [v1Stale]: { history: { A0: { a: 'x', o: [1], t: NOW - 200 * DAY }, A1: { a: 'x', o: [1], t: NOW - 199 * DAY } } },
    [both]: { history: { A0: { a: 'x', o: [1], t: NOW - 300 * DAY } } },
    // v1 page with recent history: kept
    [idAt(NOW - 500 * DAY)]: { history: { A0: { a: 'x', o: [], t: NOW - 500 * DAY }, B10: { a: 'x', o: [], t: NOW - DAY }, Az: { a: 'x', o: [], t: NOW - 400 * DAY } } },
    oldcustom: { history: { A0: { a: 'x', o: [1], t: NOW - 900 * DAY } } },
    _v2: {
      [v2Stale]: { meta: { lastEdit: NOW - 60 * DAY }, updates: { [u(61 * DAY)]: { u: 'x', t: 1 } } },
      [both]: { meta: { created: NOW - 250 * DAY, lastEdit: NOW - 240 * DAY } },
      [owned]: { meta: { owner: 'teacher', lastEdit: NOW - 400 * DAY } },
      [recent]: {
        meta: { lastEdit: NOW - 2 * DAY },
        snapshot: { s: 'x', upTo: recentUpTo, t: 1 },
        updates: { [recentOld]: { u: 'a', t: 1 }, [recentUpTo]: { u: 'b', t: 1 } },
      },
      maths: {
        meta: { lastEdit: NOW - 900 * DAY },
        snapshot: { s: 'x', upTo, t: 1 },
        updates: {
          [oldU1]: { u: 'a', t: 1 },
          [oldU2]: { u: 'a', t: 1 },
          [freshBefore]: { u: 'a', t: 1 },
          [upTo]: { u: 'a', t: 1 },
          [after]: { u: 'a', t: 1 },
        },
      },
    },
  };
  return { data, v1Stale, v2Stale, both, owned, recent, oldU1, oldU2, freshBefore, upTo, after, recentOld, recentUpTo };
}

