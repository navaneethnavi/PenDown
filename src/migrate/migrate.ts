import * as Y from 'yjs';
import { getSchema } from '@tiptap/core';
import { prosemirrorJSONToYDoc } from 'y-prosemirror';
import { baseExtensions } from '../editor/extensions';
import { toB64 } from '../sync/b64';
import type { PageStore } from '../sync/store';
import { replayFirepad } from './firepadDoc';
import { firepadToTiptap } from './toTiptap';

/** The Yjs field Tiptap's Collaboration extension uses (configured in the editor). */
export const YDOC_FIELD = 'default';

export type OpenKind = 'v2' | 'migrated' | 'waited' | 'new';

export interface MigrateOpts {
  pollMs?: number;
  maxWaitMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Decides how a page opens, and converts an old Firepad page the first time
 * anyone opens it (spec §5.4). Old data is only read, never changed.
 */
export async function migrateIfNeeded(store: PageStore, clientId: string, opts: MigrateOpts = {}): Promise<OpenKind> {
  return run(store, clientId, opts.pollMs ?? 500, opts.maxWaitMs ?? 20_000, true);
}

async function run(store: PageStore, clientId: string, pollMs: number, maxWaitMs: number, mayRetry: boolean): Promise<OpenKind> {
  if ((await store.getSnapshot()) || (await store.hasUpdates())) return 'v2';
  const legacy = await store.getLegacy();
  if (!legacy) return 'new';

  if (await store.tryLock(clientId)) {
    const json = firepadToTiptap(replayFirepad(legacy));
    const ydoc = prosemirrorJSONToYDoc(getSchema(baseExtensions()), json, YDOC_FIELD);
    await store.writeSnapshot({ s: toB64(Y.encodeStateAsUpdate(ydoc)), upTo: '' });
    await store.finishMigration();
    return 'migrated';
  }

  // Someone else is converting it: wait for their snapshot.
  for (let waited = 0; waited < maxWaitMs; waited += pollMs) {
    await sleep(pollMs);
    if (await store.getSnapshot()) return 'waited';
  }
  // They never finished (tab closed mid-way?). Take over a stuck lock once.
  const lock = await store.getLock();
  if (mayRetry && lock?.startsWith('firepad-pending:')) {
    await store.clearLock();
    return run(store, clientId, pollMs, maxWaitMs, false);
  }
  throw new Error('This page could not be prepared. Please reload.');
}
