import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { yDocToProsemirrorJSON } from 'y-prosemirror';
import type { JSONContent } from '@tiptap/core';
import { fromB64 } from '../../src/sync/b64';
import { MemoryServer, MemoryStore } from '../../src/sync/store';
import { migrateIfNeeded } from '../../src/migrate/migrate';

const LEGACY = {
  checkpoint: { a: 'u1', id: 'A1', o: [{ b: true }, 'Hello', '\nworld'] },
  history: { A0: { a: 'u1', o: ['x'] }, A1: { a: 'u1', o: [1, 'y'] }, A2: { a: 'u1', o: [11, '!'] } },
};

const text = (n: JSONContent): string =>
  n.type === 'text' ? n.text ?? '' : (n.content ?? []).map(text).join(n.type === 'doc' ? '\n' : '');

function snapshotText(server: MemoryServer): string {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, fromB64(server.snapshot!.s));
  return text(yDocToProsemirrorJSON(doc, 'default') as JSONContent);
}

const fast = { pollMs: 5, maxWaitMs: 200 };

describe('migrateIfNeeded', () => {
  it('v2 page untouched', async () => {
    const server = new MemoryServer();
    server.legacy = structuredClone(LEGACY);
    server.addRecord('AAA=');
    expect(await migrateIfNeeded(new MemoryStore(server), 'c1', fast)).toBe('v2');
    expect(server.snapshot).toBeNull();
  });

  it('page with a snapshot is v2', async () => {
    const server = new MemoryServer();
    server.snapshot = { s: 'AAA=', upTo: '' };
    expect(await migrateIfNeeded(new MemoryStore(server), 'c1', fast)).toBe('v2');
  });

  it('new page', async () => {
    const server = new MemoryServer();
    expect(await migrateIfNeeded(new MemoryStore(server), 'c1', fast)).toBe('new');
    expect(server.snapshot).toBeNull();
  });

  it('migrates legacy page', async () => {
    const server = new MemoryServer();
    server.legacy = structuredClone(LEGACY);
    expect(await migrateIfNeeded(new MemoryStore(server), 'c1', fast)).toBe('migrated');
    expect(snapshotText(server)).toBe('Hello\nworld!');
    expect(server.meta.migratedFrom).toBe('firepad');
    expect(server.snapshot!.upTo).toBe('');
  });

  it('two migrators race', async () => {
    const server = new MemoryServer();
    server.legacy = structuredClone(LEGACY);
    const results = await Promise.all([
      migrateIfNeeded(new MemoryStore(server), 'c1', fast),
      migrateIfNeeded(new MemoryStore(server), 'c2', fast),
    ]);
    expect(results.sort()).toEqual(['migrated', 'waited']);
    expect(server.snapshotWrites).toBe(1);
    expect(snapshotText(server)).toBe('Hello\nworld!');
  });

  it('never writes legacy keys', async () => {
    const server = new MemoryServer();
    server.legacy = structuredClone(LEGACY);
    await migrateIfNeeded(new MemoryStore(server), 'c1', fast);
    expect(server.legacy).toEqual(LEGACY);
  });

  it('takes over a stuck lock', async () => {
    const server = new MemoryServer();
    server.legacy = structuredClone(LEGACY);
    server.meta.migratedFrom = 'firepad-pending:crashed-tab';
    expect(await migrateIfNeeded(new MemoryStore(server), 'c1', fast)).toBe('migrated');
    expect(snapshotText(server)).toBe('Hello\nworld!');
  });
});
