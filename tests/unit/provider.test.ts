import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { fromB64, toB64 } from '../../src/sync/b64';
import { MemoryServer, MemoryStore } from '../../src/sync/store';
import { YProvider, type ProviderOpts } from '../../src/sync/provider';

const text = (d: Y.Doc) => d.getText('t').toString();
const type = (d: Y.Doc, s: string) => d.getText('t').insert(d.getText('t').length, s);

function client(server: MemoryServer, opts: Partial<ProviderOpts> = {}) {
  const doc = new Y.Doc();
  const store = new MemoryStore(server);
  const provider = new YProvider(doc, store, { canCompact: () => false, ...opts });
  return { doc, store, provider };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('b64', () => {
  it('round-trips bytes', () => {
    const bytes = new Uint8Array(70000).map((_, i) => i % 256);
    expect(fromB64(toB64(bytes))).toEqual(bytes);
  });
});

describe('YProvider', () => {
  it('two docs converge', async () => {
    const server = new MemoryServer();
    const a = client(server);
    const b = client(server);
    await Promise.all([a.provider.ready, b.provider.ready]);
    type(a.doc, 'hello');
    await vi.advanceTimersByTimeAsync(250);
    expect(text(b.doc)).toBe('hello');
  });

  it('batches typing into one write', async () => {
    const server = new MemoryServer();
    const a = client(server);
    await a.provider.ready;
    for (let i = 0; i < 20; i++) type(a.doc, 'x');
    await vi.advanceTimersByTimeAsync(250);
    expect(server.pushCount).toBe(1);
  });

  it('loads from snapshot plus later updates', async () => {
    const server = new MemoryServer();
    const src = new Y.Doc();
    const ups: Uint8Array[] = [];
    src.on('update', (u: Uint8Array) => ups.push(u));
    type(src, 'abc');
    type(src, 'd');
    const dKey = server.addRecord(toB64(ups[1]));
    server.snapshot = { s: toB64(Y.encodeStateAsUpdate(src)), upTo: dKey };
    type(src, 'e');
    type(src, 'f');
    server.addRecord(toB64(ups[2]));
    server.addRecord(toB64(ups[3]));

    const c = client(server);
    await c.provider.ready;
    expect(text(c.doc)).toBe('abcdef');
  });

  it('heals after offline edits behind a newer snapshot', async () => {
    const server = new MemoryServer();
    const a = client(server);
    const b = client(server, { canCompact: () => true, compactAfter: 1 });
    await Promise.all([a.provider.ready, b.provider.ready]);

    a.store.setOnline(false);
    type(a.doc, 'X');
    await vi.advanceTimersByTimeAsync(250); // A's write waits in its offline queue
    type(b.doc, 'Y');
    await vi.advanceTimersByTimeAsync(250);
    type(b.doc, 'Z');
    await vi.advanceTimersByTimeAsync(250); // B compacts: snapshot is newer than A's queued write
    expect(server.snapshotWrites).toBeGreaterThan(0);

    a.store.setOnline(true);
    await vi.advanceTimersByTimeAsync(250);

    const c = client(server); // a newcomer reads snapshot + updates after it
    await c.provider.ready;
    expect(text(c.doc)).toContain('X');
    expect(text(c.doc)).toContain('Y');
    expect(text(c.doc)).toContain('Z');
  });

  it('compacts only when allowed', async () => {
    const server = new MemoryServer();
    const a = client(server, { canCompact: () => false, compactAfter: 5 });
    await a.provider.ready;
    for (let i = 0; i < 30; i++) {
      type(a.doc, 'x');
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(server.snapshotWrites).toBe(0);
  });

  it('compacts after enough updates when allowed', async () => {
    const server = new MemoryServer();
    const a = client(server, { canCompact: () => true, compactAfter: 5 });
    await a.provider.ready;
    for (let i = 0; i < 6; i++) {
      type(a.doc, 'x');
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(server.snapshotWrites).toBe(1);
    const c = client(server);
    await c.provider.ready;
    expect(text(c.doc)).toBe('xxxxxx');
  });

  it('does not echo remote updates back', async () => {
    const server = new MemoryServer();
    const a = client(server);
    const b = client(server);
    await Promise.all([a.provider.ready, b.provider.ready]);
    type(a.doc, 'hi');
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.pushCount).toBe(1);
  });
});
