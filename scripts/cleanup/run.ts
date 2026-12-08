/**
 * One cleanup pass over every page (spec §5.8). Reads keys shallowly and only
 * the few fields each decision needs. Deletes only when dryRun is false.
 */
import type { CleanupDb } from './db';
import { decide, emptyCounts, newestRevision, prunableUpdateKeys, type Counts } from './plan';

export const MAX_DELETES = 500;
/** Paths per removal request. */
const BATCH = 100;

export interface RunOpts {
  dryRun: boolean;
  now: number;
  maxDeletes?: number;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

async function removeInBatches(db: CleanupDb, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += BATCH) await db.remove(paths.slice(i, i + BATCH));
}

export async function runCleanup(db: CleanupDb, o: RunOpts): Promise<Counts> {
  const c = emptyCounts();
  const v1 = new Set((await db.listKeys('')).filter((k) => !k.startsWith('_')));
  const v2 = new Set(await db.listKeys('_v2'));
  c.v1Pages = v1.size;
  c.v2Pages = v2.size;

  const stalePages: string[][] = [];
  const prunePaths: string[] = [];

  async function prune(id: string): Promise<void> {
    if (!v2.has(id)) return;
    const upTo = await db.get(`_v2/${id}/snapshot/upTo`);
    if (typeof upTo !== 'string' || upTo === '') return;
    const keys = prunableUpdateKeys(await db.listKeys(`_v2/${id}/updates`), upTo, o.now);
    if (keys.length === 0) return;
    c.pagesWithPrunable++;
    c.prunableUpdates += keys.length;
    for (const k of keys) prunePaths.push(`_v2/${id}/updates/${k}`);
  }

  for (const id of new Set([...v1, ...v2])) {
    const meta = v2.has(id) ? ((await db.get(`_v2/${id}/meta`)) as Record<string, unknown> | null) : null;
    let newestHistoryT: number | null = null;
    if (v1.has(id)) {
      const rev = newestRevision(await db.listKeys(`${id}/history`));
      if (rev !== null) newestHistoryT = num(await db.get(`${id}/history/${rev}/t`));
    }
    const verdict = decide(
      {
        id,
        owner: typeof meta?.owner === 'string' ? meta.owner : null,
        lastEdit: num(meta?.lastEdit),
        created: num(meta?.created),
        newestHistoryT,
      },
      o.now,
    );
    if (verdict === 'stale') {
      c.stale++;
      const paths: string[] = [];
      if (v1.has(id)) paths.push(id);
      if (v2.has(id)) paths.push(`_v2/${id}`);
      stalePages.push(paths);
      continue;
    }
    if (verdict === 'custom') c.keptCustom++;
    else if (verdict === 'owned') c.keptOwned++;
    else c.keptRecent++;
    await prune(id);
  }

  if (!o.dryRun) {
    const pages = stalePages.slice(0, o.maxDeletes ?? MAX_DELETES);
    await removeInBatches(db, pages.flat());
    c.deleted = pages.length;
    await removeInBatches(db, prunePaths);
    c.prunedUpdates = prunePaths.length;
  }
  return c;
}
