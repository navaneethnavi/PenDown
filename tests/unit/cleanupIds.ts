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
