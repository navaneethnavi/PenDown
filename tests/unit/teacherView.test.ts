import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_CLASS, type ClassState } from '../../src/class/model';
import { buildTeacherView, type TeacherActions } from '../../src/class/teacherView';

let host: HTMLElement;
let announce: ReturnType<typeof vi.fn>;
let actions: { [K in keyof TeacherActions]: ReturnType<typeof vi.fn> };

const st = (over: Partial<ClassState>): ClassState => ({ ...EMPTY_CLASS, ...over });
const poll = (open = true) => ({
  id: 'p1', q: 'Best?', open,
  opts: [{ key: 'a' as const, text: 'a' }, { key: 'b' as const, text: 'b' }],
});
const flush = () => new Promise((r) => setTimeout(r, 0));
const btns = (label: string) =>
  [...host.querySelectorAll('button')].filter((b) => b.textContent?.startsWith(label)) as HTMLButtonElement[];
const btn = (label: string) => btns(label).find((b) => b.textContent === label)!;
const input = (label: string) => host.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
const opts = () => [...host.querySelectorAll<HTMLInputElement>('.poll-opt-input')];
const type = (e: HTMLInputElement, v: string) => {
  e.value = v;
  e.dispatchEvent(new Event('input', { bubbles: true }));
};
/** Buttons that are not inside a hidden section. */
const visibleButtons = () =>
  [...host.querySelectorAll('button')].filter((b) => !b.closest('[hidden]')).map((b) => b.textContent);

function make() {
  return buildTeacherView(host, actions as unknown as TeacherActions, { announce: (m) => announce(m) });
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.replaceChildren(host);
  announce = vi.fn();
  actions = {
    startPoll: vi.fn(async () => {}), closePoll: vi.fn(async () => {}), clearPoll: vi.fn(async () => {}),
    setHandsOpen: vi.fn(async () => {}), clearHands: vi.fn(async () => {}),
    setQaOpen: vi.fn(async () => {}), markQuestion: vi.fn(async () => {}),
    startTimer: vi.fn(async () => {}), stopTimer: vi.fn(async () => {}),
    lock: vi.fn(async () => {}), hide: vi.fn(),
  };
});

