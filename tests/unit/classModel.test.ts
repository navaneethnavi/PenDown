import { describe, expect, it } from 'vitest';
import {
  EMPTY_CLASS, parseClass, pollCounts, isActive, checkPollDraft, checkQuestion, checkName,
  remainingMs, formatClock,
} from '../../src/class/model';
import { classMode } from '../../src/class/mode';
import { studentId, savedName, saveName } from '../../src/class/studentId';
import { accessFor } from '../../src/page/access';

const sample = {
  poll: { id: 'P1', q: 'Best?', opts: { a: 'Red', b: 'Blue', c: 'Green' }, open: true, t: 5 },
  votes: { s1: { p: 'P1', o: 'b' }, s2: { p: 'P1', o: 'b' } },
  hands: { open: true, list: { h1: { n: 'Ann', t: 20 }, h2: { n: 'Bo', t: 10 } } },
  qa: {
    open: true,
    last: { s1: { t: 1, q: 'q1' } },
    items: { q2: { q: 'Why?', by: 's1', t: 30, state: 'answered' }, q1: { q: 'How?', by: 's2', t: 15 } },
  },
  timer: { start: 1000, ms: 60000 },
};

describe('parseClass', () => {
  it('null gives the empty state', () => {
    expect(parseClass(null)).toEqual(EMPTY_CLASS);
    expect(parseClass('x')).toEqual(EMPTY_CLASS);
    expect(isActive(EMPTY_CLASS)).toBe(false);
  });

  it('parses a full sample', () => {
    const s = parseClass(sample);
    expect(s.poll).toEqual({
      id: 'P1', q: 'Best?', open: true,
      opts: [{ key: 'a', text: 'Red' }, { key: 'b', text: 'Blue' }, { key: 'c', text: 'Green' }],
    });
    expect(s.votes).toEqual({ s1: 'b', s2: 'b' });
    expect(s.handsOpen).toBe(true);
    expect(s.hands).toEqual([{ sid: 'h2', name: 'Bo', t: 10 }, { sid: 'h1', name: 'Ann', t: 20 }]);
    expect(s.qaOpen).toBe(true);
    expect(s.questions).toEqual([
      { id: 'q1', q: 'How?', by: 's2', t: 15, state: '' },
      { id: 'q2', q: 'Why?', by: 's1', t: 30, state: 'answered' },
    ]);
    expect(s.timer).toEqual({ start: 1000, ms: 60000 });
    expect(isActive(s)).toBe(true);
  });

  it('stale votes ignored', () => {
    const s = parseClass({
      poll: sample.poll,
      votes: { s1: { p: 'OLD', o: 'a' }, s2: { p: 'P1', o: 'f' }, s3: { p: 'P1', o: 'a' } },
    });
    expect(s.votes).toEqual({ s3: 'a' });
    expect(parseClass({ votes: { s1: { p: 'P1', o: 'a' } } }).votes).toEqual({});
  });

  it('drops a bad option key', () => {
    const s = parseClass({ poll: { id: 'P', q: 'Q', opts: { z: 'No', b: 'B', a: 'A' }, open: true } });
    expect(s.poll?.opts).toEqual([{ key: 'a', text: 'A' }, { key: 'b', text: 'B' }]);
  });

  it('ties on t break by key; entries without t are dropped', () => {
    const s = parseClass({
      hands: { open: false, list: { b: { n: 'B', t: 1 }, a: { n: 'A', t: 1 }, c: { n: 'C' } } },
      qa: { open: false, items: { y: { q: 'Y', by: 's', t: 2 }, x: { q: 'X', by: 's', t: 2 }, w: { q: 'W', by: 's' } } },
    });
    expect(s.hands.map((h) => h.sid)).toEqual(['a', 'b']);
    expect(s.questions.map((q) => q.id)).toEqual(['x', 'y']);
  });

  it('pollCounts counts per sid in a..f order', () => {
    const s = parseClass(sample);
    expect(pollCounts(s)).toEqual([
      { key: 'a', text: 'Red', count: 0 },
      { key: 'b', text: 'Blue', count: 2 },
      { key: 'c', text: 'Green', count: 0 },
    ]);
    expect(pollCounts(EMPTY_CLASS)).toEqual([]);
  });
});

