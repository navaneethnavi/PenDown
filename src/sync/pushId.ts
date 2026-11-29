/** Firebase push IDs: the first 8 characters encode the creation time (ms). */
const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
const PUSH_ID = /^-[0-9A-Za-z_-]{19}$/;
/** Allow for clock differences between browsers. */
const FUTURE_SLACK_MS = 10 * 60 * 1000;

export function pushIdTime(key: string): number | null {
  if (!PUSH_ID.test(key)) return null;
  let t = 0;
  for (let i = 0; i < 8; i++) t = t * 64 + PUSH_CHARS.indexOf(key[i]);
  return t;
}

/**
 * True for a push ID dated well in the future. Real clients never make one;
 * a crafted one would sort after every real edit, so it must never be used
 * as the point where readers start.
 */
export function isFutureKey(key: string, now = Date.now()): boolean {
  const t = pushIdTime(key);
  return t !== null && t > now + FUTURE_SLACK_MS;
}