describe('teacher view', () => {
  it('unlocked shows only the lock note, Lock page and Hide', () => {
    const v = make();
    v.update(EMPTY_CLASS, false);
    expect(host.textContent).toContain('Lock the page to use live tools — the audience can answer only on a locked page.');
    expect(visibleButtons()).toEqual(['Lock page', 'Hide']);
    btn('Lock page').click();
    expect(actions.lock).toHaveBeenCalled();
    btn('Hide').click();
    expect(actions.hide).toHaveBeenCalled();
  });

  it('poll form starts with 2 options, + option stops at 6, − stops at 2', () => {
    const v = make();
    v.update(EMPTY_CLASS, true);
    expect(opts()).toHaveLength(2);
    for (let i = 0; i < 8; i++) btn('+ option').click();
    expect(opts()).toHaveLength(6);
    for (let i = 0; i < 8; i++) btn('−').click();
    expect(opts()).toHaveLength(2);
  });

  it('one filled option shows an error and does not start', () => {
    const v = make();
    v.update(EMPTY_CLASS, true);
    type(input('Poll question'), '2+2?');
    type(opts()[0], '4');
    btn('Start poll').click();
    expect(host.textContent).toContain('Add at least two options.');
    expect(actions.startPoll).not.toHaveBeenCalled();
  });

  it('valid form calls startPoll with trimmed values', async () => {
    const v = make();
    v.update(EMPTY_CLASS, true);
    type(input('Poll question'), ' 2+2? ');
    type(opts()[0], ' 3');
    type(opts()[1], '4 ');
    btn('Start poll').click();
    expect(actions.startPoll).toHaveBeenCalledWith('2+2?', ['3', '4']);
    await flush();
    expect(btn('Start poll').disabled).toBe(false);
  });

  it('typed text survives update()', () => {
    const v = make();
    v.update(EMPTY_CLASS, true);
    type(input('Poll question'), 'half typed');
    type(input('Timer minutes'), '12');
    v.update(st({ handsOpen: true }), true);
    expect(input('Poll question').value).toBe('half typed');
    expect(input('Timer minutes').value).toBe('12');
  });

  it('open poll shows counts and total, Close poll', () => {
    const v = make();
    v.update(st({ poll: poll(), votes: { x: 'b', y: 'b' } }), true);
    expect(host.querySelector('.poll-live')!.textContent).toContain('b: 2');
    expect(host.querySelector('.poll-live')!.textContent).toContain('Total: 2');
    btn('Close poll').click();
    expect(actions.closePoll).toHaveBeenCalled();
  });

  it('closed poll offers New poll and Remove poll', () => {
    const v = make();
    v.update(st({ poll: poll(false) }), true);
    btn('Remove poll').click();
    expect(actions.clearPoll).toHaveBeenCalled();
    btn('New poll').click();
    expect(input('Poll question').value).toBe('');
    expect(opts()).toHaveLength(2);
  });

  it('hands list follows state order and toggle follows handsOpen', async () => {
    const v = make();
    v.update(st({ handsOpen: true, hands: [{ sid: '1', name: 'Zed', t: 1 }, { sid: '2', name: 'Amy', t: 2 }] }), true);
    expect([...host.querySelectorAll('.hand-li')].map((l) => l.textContent)).toEqual(['Zed', 'Amy']);
    expect(btn('Hands on').getAttribute('aria-pressed')).toBe('true');
    btn('Hands on').click();
    await flush();
    expect(actions.setHandsOpen).toHaveBeenCalledWith(false);
    btn('Clear hands').click();
    await flush();
    expect(actions.clearHands).toHaveBeenCalled();
    v.update(st({}), true);
    expect(btn('Hands on').getAttribute('aria-pressed')).toBe('false');
  });

  it('questions: Hide, Answered toggle, hidden section with Unhide', async () => {
    const v = make();
    const qs = [
      { id: 'q1', q: 'one', by: 's', t: 1, state: '' as const },
      { id: 'q2', q: 'two', by: 's', t: 2, state: 'hidden' as const },
      { id: 'q3', q: 'three', by: 's', t: 3, state: 'answered' as const },
    ];
    v.update(st({ qaOpen: true, questions: qs }), true);
    expect(btn('Questions on').getAttribute('aria-pressed')).toBe('true');
    expect(host.textContent).toContain('Hidden (1)');
    const hideBtns = [...host.querySelectorAll<HTMLButtonElement>('.qa-item button')].filter(
      (b) => b.textContent === 'Hide',
    );
    hideBtns[0].click();
    await flush();
    expect(actions.markQuestion).toHaveBeenCalledWith('q1', 'hidden');
    const answered = btns('Answered');
    answered[0].click();
    await flush();
    expect(actions.markQuestion).toHaveBeenCalledWith('q1', 'answered');
    expect(answered[1].getAttribute('aria-pressed')).toBe('true');
    answered[1].click();
    await flush();
    expect(actions.markQuestion).toHaveBeenCalledWith('q3', null);
    btn('Unhide').click();
    await flush();
    expect(actions.markQuestion).toHaveBeenCalledWith('q2', null);
    btn('Questions on').click();
    expect(actions.setQaOpen).toHaveBeenCalledWith(false);
  });

  it('timer Start only accepts integers 1..180', () => {
    const v = make();
    v.update(EMPTY_CLASS, true);
    for (const bad of ['0', '181', '2.5', '']) {
      type(input('Timer minutes'), bad);
      btn('Start').click();
      expect(host.textContent).toContain('Enter whole minutes from 1 to 180.');
    }
    expect(actions.startTimer).not.toHaveBeenCalled();
    type(input('Timer minutes'), '5');
    btn('Start').click();
    expect(actions.startTimer).toHaveBeenCalledWith(5);
  });

  it("running timer shows m:ss, ticks, Time's up and Stop", () => {
    const v = make();
    v.update(st({ timer: { start: 1000, ms: 90000 } }), true);
    v.tick(1000);
    expect(host.querySelector('.class-timer')!.textContent).toBe('1:30');
    v.tick(61000);
    expect(host.querySelector('.class-timer')!.textContent).toBe('0:30');
    v.tick(500000);
    expect(host.querySelector('.class-timer')!.textContent).toBe('0:00');
    expect(host.textContent).toContain("Time's up");
    btn('Stop').click();
    expect(actions.stopTimer).toHaveBeenCalled();
  });

  it('rejected action announces and does not stay disabled', async () => {
    actions.closePoll.mockRejectedValueOnce(new Error('no'));
    const v = make();
    v.update(st({ poll: poll() }), true);
    btn('Close poll').click();
    expect(btn('Close poll').disabled).toBe(true);
    await flush();
    expect(announce).toHaveBeenCalledWith('Could not save — check the connection');
    expect(btn('Close poll').disabled).toBe(false);
  });

  it('renders markup as text', () => {
    const v = make();
    v.update(
      st({
        poll: { id: 'p', q: '<img src=x onerror=1>', open: true, opts: [{ key: 'a', text: '<b>x</b>' }] },
        handsOpen: true, hands: [{ sid: '1', name: '<script>1</script>', t: 1 }],
        qaOpen: true, questions: [{ id: 'q', q: '<i>hi</i>', by: 's', t: 1, state: '' }],
      }),
      true,
    );
    expect(host.querySelector('img, script, b, i')).toBeNull();
    expect(host.textContent).toContain('<script>1</script>');
  });

  it('destroy clears the host', () => {
    const v = make();
    v.update(EMPTY_CLASS, true);
    v.destroy();
    expect(host.children).toHaveLength(0);
  });
});
