// Tests for the final-review findings (one per finding; see the plan's ledger).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { generateHTML } from '@tiptap/core';
import { toB64 } from '../../src/sync/b64';
import { MemoryServer, MemoryStore } from '../../src/sync/store';
import { YProvider, type ProviderOpts } from '../../src/sync/provider';
import { isFutureKey, pushIdTime } from '../../src/sync/pushId';
import { migrateIfNeeded } from '../../src/migrate/migrate';
import { parseHash } from '../../src/pageId';
import { baseExtensions } from '../../src/editor/extensions';
import { normFontSize } from '../../src/editor/styleAttrs';

const text = (d: Y.Doc) => d.getText('t').toString();
const type = (d: Y.Doc, s: string) => d.getText('t').insert(d.getText('t').length, s);
const FUTURE = '-zzzzzzzzzzzzzzzzzzz';

function client(server: MemoryServer, opts: Partial<ProviderOpts> = {}) {
  const doc = new Y.Doc();
  const store = new MemoryStore(server);
  const provider = new YProvider(doc, store, { canCompact: () => false, ...opts });
  return { doc, store, provider };
}

function updateFor(s: string): string {
  const d = new Y.Doc();
  let u: Uint8Array | null = null;
  d.on('update', (x: Uint8Array) => (u = x));
  type(d, s);
  return toB64(u!);
}

describe('push ids', () => {
  it('reads the time inside a push id', () => {
    expect(pushIdTime('-P7VNPuW5BBd6XzdiqkP')).toBeGreaterThan(Date.UTC(2020, 0, 1));
    expect(pushIdTime('-P7VNPuW5BBd6XzdiqkP')).toBeLessThan(Date.now());
    expect(pushIdTime('~')).toBeNull();
  });
  it('spots keys from the far future', () => {
    expect(isFutureKey(FUTURE)).toBe(true);
    expect(isFutureKey('-P7VNPuW5BBd6XzdiqkP')).toBe(false);
    expect(isFutureKey('-00000001')).toBe(false); // test keys
  });
});

describe('provider hardening', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('[1] a far-future update key is never used as the compaction point', async () => {
    const server = new MemoryServer();
    server.addRecordWithKey(FUTURE, updateFor('X'));
    const a = client(server, { canCompact: () => true, compactAfter: 1 });
    await a.provider.ready;
    type(a.doc, 'a');
    await vi.advanceTimersByTimeAsync(250);
    type(a.doc, 'b');
    await vi.advanceTimersByTimeAsync(250);
    expect(server.snapshotWrites).toBeGreaterThan(0);
    expect(server.snapshot!.upTo).not.toBe(FUTURE);
  });

  it('[1] a snapshot pointing at the far future does not hide later edits', async () => {
    const server = new MemoryServer();
    const src = new Y.Doc();
    type(src, 'A');
    server.snapshot = { s: toB64(Y.encodeStateAsUpdate(src)), upTo: FUTURE };
    server.addRecord(updateFor('B')); // a normal key, sorts before FUTURE
    const c = client(server);
    await c.provider.ready;
    expect(text(c.doc)).toContain('B');
  });

  it('[2] a rejected write is reported, not lost silently', async () => {
    const server = new MemoryServer();
    server.maxUpdateLen = 50;
    const onError = vi.fn();
    const a = client(server, { onError });
    await a.provider.ready;
    type(a.doc, 'x'.repeat(200));
    await vi.advanceTimersByTimeAsync(250);
    expect(onError).toHaveBeenCalled();
  });

  it('[3] reconnecting without offline edits sends nothing', async () => {
    const server = new MemoryServer();
    const a = client(server);
    await a.provider.ready;
    type(a.doc, 'hi');
    await vi.advanceTimersByTimeAsync(250);
    const before = server.pushCount;
    a.store.setOnline(false);
    await vi.advanceTimersByTimeAsync(10);
    a.store.setOnline(true);
    await vi.advanceTimersByTimeAsync(250);
    expect(server.pushCount).toBe(before);
  });

  it('[4] does not compact while the page is still loading', async () => {
    const server = new MemoryServer();
    for (let i = 0; i < 10; i++) server.addRecord(updateFor(String(i)));
    const a = client(server, { canCompact: () => true, compactAfter: 5 });
    await a.provider.ready;
    expect(server.snapshotWrites).toBe(0);
  });

  it('[5] a corrupt snapshot or update does not stop the page loading', async () => {
    const server = new MemoryServer();
    server.snapshot = { s: 'AAECAwQF', upTo: '' };
    server.addRecord('bm90IGEgeWpzIHVwZGF0ZQ==');
    server.addRecord(updateFor('ok'));
    const c = client(server);
    await expect(c.provider.ready).resolves.toBeUndefined();
    expect(text(c.doc)).toBe('ok');
  });

  it('[10] uses a snapshot it is given instead of downloading it again', async () => {
    const server = new MemoryServer();
    server.snapshot = null;
    const c = client(server, { snapshot: null });
    await c.provider.ready;
    expect(server.getSnapshotCalls).toBe(0);
  });
});

describe('migration hardening', () => {
  it('[6] a page marked migrated but without a snapshot is migrated anyway', async () => {
    const server = new MemoryServer();
    server.legacy = { history: { A0: { a: 'u', o: ['old text'] } } };
    server.meta.migratedFrom = 'firepad';
    expect(await migrateIfNeeded(new MemoryStore(server), 'c1', { pollMs: 5, maxWaitMs: 50 })).toBe('migrated');
    expect(server.snapshot).not.toBeNull();
  });
});

describe('page names like the old app', () => {
  it('[7] keeps %-encoding exactly as in the address (old pages were stored that way)', () => {
    expect(parseHash('#my%20notes')).toEqual({ pageId: 'my%20notes', view: false });
    expect(parseHash('#%2Dabc')).toEqual({ pageId: '%2Dabc', view: false });
  });
  it('drops slashes at the ends, as Firebase did for the old app', () => {
    expect(parseHash('#abc/')).toEqual({ pageId: 'abc', view: false });
    expect(parseHash('#/abc/?view')).toEqual({ pageId: 'abc', view: true });
  });
});

describe('links and sizes from page content', () => {
  it('link class, rel and target cannot be set from content', () => {
    const html = generateHTML(
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'https://x.org', class: 'toast', rel: null, target: '_self' } }] }],
          },
        ],
      },
      baseExtensions(),
    );
    expect(html).not.toContain('toast');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('target="_blank"');
  });
  it('caps em/rem font sizes', () => {
    expect(normFontSize('10em')).toBe('10em');
    expect(normFontSize('50em')).toBeNull();
    expect(normFontSize('50rem')).toBeNull();
    expect(normFontSize('2000%')).toBeNull();
  });
});
