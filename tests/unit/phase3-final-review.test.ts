/** Fixes from the Phase 3 final review: stable buttons, refusals after destroy, timer end. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_CLASS, type ClassState } from '../../src/class/model';
import { buildTeacherView, type TeacherActions } from '../../src/class/teacherView';
import {
  buildStudentView,
  refusedMessage,
  type StudentActions,
  type StudentCtx,
} from '../../src/class/studentView';

const st = (over: Partial<ClassState>): ClassState => ({ ...EMPTY_CLASS, ...over });
const poll = (open = true) => ({
  id: 'p1', q: 'Best?', open,
  opts: [{ key: 'a' as const, text: 'Red' }, { key: 'b' as const, text: 'Blue' }],
});
const flush = () => new Promise((r) => setTimeout(r, 0));

let host: HTMLElement;
let announce: ReturnType<typeof vi.fn>;
const btnIn = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const btn = (label: string) => btnIn(host, label);

beforeEach(() => {
  host = document.createElement('div');
  document.body.replaceChildren(host);
  announce = vi.fn();
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('teacher view keeps buttons stable across live updates', () => {
  let actions: { [K in keyof TeacherActions]: ReturnType<typeof vi.fn> };
  const make = () =>
    buildTeacherView(host, actions as unknown as TeacherActions, { announce: (m) => announce(m) });
  beforeEach(() => {
    actions = {
      startPoll: vi.fn(async () => {}), closePoll: vi.fn(async () => {}), clearPoll: vi.fn(async () => {}),
      setHandsOpen: vi.fn(async () => {}), clearHands: vi.fn(async () => {}),
      setQaOpen: vi.fn(async () => {}), markQuestion: vi.fn(async () => {}),
      startTimer: vi.fn(async () => {}), stopTimer: vi.fn(async () => {}),
      lock: vi.fn(async () => {}), hide: vi.fn(),
    };
  });

  it('Close poll survives new votes and new hands, keeps focus, still works', () => {
    const v = make();
    v.update(st({ poll: poll(), votes: { x: 'a' } }), true);
    const close = btn('Close poll');
    close.focus();
    v.update(st({ poll: poll(), votes: { x: 'a', y: 'b', z: 'b' } }), true);
    v.update(st({ poll: poll(), votes: { x: 'a', y: 'b', z: 'b' }, handsOpen: true, hands: [{ sid: '1', name: 'Amy', t: 1 }] }), true);
    expect(close.isConnected).toBe(true);
    expect(document.activeElement).toBe(close);
    const live = host.querySelector('.poll-live')!.textContent!;
    expect(live).toContain('Blue: 2');
    expect(live).toContain('Total: 3');
    expect((host.querySelectorAll('.poll-fill')[1] as HTMLElement).style.width).toBe('67%');
    close.click();
    expect(actions.closePoll).toHaveBeenCalledTimes(1);
  });

  it('rebuilds the poll view when the poll closes', () => {
    const v = make();
    v.update(st({ poll: poll() }), true);
    v.update(st({ poll: poll(false) }), true);
    expect(btn('Close poll')).toBeUndefined();
    expect(btn('Remove poll')).toBeDefined();
  });

  it('hands toggle and Clear hands survive a new hand', () => {
    const v = make();
    v.update(st({ handsOpen: true, hands: [{ sid: '1', name: 'Zed', t: 1 }] }), true);
    const toggle = btn('Hands on');
    const clear = btn('Clear hands');
    clear.focus();
    v.update(st({ handsOpen: true, hands: [{ sid: '1', name: 'Zed', t: 1 }, { sid: '2', name: 'Amy', t: 2 }] }), true);
    expect(toggle.isConnected).toBe(true);
    expect(clear.isConnected).toBe(true);
    expect(document.activeElement).toBe(clear);
    expect([...host.querySelectorAll('.hand-li')].map((l) => l.textContent)).toEqual(['Zed', 'Amy']);
    clear.click();
    expect(actions.clearHands).toHaveBeenCalled();
    v.update(st({ handsOpen: true }), true);
    expect(clear.hidden).toBe(true);
  });

  it("a question's Hide and Answered survive new votes, new hands and an answered mark", async () => {
    const v = make();
    const q1 = { id: 'q1', q: 'one', by: 's', t: 1, state: '' as const };
    v.update(st({ qaOpen: true, questions: [q1] }), true);
    const item = host.querySelector('.qa-item')!;
    const hide = btnIn(item, 'Hide');
    const done = btnIn(item, 'Answered');
    hide.focus();
    v.update(st({ qaOpen: true, questions: [q1], poll: poll(), votes: { x: 'a' }, handsOpen: true, hands: [{ sid: '1', name: 'A', t: 1 }] }), true);
    v.update(st({ qaOpen: true, questions: [{ ...q1, state: 'answered' }], poll: poll(), votes: { x: 'a', y: 'a' } }), true);
    expect(hide.isConnected).toBe(true);
    expect(done.isConnected).toBe(true);
    expect(document.activeElement).toBe(hide);
    expect(done.getAttribute('aria-pressed')).toBe('true');
    done.click(); // reads the current state: answered -> unmark
    await flush();
    expect(actions.markQuestion).toHaveBeenCalledWith('q1', null);
    hide.click();
    await flush();
    expect(actions.markQuestion).toHaveBeenCalledWith('q1', 'hidden');
  });

  it('announces a save error even when the dock was destroyed before the write failed', async () => {
    let reject!: (e: Error) => void;
    actions.closePoll.mockReturnValueOnce(new Promise<void>((_, r) => (reject = r)));
    const v = make();
    v.update(st({ poll: poll() }), true);
    btn('Close poll').click();
    v.destroy();
    reject(new Error('no'));
    await flush();
    expect(announce).toHaveBeenCalledWith('Could not save — check the connection');
  });
});

describe('student view keeps buttons stable and still reports refusals', () => {
  const SID = 's-me';
  let actions: { [K in keyof StudentActions]: ReturnType<typeof vi.fn> };
  let saved = '';
  const make = () => {
    const ctx: StudentCtx = {
      sid: SID, display: false, savedName: () => saved, saveName: (n) => (saved = n),
      announce: (m) => announce(m), now: () => 1_000_000,
    };
    return buildStudentView(host, actions as unknown as StudentActions, ctx);
  };
  beforeEach(() => {
    saved = '';
    actions = {
      vote: vi.fn().mockResolvedValue(undefined),
      raiseHand: vi.fn().mockResolvedValue(undefined),
      lowerHand: vi.fn().mockResolvedValue(undefined),
      ask: vi.fn().mockResolvedValue(undefined),
    };
  });

  it('an option button survives other votes and my own vote, keeps focus, still votes', () => {
    const v = make();
    v.update(st({ poll: poll() }), true);
    const red = btn('Red');
    red.focus();
    v.update(st({ poll: poll(), votes: { x: 'b' } }), true);
    v.update(st({ poll: poll(), votes: { x: 'b', y: 'b' }, handsOpen: true, hands: [{ sid: 'y', name: 'Y', t: 1 }] }), true);
    expect(red.isConnected).toBe(true);
    expect(document.activeElement).toBe(red);
    expect(host.querySelectorAll('.poll-bar').length).toBe(0);
    v.update(st({ poll: poll(), votes: { x: 'b', y: 'b', [SID]: 'a' } }), true);
    expect(red.isConnected).toBe(true);
    expect(red.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelectorAll('.poll-bar').length).toBe(2);
    expect([...host.querySelectorAll('.poll-count')].map((c) => c.textContent)).toEqual(['1', '2']);
    red.click();
    expect(actions.vote).toHaveBeenCalledWith('a');
  });

  it('a new poll rebuilds the options', () => {
    const v = make();
    v.update(st({ poll: poll() }), true);
    const red = btn('Red');
    v.update(st({ poll: { ...poll(), id: 'p2', opts: [{ key: 'a', text: 'Yes' }, { key: 'b', text: 'No' }] } }), true);
    expect(red.isConnected).toBe(false);
    expect(btn('Yes')).toBeDefined();
  });

  const pending = () => {
    let reject!: (e: Error) => void;
    const p = new Promise<void>((_, r) => (reject = r));
    return { p, reject: (e = new Error('PERMISSION_DENIED')) => reject(e) };
  };

  it('vote refused after destroy still announces', async () => {
    const w = pending();
    actions.vote.mockReturnValueOnce(w.p);
    const v = make();
    v.update(st({ poll: poll() }), true);
    btn('Red').click();
    v.destroy();
    w.reject();
    await flush();
    expect(announce).toHaveBeenCalledWith(refusedMessage('vote'));
  });

  it('hand refused after destroy still announces', async () => {
    saved = 'Asha';
    const w = pending();
    actions.raiseHand.mockReturnValueOnce(w.p);
    const v = make();
    v.update(st({ handsOpen: true }), true);
    btn('Raise hand').click();
    v.destroy();
    w.reject();
    await flush();
    expect(announce).toHaveBeenCalledWith(refusedMessage('hand'));
  });

  it('question refused after destroy still announces', async () => {
    const w = pending();
    actions.ask.mockReturnValueOnce(w.p);
    const v = make();
    v.update(st({ qaOpen: true }), true);
    (host.querySelector('textarea') as HTMLTextAreaElement).value = 'Why?';
    btn('Ask').click();
    v.destroy();
    w.reject();
    await flush();
    expect(announce).toHaveBeenCalledWith(refusedMessage('ask'));
  });
});
