import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decidePoll, pollStore } from '../../src/sync/pollStore';

const BASE = 'https://pendown-navi.firebaseio.com';

/** A fake fetch answering from a table of path → JSON (or a thrown error / failing status). */
function fakeFetch(answers: (url: URL) => unknown) {
  const calls: URL[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    const body = answers(url);
    if (body instanceof Error) throw body;
    if (body === 'HTTP500') return new Response('oops', { status: 500 });
    return new Response(JSON.stringify(body), { status: 200 });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('pollStore', () => {
  it('reads the snapshot', async () => {
    const f = fakeFetch((u) => (u.pathname.endsWith('/snapshot.json') ? { s: 'AA==', upTo: '-K1', t: 1 } : null));
    expect(await pollStore(BASE, 'python-class', f.fn).getSnapshot()).toEqual({ s: 'AA==', upTo: '-K1' });
    expect(f.calls[0].pathname).toBe('/_v2/python-class/snapshot.json');
  });

  it('polls for new updates and reports each one once', async () => {
    let round = 0;
    const f = fakeFetch((u) => {
      if (!u.pathname.endsWith('/updates.json')) return null;
      round++;
      if (round === 1) return { '-K1': { u: 'AQ==', t: 1 }, '-K2': { u: 'Ag==', t: 2 } };
      return { '-K2': { u: 'Ag==', t: 2 }, '-K3': { u: 'Aw==', t: 3 } };
    });
    const store = pollStore(BASE, 'p', f.fn, 3000);
    const got: string[] = [];
    const loaded = vi.fn();
    const stop = store.onUpdates('-K1', (recs) => got.push(...recs.map((r) => r.key)), loaded);
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual(['-K1', '-K2']);
    expect(loaded).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(got).toEqual(['-K1', '-K2', '-K3']);
    expect(loaded).toHaveBeenCalledTimes(1);
    stop();
  });

  it('asks only for keys from the last one seen', async () => {
    const f = fakeFetch((u) => (u.pathname.endsWith('/updates.json') ? { '-K2': { u: 'Ag==', t: 2 } } : null));
    const stop = pollStore(BASE, 'p', f.fn, 3000).onUpdates('-K1', () => {}, () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(f.calls[0].search).toContain('orderBy=%22%24key%22');
    expect(f.calls[0].search).toContain('startAt=%22-K1%22');
    await vi.advanceTimersByTimeAsync(3000);
    expect(f.calls[1].search).toContain('startAt=%22-K2%22');
    stop();
  });

  it('keeps the emulator namespace in every request', async () => {
    const f = fakeFetch(() => null);
    await pollStore('http://127.0.0.1:9000?ns=pendown-navi', 'p', f.fn).getSnapshot();
    expect(f.calls[0].searchParams.get('ns')).toBe('pendown-navi');
    expect(f.calls[0].host).toBe('127.0.0.1:9000');
  });

  it('refuses every write (read-only)', async () => {
    const store = pollStore(BASE, 'p', fakeFetch(() => null).fn);
    await expect(store.pushUpdate('AA==')).rejects.toThrow('read-only');
    await expect(store.writeSnapshot({ s: 'AA==', upTo: '' })).rejects.toThrow('read-only');
    await expect(store.touchLastEdit()).rejects.toThrow('read-only');
  });

  it('reports offline after a failed poll and online again after a good one', async () => {
    let fail = true;
    const f = fakeFetch(() => (fail ? new Error('network') : null));
    const store = pollStore(BASE, 'p', f.fn, 3000);
    const states: boolean[] = [];
    store.onConnected((c) => states.push(c));
    const stop = store.onUpdates(null, () => {}, () => {});
    await vi.advanceTimersByTimeAsync(0);
    fail = false;
    await vi.advanceTimersByTimeAsync(3000);
    expect(states).toEqual([false, true]);
    stop();
  });
});

describe('decidePoll', () => {
  const answers = (cfg: unknown, meta: unknown, presence: unknown) => (u: URL) =>
    u.pathname.endsWith('/_config/public/pollFallback.json') ? cfg : u.pathname.endsWith('/meta.json') ? meta : presence;
  const many = Object.fromEntries(Array.from({ length: 85 }, (_, i) => [`c${i}`, true]));

  it('polls when switched on, the page is locked and the class is big', async () => {
    const f = fakeFetch(answers({ enabled: true, threshold: 80 }, { owner: 'T', locked: true }, many));
    expect(await decidePoll(BASE, 'p', false, f.fn)).toEqual({ poll: true, meta: { owner: 'T', locked: true } });
  });
  it('does not poll when switched off', async () => {
    const f = fakeFetch(answers({ enabled: false, threshold: 80 }, { owner: 'T', locked: true }, many));
    expect((await decidePoll(BASE, 'p', false, f.fn)).poll).toBe(false);
  });
  it('does not poll on an unlocked page', async () => {
    const f = fakeFetch(answers({ enabled: true, threshold: 80 }, { owner: 'T', locked: false }, many));
    expect((await decidePoll(BASE, 'p', false, f.fn)).poll).toBe(false);
  });
  it('does not poll for someone who signed in before (may be the teacher)', async () => {
    const f = fakeFetch(answers({ enabled: true, threshold: 80 }, { owner: 'T', locked: true }, many));
    expect((await decidePoll(BASE, 'p', true, f.fn)).poll).toBe(false);
  });
  it('does not poll for a small class', async () => {
    const f = fakeFetch(answers({ enabled: true, threshold: 80 }, { owner: 'T', locked: true }, { a: true, b: true }));
    expect((await decidePoll(BASE, 'p', false, f.fn)).poll).toBe(false);
  });
  it('does not poll when the check itself fails', async () => {
    const f = fakeFetch(() => new Error('network'));
    expect((await decidePoll(BASE, 'p', false, f.fn)).poll).toBe(false);
  });
});
