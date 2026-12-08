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

import { peekCounts, startClassUi, teacherVisible, withTimeout, ACTION_TIMEOUT_MS } from '../../src/class/classUi';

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
  it('shows only when requested or something is active on a locked page', () => {
    expect(teacherVisible(false, EMPTY_CLASS, true)).toBe(false);
    expect(teacherVisible(true, EMPTY_CLASS, true)).toBe(true);
    expect(teacherVisible(true, EMPTY_CLASS, false)).toBe(true);
    expect(teacherVisible(false, { ...EMPTY_CLASS, qaOpen: true }, true)).toBe(true);
    // leftover class data on an unlocked page does not pop the dock up
    expect(teacherVisible(false, { ...EMPTY_CLASS, qaOpen: true }, false)).toBe(false);
  });

  it('stays hidden on an unlocked page with leftover class data until asked', () => {
    const host = document.createElement('aside');
    const ui = startClassUi({} as any, 'pg', host, { announce: () => {}, lock: async () => {} });
    ui.setMode('teacher', false);
    (globalThis as any).__push({ ...EMPTY_CLASS, handsOpen: true });
    expect(host.hidden).toBe(true);
    ui.showTeacher();
    expect(host.hidden).toBe(false);
    ui.stop();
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
    expect(teacherVisible(false, { ...EMPTY_CLASS, qaOpen: true }, true, true)).toBe(false);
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

describe('timer interval', () => {
  it("does not stop at 0:01: one clock reading per step drives both the tick and the stop check", () => {
    const fakeNow = Date.now.bind(Date);
    let counting = false;
    let calls = 0;
    // Real time moves on between two Date.now() calls; model it as +1 ms per call.
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => fakeNow() + (counting ? ++calls : 0));
    const t0 = Date.now();
    const host = document.createElement('aside');
    const ui = startClassUi({} as any, 'pg', host, { announce: () => {}, lock: async () => {} });
    ui.setMode('teacher', true);
    // Second interval step is at t0+2000; end the timer 2 ms after the step's first reading.
    (globalThis as any).__push({ ...EMPTY_CLASS, timer: { start: t0, ms: 2002 } });
    vi.advanceTimersByTime(1000);
    counting = true;
    vi.advanceTimersByTime(1000);
    counting = false;
    vi.advanceTimersByTime(3000);
    expect(host.querySelector('.class-timer')!.textContent).toBe('0:00');
    expect(host.textContent).toContain("Time's up");
    ui.stop();
    spy.mockRestore();
  });
});

describe('hidden dock indicator', () => {
  const hand = (sid: string, name: string, t: number) => ({ sid, name, t });
  const q = (id: string, t: number, state: '' | 'answered' | 'hidden' = '') => ({ id, q: 'Why?', by: 'x', t, state });

  function setup() {
    const wrap = document.createElement('div');
    const host = document.createElement('aside');
    wrap.append(host);
    document.body.append(wrap);
    const announce = vi.fn();
    const ui = startClassUi({} as any, 'pg', host, { announce, lock: async () => {} });
    ui.setMode('teacher', true);
    const peek = () => wrap.querySelector<HTMLButtonElement>('.class-peek');
    const hide = () => host.querySelector<HTMLButtonElement>('.class-hide')!.click();
    return { wrap, host, ui, announce, peek, hide };
  }

  it('counts raised hands and new questions (not answered or hidden)', () => {
    expect(peekCounts({ ...EMPTY_CLASS, hands: [hand('a', 'A', 1)], questions: [q('1', 1), q('2', 2, 'answered'), q('3', 3, 'hidden')] }))
      .toEqual({ hands: 1, questions: 1 });
  });

  it('is not shown while the dock is visible', () => {
    const { ui, peek, wrap } = setup();
    (globalThis as any).__push({ ...EMPTY_CLASS, handsOpen: true, hands: [hand('a', 'Asha', 1)] });
    expect(peek()?.hidden ?? true).toBe(true);
    ui.stop();
    wrap.remove();
  });

  it('shows counts after Hide, announces new arrivals, and reopens the dock', () => {
    const { ui, host, announce, peek, hide, wrap } = setup();
    (globalThis as any).__push({ ...EMPTY_CLASS, handsOpen: true, qaOpen: true });
    hide();
    expect(host.hidden).toBe(true);
    expect(announce).not.toHaveBeenCalled();
    (globalThis as any).__push({ ...EMPTY_CLASS, handsOpen: true, qaOpen: true, hands: [hand('a', 'Asha', 1)] });
    expect(peek()!.hidden).toBe(false);
    expect(peek()!.textContent).toContain('✋ 1');
    expect(announce).toHaveBeenLastCalledWith('Asha raised a hand');
    (globalThis as any).__push({ ...EMPTY_CLASS, handsOpen: true, qaOpen: true, hands: [hand('a', 'Asha', 1)], questions: [q('1', 2)] });
    expect(peek()!.textContent).toContain('? 1');
    expect(announce).toHaveBeenLastCalledWith('New question');
    expect(peek()!.getAttribute('aria-label')).toBe('Class tools: 1 hand raised, 1 new question');
    peek()!.click();
    expect(host.hidden).toBe(false);
    expect(peek()!.hidden).toBe(true);
    ui.stop();
    expect(wrap.querySelector('.class-peek')).toBeNull();
    wrap.remove();
  });

  it('stays visible after Hide while something is running, even with zero counts', () => {
    const { ui, peek, hide, wrap } = setup();
    (globalThis as any).__push({ ...EMPTY_CLASS, qaOpen: true });
    hide();
    expect(peek()!.hidden).toBe(false);
    (globalThis as any).__push(EMPTY_CLASS);
    expect(peek()!.hidden).toBe(true);
    ui.stop();
    wrap.remove();
  });

  it('does not announce what was already there when the dock was hidden, and is absent for students', () => {
    const { ui, announce, hide, peek, wrap } = setup();
    (globalThis as any).__push({ ...EMPTY_CLASS, handsOpen: true, hands: [hand('a', 'Asha', 1)] });
    hide();
    (globalThis as any).__push({ ...EMPTY_CLASS, handsOpen: true, hands: [hand('a', 'Asha', 1)] });
    expect(announce).not.toHaveBeenCalled();
    ui.setMode('student', true);
    expect(peek()?.hidden ?? true).toBe(true);
    ui.stop();
    wrap.remove();
  });
});
