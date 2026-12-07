import type { PageMeta } from '../page/access';
import type { PageStore, Snapshot, UpdateRec } from './store';

/**
 * Read-only PageStore for very large classes (spec §5.6, optional, off by
 * default): instead of a live connection, ask the database's REST API every
 * few seconds. Such viewers don't count toward Spark's 100-connection limit.
 */

const readOnly = () => Promise.reject(new Error('read-only: this page is being viewed in large-class mode'));

/** Build a REST URL. `dbUrl` may carry a query (the emulator's ?ns=…). */
function restUrl(dbUrl: string, path: string, params: Record<string, string> = {}): string {
  const base = new URL(dbUrl);
  const url = new URL(`${base.origin}${base.pathname.replace(/\/$/, '')}/${path}.json`);
  base.searchParams.forEach((v, k) => url.searchParams.set(k, v));
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

const REQUEST_TIMEOUT_MS = 3000;

async function getJson(fetchFn: typeof fetch, url: string): Promise<unknown> {
  // A stalled network must not hold up page load (or a poll) for ever.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), REQUEST_TIMEOUT_MS);
  });
  const res = await Promise.race([fetchFn(url), timeout]).finally(() => clearTimeout(timer));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function pollStore(dbUrl: string, pageId: string, fetchFn: typeof fetch = fetch, everyMs = 3000): PageStore {
  const page = `_v2/${encodeURIComponent(pageId)}`;
  const connCbs = new Set<(c: boolean) => void>();
  let lastConnected: boolean | null = null;
  const report = (c: boolean) => {
    if (c === lastConnected) return;
    lastConnected = c;
    for (const cb of connCbs) cb(c);
  };

  return {
    async getSnapshot(): Promise<Snapshot | null> {
      const v = (await getJson(fetchFn, restUrl(dbUrl, `${page}/snapshot`))) as { s?: string; upTo?: string } | null;
      return v && typeof v.s === 'string' ? { s: v.s, upTo: v.upTo ?? '' } : null;
    },

    onUpdates(startAtKey, cb, onInitialLoaded) {
      let last = startAtKey;
      const seen = new Set<string>();
      let loaded = false;
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const poll = async () => {
        try {
          const params: Record<string, string> = { orderBy: '"$key"' };
          if (last) params.startAt = JSON.stringify(last);
          const v = (await getJson(fetchFn, restUrl(dbUrl, `${page}/updates`, params))) as Record<string, { u?: unknown }> | null;
          const fresh: UpdateRec[] = Object.keys(v ?? {})
            .sort()
            .filter((k) => !seen.has(k) && typeof v![k]?.u === 'string')
            .map((k) => ({ key: k, u: v![k].u as string }));
          for (const r of fresh) seen.add(r.key);
          if (fresh.length) {
            last = fresh[fresh.length - 1].key;
            cb(fresh);
          }
          report(true);
          if (!loaded) {
            loaded = true;
            onInitialLoaded();
          }
        } catch {
          report(false);
        }
        if (!stopped) timer = setTimeout(poll, everyMs);
      };
      void poll();
      return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
      };
    },

    pushUpdate: readOnly,
    writeSnapshot: readOnly,
    touchLastEdit: readOnly,

    onConnected(cb) {
      connCbs.add(cb);
      return () => connCbs.delete(cb);
    },

    async hasUpdates() {
      const v = await getJson(fetchFn, restUrl(dbUrl, `${page}/updates`, { orderBy: '"$key"', limitToFirst: '1' }));
      return v !== null && Object.keys(v as object).length > 0;
    },
    // Only used for locked pages, which are always v2 already: no migration here.
    getLegacy: async () => null,
    tryLock: async () => false,
    getLock: async () => null,
    clearLock: readOnly,
    finishMigration: readOnly,
  };
}

/**
 * Decides at page load whether this viewer should poll instead of connecting:
 * switched on in /_config/public/pollFallback, page locked, not someone who
 * signed in before (could be the teacher), and at least `threshold` people present.
 * Any failure → no polling (the normal live connection is always the safe default).
 */
export async function decidePoll(
  dbUrl: string,
  pageId: string,
  signedInBefore: boolean,
  fetchFn: typeof fetch = fetch,
): Promise<{ poll: boolean; meta: PageMeta }> {
  const no = (meta: PageMeta = { owner: null, locked: false }) => ({ poll: false, meta });
  if (signedInBefore) return no();
  try {
    const page = `_v2/${encodeURIComponent(pageId)}`;
    const cfg = (await getJson(fetchFn, restUrl(dbUrl, '_config/public/pollFallback'))) as { enabled?: unknown; threshold?: unknown } | null;
    if (!cfg || cfg.enabled !== true) return no();
    const m = (await getJson(fetchFn, restUrl(dbUrl, `${page}/meta`))) as { owner?: unknown; locked?: unknown } | null;
    const meta: PageMeta = { owner: typeof m?.owner === 'string' ? m.owner : null, locked: m?.locked === true };
    if (!meta.locked) return no(meta);
    const threshold = typeof cfg.threshold === 'number' && cfg.threshold > 0 ? cfg.threshold : 80;
    const present = (await getJson(fetchFn, restUrl(dbUrl, `${page}/presence`, { shallow: 'true' }))) as object | null;
    return { poll: Object.keys(present ?? {}).length >= threshold, meta };
  } catch {
    return no();
  }
}
