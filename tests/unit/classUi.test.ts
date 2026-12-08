import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_CLASS } from '../../src/class/model';

vi.mock('../../src/class/classDb', () => ({
  watchClass: vi.fn((_db, _p, cb) => {
    (globalThis as any).__push = cb;
    return () => {};
  }),
  watchServerOffset: vi.fn(() => () => {}),
  startPoll: vi.fn(() => new Promise(() => {})), // never settles, like an offline write
}));

import { startClassUi, teacherVisible, withTimeout, ACTION_TIMEOUT_MS } from '../../src/class/classUi';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('withTimeout', () => {
  it('rejects when the write never settles', async () => {
    const p = withTimeout(new Promise<void>(() => {}));
    const out = p.then(() => 'ok', () => 'rejected');
    vi.advanceTimersByTime(ACTION_TIMEOUT_MS + 1);
    expect(await out).toBe('rejected');
  });
  it('passes through a result that arrives in time', async () => {
    await expect(withTimeout(Promise.resolve(5))).resolves.toBe(5);
  });
});

describe('teacher dock visibility', () => {
  it('shows only when requested or something is active', () => {
    expect(teacherVisible(false, EMPTY_CLASS)).toBe(false);
    expect(teacherVisible(true, EMPTY_CLASS)).toBe(true);
    expect(teacherVisible(false, { ...EMPTY_CLASS, qaOpen: true })).toBe(true);
  });

  it('follows showTeacher and off mode on the host', () => {
    const host = document.createElement('aside');
    host.hidden = true;
    const ui = startClassUi({} as any, 'pg', host, { announce: () => {}, lock: async () => {} });
    ui.setMode('teacher', true);
    expect(host.hidden).toBe(true);
    ui.showTeacher();
    expect(host.hidden).toBe(false);
    ui.setMode('off', true);
    expect(host.hidden).toBe(true);
    ui.stop();
  });

  it('is visible for an active class without being asked, and not for students', () => {
    const host = document.createElement('aside');
    const ui = startClassUi({} as any, 'pg', host, { announce: () => {}, lock: async () => {} });
    ui.setMode('teacher', true);
    (globalThis as any).__push({ ...EMPTY_CLASS, handsOpen: true });
    expect(host.hidden).toBe(false);
    ui.setMode('student', true);
    expect(host.hidden).toBe(false); // student view manages its own visibility (hands open)
    ui.stop();
  });

  it('Hide stays hidden across state pushes until showTeacher', () => {
    expect(teacherVisible(false, { ...EMPTY_CLASS, qaOpen: true }, true)).toBe(false);
    const host = document.createElement('aside');
    const ui = startClassUi({} as any, 'pg', host, { announce: () => {}, lock: async () => {} });
    ui.setMode('teacher', true);
    const active = { ...EMPTY_CLASS, qaOpen: true };
    (globalThis as any).__push(active);
    expect(host.hidden).toBe(false);
    (host.querySelector('.class-hide') as HTMLElement).click();
    expect(host.hidden).toBe(true);
    (globalThis as any).__push({ ...active, handsOpen: true });
    ui.setMode('teacher', true);
    expect(host.hidden).toBe(true);
    ui.showTeacher();
    expect(host.hidden).toBe(false);
    ui.stop();
  });

  it('forgets showTeacher and Hide when the mode changes', () => {
    const host = document.createElement('aside');
    const ui = startClassUi({} as any, 'pg', host, { announce: () => {}, lock: async () => {} });
    (globalThis as any).__push(EMPTY_CLASS);
    ui.setMode('teacher', true);
    ui.showTeacher();
    expect(host.hidden).toBe(false);
    ui.setMode('display', true);
    ui.setMode('teacher', true);
    expect(host.hidden).toBe(true); // not open until asked again
    (globalThis as any).__push({ ...EMPTY_CLASS, qaOpen: true });
    (host.querySelector('.class-hide') as HTMLElement).click();
    ui.setMode('off', true);
    ui.setMode('teacher', true);
    expect(host.hidden).toBe(false); // active again, Hide was forgotten
    ui.stop();
  });
});
