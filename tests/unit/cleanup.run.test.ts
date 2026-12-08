import { describe, expect, it } from 'vitest';
import { memoryDb, restDb } from '../../scripts/cleanup/db';
import { runCleanup } from '../../scripts/cleanup/run';
import { formatReport } from '../../scripts/cleanup/plan';
import { fixture, NOW } from './cleanupIds';

describe('runCleanup', () => {
  it('dry run removes nothing and counts everything', async () => {
    const f = fixture();
    const before = JSON.stringify(f.data);
    const db = memoryDb(f.data);
    const c = await runCleanup(db, { dryRun: true, now: NOW });
    expect(db.removeCalls).toBe(0);
    expect(JSON.stringify(db.data)).toBe(before);
    expect(c).toEqual({
      v1Pages: 4,
      v2Pages: 5,
      keptCustom: 2, // oldcustom, maths
      keptOwned: 1,
      keptRecent: 2, // recent, v1 page with recent history
      stale: 3, // v1Stale, v2Stale, both
      deleted: 0,
      pagesWithPrunable: 2, // maths, recent
      prunableUpdates: 3, // oldU1, oldU2, recentOld
      prunedUpdates: 0,
    });
    const report = formatReport(c, true);
    for (const id of [f.v1Stale, f.v2Stale, f.both, f.owned, f.recent, 'maths', 'oldcustom']) expect(report).not.toContain(id);
  });

  it('delete mode removes stale pages in both places and prunes only covered updates', async () => {
    const f = fixture();
    const db = memoryDb(f.data);
    const c = await runCleanup(db, { dryRun: false, now: NOW });
    const v2 = db.data._v2 as Record<string, any>;
    expect(c.deleted).toBe(3);
    expect(c.prunedUpdates).toBe(3);
    expect(db.data[f.v1Stale]).toBeUndefined();
    expect(db.data[f.both]).toBeUndefined();
    expect(v2[f.both]).toBeUndefined();
    expect(v2[f.v2Stale]).toBeUndefined();
    expect(v2[f.owned]).toBeDefined();
    expect(db.data.oldcustom).toBeDefined();
    expect(Object.keys(v2.maths.updates).sort()).toEqual([f.freshBefore, f.upTo, f.after].sort());
    expect(v2.maths.snapshot.upTo).toBe(f.upTo);
    expect(Object.keys(v2[f.recent].updates)).toEqual([f.recentUpTo]);
    expect(db.data._config).toBeDefined();
  });

  it('respects maxDeletes', async () => {
    const db = memoryDb(fixture().data);
    const c = await runCleanup(db, { dryRun: false, now: NOW, maxDeletes: 1 });
    expect(c.stale).toBe(3);
    expect(c.deleted).toBe(1);
  });
});

describe('restDb', () => {
  function fakeFetch(status = 200, body: unknown = { a: true, b: { c: 1 } }) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
    return { calls, fn };
  }

  it('lists keys shallowly with the token in a header, not the URL', async () => {
    const f = fakeFetch();
    const db = restDb({ baseUrl: 'http://127.0.0.1:9000', ns: 'pendown-navi', token: async () => 'tok', fetchFn: f.fn });
    expect(await db.listKeys('_v2')).toEqual(['a', 'b']);
    expect(f.calls[0].url).toBe('http://127.0.0.1:9000/_v2.json?shallow=true&ns=pendown-navi');
    expect(new Headers(f.calls[0].init.headers).get('Authorization')).toBe('Bearer tok');
    expect(f.calls[0].url).not.toContain('tok');
  });

  it('root list and missing nodes', async () => {
    const f = fakeFetch(200, null);
    const db = restDb({ baseUrl: 'https://x.firebaseio.com', token: async () => 't', fetchFn: f.fn });
    expect(await db.listKeys('')).toEqual([]);
    expect(f.calls[0].url).toBe('https://x.firebaseio.com/.json?shallow=true');
    expect(await db.get('a/b')).toBeNull();
    expect(f.calls[1].url).toBe('https://x.firebaseio.com/a/b.json');
  });

  it('remove sends one PATCH with nulls at the root', async () => {
    const f = fakeFetch(200, {});
    const db = restDb({ baseUrl: 'https://x.firebaseio.com', token: async () => 't', fetchFn: f.fn });
    await db.remove(['p1', '_v2/p1']);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].init.method).toBe('PATCH');
    expect(f.calls[0].url).toBe('https://x.firebaseio.com/.json');
    expect(JSON.parse(String(f.calls[0].init.body))).toEqual({ p1: null, '_v2/p1': null });
  });

  it('failed request message has no path', async () => {
    const f = fakeFetch(401, { error: 'Permission denied' });
    const db = restDb({ baseUrl: 'https://x.firebaseio.com', token: async () => 't', fetchFn: f.fn });
    await expect(db.get('-SecretPageId1234567')).rejects.toThrow(/^database request failed \(401\)$/);
  });

  it('network failure message has no path', async () => {
    const fn = (async () => {
      throw new TypeError('fetch failed https://x.firebaseio.com/-SecretPageId1234567.json');
    }) as unknown as typeof fetch;
    const db = restDb({ baseUrl: 'https://x.firebaseio.com', token: async () => 't', fetchFn: fn });
    await expect(db.get('-SecretPageId1234567')).rejects.toThrow(/^database request failed \(network\)$/);
  });
});