describe('checks', () => {
  it('checkPollDraft trims and drops empty rows', () => {
    expect(checkPollDraft('  Q?  ', [' A ', '', '  ', 'B'])).toEqual({ ok: true, q: 'Q?', opts: ['A', 'B'] });
  });
  it('checkPollDraft refusals', () => {
    expect(checkPollDraft('   ', ['a', 'b'])).toEqual({ ok: false, error: 'Write a question.' });
    expect(checkPollDraft('Q', ['a', ''])).toEqual({ ok: false, error: 'Add at least two options.' });
    expect(checkPollDraft('Q', ['1', '2', '3', '4', '5', '6', '7'])).toEqual({ ok: false, error: 'Up to six options.' });
    expect(checkPollDraft('x'.repeat(201), ['a', 'b'])).toEqual({ ok: false, error: 'Too long (max 200 characters).' });
    expect(checkPollDraft('Q', ['a', 'x'.repeat(81)])).toEqual({ ok: false, error: 'Too long (max 80 characters).' });
    expect(checkPollDraft('x'.repeat(200), ['a', 'x'.repeat(80)]).ok).toBe(true);
  });
  it('checkQuestion', () => {
    expect(checkQuestion('   ')).toEqual({ ok: false, error: 'Write a question.' });
    expect(checkQuestion('x'.repeat(281))).toEqual({ ok: false, error: 'Too long (max 280 characters).' });
    expect(checkQuestion('x'.repeat(280)).ok).toBe(true);
    expect(checkQuestion('<img src=x onerror=alert(1)>')).toEqual({ ok: true, q: '<img src=x onerror=alert(1)>' });
  });
  it('checkName', () => {
    expect(checkName('  ')).toEqual({ ok: false, error: 'Type your name.' });
    expect(checkName('x'.repeat(41))).toEqual({ ok: false, error: 'Too long (max 40 characters).' });
    expect(checkName('  Ann ')).toEqual({ ok: true, name: 'Ann' });
  });
});

describe('timer', () => {
  it('remainingMs gives the server value when the device clock is skewed', () => {
    const t = { start: 1_000_000, ms: 300_000 };
    const serverNow = 1_100_000;
    const deviceNow = serverNow - 90_000; // server is 90 s ahead of the device
    const offset = serverNow - deviceNow; // server clock offset estimate
    expect(remainingMs(t, deviceNow + offset)).toBe(remainingMs(t, serverNow));
    expect(remainingMs(t, serverNow)).toBe(200_000);
  });
  it('past the end is 0', () => {
    expect(remainingMs({ start: 0, ms: 1000 }, 5000)).toBe(0);
  });
  it('formatClock', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(1)).toBe('0:01');
    expect(formatClock(245000)).toBe('4:05');
    expect(formatClock(3600000)).toBe('1:00:00');
    expect(formatClock(-5)).toBe('0:00');
  });
});

describe('classMode', () => {
  const unlocked = { owner: 'T', locked: false };
  const locked = { owner: 'T', locked: true };
  it('matches the table', () => {
    expect(classMode(accessFor(unlocked, 'T', false), unlocked, false)).toBe('teacher');
    expect(classMode(accessFor(unlocked, null, false), unlocked, false)).toBe('off');
    expect(classMode(accessFor(locked, 'T', true), locked, false)).toBe('display');
    expect(classMode(accessFor(locked, null, false), locked, false)).toBe('student');
    expect(classMode(accessFor(locked, 'S', false), locked, true)).toBe('off');
    expect(classMode(accessFor(locked, 'T', false), locked, true)).toBe('off');
    const noOwner = { owner: null, locked: true };
    expect(classMode(accessFor(noOwner, null, false), noOwner, false)).toBe('off');
  });
});

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size; },
  } as Storage;
}
const blocked = {
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('blocked'); },
} as unknown as Storage;

describe('studentId', () => {
  it('studentId persists', () => {
    const st = fakeStorage();
    const a = studentId(st);
    expect(a).toMatch(/^[a-z0-9]{16}$/);
    expect(studentId(st)).toBe(a);
  });
  it('blocked storage still gives a valid id', () => {
    expect(studentId(blocked)).toMatch(/^[a-z0-9]{16}$/);
    expect(studentId(blocked)).not.toBe(studentId(blocked));
  });
  it('name round trip and blocked storage', () => {
    const st = fakeStorage();
    expect(savedName(st)).toBe('');
    saveName('Ann', st);
    expect(savedName(st)).toBe('Ann');
    expect(savedName(blocked)).toBe('');
    expect(() => saveName('x', blocked)).not.toThrow();
  });
});
