/**
 * Decisions for the weekly cleanup report (spec §5.8). Pure functions, no I/O.
 * Nothing here ever turns a page ID into output: the report is counts only.
 */
import { revisionFromId } from '../../src/migrate/firepadDoc';
import { pushIdTime } from '../../src/sync/pushId';

export const STALE_MS = 30 * 86_400_000;
/** Updates younger than this are never pruned (slow or briefly offline clients). */
export const PRUNE_MARGIN_MS = 86_400_000;
/** A page ID dated further ahead than this is crafted; its time is ignored. */
export const FUTURE_SLACK_MS = 600_000;

const RANDOM_PAGE_ID = /^-[0-9A-Za-z_-]{19}$/;

/** A page name made by the app (Firebase push ID), not one a person chose. */
export function isRandomPageId(id: string): boolean {
  return RANDOM_PAGE_ID.test(id);
}

export interface PageFacts {
  id: string;
  /** v2 meta/owner (a teacher claimed the page). */
  owner: string | null;
  /** v2 meta/lastEdit. */
  lastEdit: number | null;
  /** v2 meta/created. */
  created: number | null;
  /** v1 newest history/<rev>/t. */
  newestHistoryT: number | null;
}

/** When the page was last used, as far as the database shows. */
export function activityTime(f: PageFacts, now: number): number {
  let t = 0;
  const idTime = pushIdTime(f.id);
  if (idTime !== null && idTime <= now + FUTURE_SLACK_MS) t = idTime;
  for (const v of [f.lastEdit, f.created, f.newestHistoryT]) {
    if (typeof v === 'number' && Number.isFinite(v) && v > t) t = v;
  }
  return t;
}

export type Verdict = 'custom' | 'owned' | 'recent' | 'stale';

export function decide(f: PageFacts, now: number): Verdict {
  if (!isRandomPageId(f.id)) return 'custom';
  if (f.owner !== null) return 'owned';
  return now - activityTime(f, now) > STALE_MS ? 'stale' : 'recent';
}

/** The newest Firepad revision ID (Firepad IDs don't sort by key order). */
export function newestRevision(keys: string[]): string | null {
  let best: string | null = null;
  let bestN = -1;
  for (const k of keys) {
    const n = revisionFromId(k);
    if (n > bestN) {
      best = k;
      bestN = n;
    }
  }
  return best;
}

/** Updates already inside the snapshot (key < upTo) and older than the margin. `upTo` itself stays. */
export function prunableUpdateKeys(keys: string[], upTo: string, now: number): string[] {
  return keys.filter((k) => {
    if (!(k < upTo)) return false;
    const t = pushIdTime(k);
    return t !== null && now - t > PRUNE_MARGIN_MS;
  });
}

export interface Counts {
  v1Pages: number;
  v2Pages: number;
  keptCustom: number;
  keptOwned: number;
  keptRecent: number;
  stale: number;
  deleted: number;
  pagesWithPrunable: number;
  prunableUpdates: number;
  prunedUpdates: number;
}

export function emptyCounts(): Counts {
  return {
    v1Pages: 0,
    v2Pages: 0,
    keptCustom: 0,
    keptOwned: 0,
    keptRecent: 0,
    stale: 0,
    deleted: 0,
    pagesWithPrunable: 0,
    prunableUpdates: 0,
    prunedUpdates: 0,
  };
}

const LABELS: [keyof Counts, string][] = [
  ['v1Pages', 'old (v1) pages seen'],
  ['v2Pages', 'v2 pages seen'],
  ['keptCustom', 'kept: custom-named'],
  ['keptOwned', 'kept: teacher-owned'],
  ['keptRecent', 'kept: used in the last 30 days'],
  ['stale', 'stale: random pages unused for 30+ days'],
  ['deleted', 'deleted'],
  ['pagesWithPrunable', 'pages with prunable updates'],
  ['prunableUpdates', 'prunable updates (already in a snapshot)'],
  ['prunedUpdates', 'pruned updates'],
];

/** Counts only: never page IDs (Action logs are public). */
export function formatReport(c: Counts, dryRun: boolean): string {
  const head = dryRun ? 'PenDown cleanup — DRY RUN (nothing deleted)' : 'PenDown cleanup — DELETE';
  return [head, ...LABELS.map(([k, label]) => `${label}: ${c[k]}`)].join('\n');
}

/** Only the exact value 'false' turns deletion on; unset, 'true' or a typo all mean report only. */
export function dryRunFromEnv(v: string | undefined): boolean {
  return v !== 'false';
}
