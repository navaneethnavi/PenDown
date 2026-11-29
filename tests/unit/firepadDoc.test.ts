import { describe, expect, it } from 'vitest';
import { replayFirepad, revisionFromId, revisionToId } from '../../src/migrate/firepadDoc';

const h = (...ops: unknown[][]) =>
  Object.fromEntries(ops.map((o, i) => [revisionToId(i), { a: 'u1', o, t: i }]));

describe('revision ids', () => {
  it('matches Firepad numbering', () => {
    expect(revisionToId(0)).toBe('A0');
    expect(revisionToId(1)).toBe('A1');
    expect(revisionToId(61)).toBe('Az');
    expect(revisionToId(62)).toBe('B10');
  });
  it('round-trips 0..5000', () => {
    for (let n = 0; n <= 5000; n++) expect(revisionFromId(revisionToId(n))).toBe(n);
  });
});

describe('replayFirepad', () => {
  it('inserts text', () => {
    const d = replayFirepad({ history: h(['hello'], [5, ' world']) });
    expect(d.text).toBe('hello world');
    expect(d.attrs).toHaveLength(11);
  });

  it('insert then bold retain', () => {
    const d = replayFirepad({ history: h(['hello'], [{ b: true }, 5]) });
    expect(d.attrs).toEqual(Array(5).fill({ b: true }));
  });

  it('inserts with attributes', () => {
    const d = replayFirepad({ history: h([{ i: true, c: 'red' }, 'hi']) });
    expect(d.attrs).toEqual([{ i: true, c: 'red' }, { i: true, c: 'red' }]);
  });

  it('attribute false removes', () => {
    const d = replayFirepad({ history: h([{ b: true, i: true }, 'ab'], [{ b: false }, 1, 1]) });
    expect(d.attrs).toEqual([{ i: true }, { b: true, i: true }]);
  });

  it('deletes', () => {
    const d = replayFirepad({ history: h(['hello world'], [5, -6]) });
    expect(d.text).toBe('hello');
  });

  it('starts from checkpoint', () => {
    const history = h(['old text'], [8, '!'], [9, '?']);
    const d = replayFirepad({ checkpoint: { a: 'u1', id: 'A1', o: ['fresh!'] }, history });
    // checkpoint replaces revisions 0..1; revision 2 ("retain 9") no longer fits → skipped
    expect(d.text).toBe('fresh!');
  });

  it('continues after checkpoint', () => {
    const history = h(['ab'], [2, 'c'], [3, 'd']);
    const d = replayFirepad({ checkpoint: { a: 'u1', id: 'A1', o: ['abc'] }, history });
    expect(d.text).toBe('abcd');
  });

  it('skips invalid entry', () => {
    const history = h(['ab'], [2, 'c'], [99, 'x'], [3, 'd']);
    expect(replayFirepad({ history }).text).toBe('abcd');
  });

  it('skips entry without author', () => {
    const history = h(['ab'], [2, 'c']);
    history.A1 = { o: [2, 'c'] } as never;
    expect(replayFirepad({ history }).text).toBe('ab');
  });

  it('stops at gap', () => {
    const history = h(['a'], [1, 'b'], [2, 'c'], [3, 'd']);
    delete history.A2;
    expect(replayFirepad({ history }).text).toBe('ab');
  });

  it('reads an op stored as an object with number keys', () => {
    const history = { A0: { a: 'u', o: { 0: 'hi' } } };
    expect(replayFirepad({ history }).text).toBe('hi');
  });

  it('handles an empty page', () => {
    expect(replayFirepad({})).toEqual({ text: '', attrs: [] });
  });

  it('5000 ops under 1s', () => {
    const ops: unknown[][] = [];
    for (let i = 0; i < 5000; i++) ops.push(i === 0 ? ['x'] : [i, 'x']);
    const t0 = performance.now();
    const d = replayFirepad({ history: h(...ops) });
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(d.text).toHaveLength(5000);
  });
});
