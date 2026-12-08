/**
 * What the cleanup needs from the Realtime Database: key lists, single reads
 * and batched removals. `restDb` talks REST with an OAuth token (the admin
 * service account, or "owner" on the emulator); `memoryDb` is for tests.
 * Error messages never contain a path (paths hold page IDs; logs are public).
 */

export interface CleanupDb {
  /** Child keys of `path` ('' = root); [] when missing. Downloads keys only. */
  listKeys(path: string): Promise<string[]>;
  /** Value at `path`, or null. */
  get(path: string): Promise<unknown>;
  /** Removes every path in one request. */
  remove(paths: string[]): Promise<void>;
}

const segments = (path: string) => path.split('/').filter((s) => s !== '');

export function memoryDb(data: Record<string, unknown>): CleanupDb & { data: Record<string, unknown>; removeCalls: number } {
  const at = (path: string): unknown => {
    let cur: unknown = data;
    for (const s of segments(path)) {
      if (cur === null || typeof cur !== 'object') return null;
      cur = (cur as Record<string, unknown>)[s];
    }
    return cur ?? null;
  };
  const db = {
    data,
    removeCalls: 0,
    async listKeys(path: string) {
      const v = at(path);
      return v !== null && typeof v === 'object' ? Object.keys(v) : [];
    },
    async get(path: string) {
      return at(path);
    },
    async remove(paths: string[]) {
      db.removeCalls++;
      for (const p of paths) {
        const segs = segments(p);
        const parent = at(segs.slice(0, -1).join('/'));
        if (parent !== null && typeof parent === 'object') delete (parent as Record<string, unknown>)[segs[segs.length - 1]];
      }
    },
  };
  return db;
}

export interface RestDbOpts {
  /** e.g. https://pendown-navi.firebaseio.com or http://127.0.0.1:9000 */
  baseUrl: string;
  /** Emulator namespace (?ns=). */
  ns?: string;
  /** OAuth access token (sent as a Bearer header, never in the URL). */
  token: () => Promise<string>;
  fetchFn?: typeof fetch;
}

export function restDb(o: RestDbOpts): CleanupDb {
  const doFetch = o.fetchFn ?? fetch;
  const url = (path: string, params: Record<string, string> = {}) => {
    const p = segments(path).map(encodeURIComponent).join('/');
    const q = new URLSearchParams(params);
    if (o.ns) q.set('ns', o.ns);
    const qs = q.toString();
    return `${o.baseUrl}/${p}.json${qs ? `?${qs}` : ''}`;
  };
  async function call(u: string, init: RequestInit = {}): Promise<unknown> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${await o.token()}`);
    let res: Response;
    try {
      res = await doFetch(u, { ...init, headers });
    } catch {
      throw new Error('database request failed (network)');
    }
    if (!res.ok) throw new Error(`database request failed (${res.status})`);
    return res.json();
  }
  return {
    async listKeys(path) {
      const v = await call(url(path, { shallow: 'true' }));
      return v !== null && typeof v === 'object' ? Object.keys(v) : [];
    },
    async get(path) {
      return (await call(url(path))) ?? null;
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const body: Record<string, null> = {};
      for (const p of paths) body[segments(p).join('/')] = null;
      await call(url(''), { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    },
  };
}
