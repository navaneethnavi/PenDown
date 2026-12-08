import { describe, expect, it } from 'vitest';
import {
  decide,
  dryRunFromEnv,
  emptyCounts,
  formatReport,
  isRandomPageId,
  newestRevision,
  prunableUpdateKeys,
  type PageFacts,
} from '../../scripts/cleanup/plan';
import { pushIdTime } from '../../src/sync/pushId';
import { DAY, idAt, NOW } from './cleanupIds';

const facts = (id: string, f: Partial<PageFacts> = {}): PageFacts => ({
  id,
  owner: null,
  lastEdit: null,
  created: null,
  newestHistoryT: null,
  ...f,
});

describe('cleanup decision logic', () => {
  it('helper ids decode to their time', () => {
    expect(pushIdTime(idAt(NOW - 5 * DAY))).toBe(NOW - 5 * DAY);
  });

  it('random vs custom ids', () => {
    expect(isRandomPageId(idAt(NOW))).toBe(true);
    expect(isRandomPageId('-' + 'a'.repeat(19))).toBe(true);
    expect(isRandomPageId('math')).toBe(false);
    expect(isRandomPageId('_v2')).toBe(false);
    expect(isRandomPageId('-' + 'a'.repeat(20))).toBe(false);
    expect(isRandomPageId('a' + 'a'.repeat(19))).toBe(false);
  });

  it('custom pages are kept however old', () => {
    expect(decide(facts('math', { lastEdit: NOW - 400 * DAY }), NOW)).toBe('custom');
  });

  it('owned pages are kept however old', () => {
    expect(decide(facts(idAt(NOW - 400 * DAY), { owner: 'uid1', lastEdit: NOW - 400 * DAY }), NOW)).toBe('owned');
  });

  it('new page with only its id time is recent', () => {
    expect(decide(facts(idAt(NOW - DAY)), NOW)).toBe('recent');
  });

  it('old page with a recent lastEdit is recent', () => {
    expect(decide(facts(idAt(NOW - 100 * DAY), { lastEdit: NOW - 2 * DAY }), NOW)).toBe('recent');
  });

  it('old page with a recent created time is recent (migrated v1 page)', () => {
    expect(decide(facts(idAt(NOW - 100 * DAY), { created: NOW - 3 * DAY }), NOW)).toBe('recent');
  });

  it('old v1 page with recent history is recent; old history is stale', () => {
    const id = idAt(NOW - 100 * DAY);
    expect(decide(facts(id, { newestHistoryT: NOW - 10 * DAY }), NOW)).toBe('recent');
    expect(decide(facts(id, { newestHistoryT: NOW - 40 * DAY }), NOW)).toBe('stale');
  });

  it('exactly 30 days is not yet stale', () => {
    expect(decide(facts(idAt(NOW - 30 * DAY)), NOW)).toBe('recent');
    expect(decide(facts(idAt(NOW - 30 * DAY - 1)), NOW)).toBe('stale');
  });

  it('future id time ignored', () => {
    expect(decide(facts(idAt(NOW + 365 * DAY)), NOW)).toBe('stale');
  });

  it('newestRevision picks the highest Firepad revision', () => {
    expect(newestRevision(['A9', 'B10', 'A0'])).toBe('B10');
    expect(newestRevision(['Az', 'B10'])).toBe('B10');
    expect(newestRevision([])).toBeNull();
  });

  it('prune keeps upTo and recent keys', () => {
    const old1 = idAt(NOW - 5 * DAY);
    const old2 = idAt(NOW - 4 * DAY);
    const recentBefore = idAt(NOW - 2 * 3_600_000);
    const upTo = idAt(NOW - 3_600_000);
    const after = idAt(NOW - 60_000);
    expect(prunableUpdateKeys([after, upTo, old2, recentBefore, old1], upTo, NOW).sort()).toEqual([old1, old2].sort());
  });

  it('prune also keeps an old upTo itself', () => {
    const old1 = idAt(NOW - 5 * DAY);
    const upTo = idAt(NOW - 4 * DAY);
    expect(prunableUpdateKeys([old1, upTo], upTo, NOW)).toEqual([old1]);
  });

  it('report contains no page ids', () => {
    const ids = [idAt(NOW - 50 * DAY), idAt(NOW - 60 * DAY), 'mathclass'];
    const c = emptyCounts();
    c.v2Pages = 3;
    c.stale = 2;
    c.keptCustom = 1;
    const dry = formatReport(c, true);
    const del = formatReport(c, false);
    for (const id of ids) {
      expect(dry).not.toContain(id);
      expect(del).not.toContain(id);
    }
    expect(dry.split('\n')[0]).toBe('PenDown cleanup — DRY RUN (nothing deleted)');
    expect(del.split('\n')[0]).toBe('PenDown cleanup — DELETE');
    expect(dry.split('\n')).toContain('stale: random pages unused for 30+ days: 2');
  });
});

describe('dryRunFromEnv', () => {
  it("dryRunFromEnv only 'false' deletes", () => {
    for (const v of [undefined, '', 'true', 'False', 'FALSE', 'no', '0', ' false']) expect(dryRunFromEnv(v)).toBe(true);
    expect(dryRunFromEnv('false')).toBe(false);
  });
});
