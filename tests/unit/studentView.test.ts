import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_CLASS, type ClassState } from '../../src/class/model';
import {
  ASK_COOLDOWN_MS,
  buildStudentView,
  refusedMessage,
  type StudentActions,
  type StudentCtx,
} from '../../src/class/studentView';

const SID = 's-me';
let host: HTMLElement;
let now = 1_000_000;
let saved = '';
let announce: ReturnType<typeof vi.fn>;
let actions: { [K in keyof StudentActions]: ReturnType<typeof vi.fn> };

const poll = (open = true) => ({
  id: 'p1', q: 'Best colour?', open,
  opts: [{ key: 'a' as const, text: 'Red' }, { key: 'b' as const, text: 'Blue' }],
});
const st = (over: Partial<ClassState>): ClassState => ({ ...EMPTY_CLASS, ...over });

function make(display = false) {
  const ctx: StudentCtx = {
    sid: SID, display, savedName: () => saved, saveName: (n) => (saved = n), announce: (m) => announce(m), now: () => now,
  };
  return buildStudentView(host, actions as unknown as StudentActions, ctx);
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const btn = (label: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(label)) as HTMLButtonElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  now = 1_000_000;
  saved = '';
  announce = vi.fn();
  actions = {
    vote: vi.fn().mockResolvedValue(undefined),
    raiseHand: vi.fn().mockResolvedValue(undefined),
    lowerHand: vi.fn().mockResolvedValue(undefined),
    ask: vi.fn().mockResolvedValue(undefined),
  };
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('student dock', () => {
  it('is hidden when nothing is active', () => {
    make().update(EMPTY_CLASS, true);
    expect(host.hidden).toBe(true);
  });
  it('is hidden when the page is not locked, even with an active poll', () => {
    make().update(st({ poll: poll() }), false);
    expect(host.hidden).toBe(true);
  });
  it('open poll shows option buttons and no bars; voting calls the action', async () => {
    const v = make();
    v.update(st({ poll: poll() }), true);
    expect(host.hidden).toBe(false);
    expect(host.textContent).toContain('Best colour?');
    expect(host.querySelectorAll('.poll-bar').length).toBe(0);
    btn('Blue').click();
    expect(actions.vote).toHaveBeenCalledWith('b');
    await flush();
  });
  it('after voting, the chosen option is pressed and bars show', () => {
    const v = make();
    v.update(st({ poll: poll(), votes: { [SID]: 'b', x: 'a' } }), true);
    expect(btn('Blue').getAttribute('aria-pressed')).toBe('true');
    expect(btn('Red').getAttribute('aria-pressed')).toBe('false');
    expect(host.querySelectorAll('.poll-bar').length).toBe(2);
  });
  it('closed poll shows bars, disabled buttons and a note', () => {
    make().update(st({ poll: poll(false) }), true);
    expect(host.querySelectorAll('.poll-bar').length).toBe(2);
    expect(btn('Red').disabled).toBe(true);
    expect(host.textContent).toContain('Poll closed');
  });
  it('display mode has no buttons or textareas, and bars are always visible', () => {
    make(true).update(st({ poll: poll(), handsOpen: true, qaOpen: true, timer: { start: now, ms: 60000 } }), true);
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelector('textarea')).toBeNull();
    expect(host.querySelector('input')).toBeNull();
    expect(host.querySelectorAll('.poll-bar').length).toBe(2);
  });
  it('refused vote announces the closed message and re-enables', async () => {
    actions.vote.mockRejectedValue(new Error('PERMISSION_DENIED'));
    make().update(st({ poll: poll() }), true);
    btn('Red').click();
    expect(btn('Red').disabled).toBe(true);
    await flush();
    expect(announce).toHaveBeenCalledWith(refusedMessage('vote'));
    expect(refusedMessage('vote')).toBe('The teacher has closed this — your answer was not sent.');
    expect(btn('Red').disabled).toBe(false);
  });
});

describe('hand', () => {
  const open = st({ handsOpen: true });
  it('asks for a name first, validates, then raises and saves the name', async () => {
    make().update(open, true);
    const name = host.querySelector('input.hand-name') as HTMLInputElement;
    expect(name).not.toBeNull();
    btn('Raise hand').click();
    expect(host.textContent).toContain('Type your name.');
    expect(actions.raiseHand).not.toHaveBeenCalled();
    name.value = '  Asha ';
    btn('Raise hand').click();
    expect(actions.raiseHand).toHaveBeenCalledWith('Asha');
    await flush();
    expect(saved).toBe('Asha');
  });
  it('rejects an over-long name without calling the action', () => {
    make().update(open, true);
    (host.querySelector('input.hand-name') as HTMLInputElement).value = 'x'.repeat(41);
    btn('Raise hand').click();
    expect(host.textContent).toContain('Too long');
    expect(actions.raiseHand).not.toHaveBeenCalled();
  });
  it('uses the saved name directly and toggles to Lower hand', async () => {
    saved = 'Asha';
    const v = make();
    v.update(open, true);
    expect((host.querySelector('input.hand-name') as HTMLInputElement).hidden).toBe(true);
    btn('Raise hand').click();
    expect(actions.raiseHand).toHaveBeenCalledWith('Asha');
    await flush();
    v.update(st({ handsOpen: true, hands: [{ sid: SID, name: 'Asha', t: 1 }] }), true);
    expect(btn('Lower hand').getAttribute('aria-pressed')).toBe('true');
    btn('Lower hand').click();
    expect(actions.lowerHand).toHaveBeenCalled();
    await flush();
  });
  it('refused raise announces and re-enables', async () => {
    saved = 'Asha';
    actions.raiseHand.mockRejectedValue(new Error('x'));
    make().update(open, true);
    btn('Raise hand').click();
    await flush();
    expect(announce).toHaveBeenCalledWith(refusedMessage('hand'));
    expect(btn('Raise hand').disabled).toBe(false);
  });
});

describe('questions', () => {
  const qa = (questions: ClassState['questions'] = []) => st({ qaOpen: true, questions });
  it('trims, sends, then enforces the cooldown from ctx.now()', async () => {
    const v = make();
    v.update(qa(), true);
    const ta = host.querySelector('textarea') as HTMLTextAreaElement;
    expect(ta.getAttribute('maxlength')).toBe('280');
    ta.value = '  Why?  ';
    btn('Ask').click();
    expect(actions.ask).toHaveBeenCalledWith('Why?');
    expect(btn('Ask').disabled).toBe(true);
    await flush();
    expect(btn('Wait').textContent).toBe('Wait 30 s');
    expect(btn('Wait').disabled).toBe(true);
    expect(ASK_COOLDOWN_MS).toBe(30000);
    now += 29500;
    v.tick(0);
    expect(btn('Wait').textContent).toBe('Wait 1 s');
    now += 500;
    v.tick(0);
    expect(btn('Ask').disabled).toBe(false);
    expect(btn('Ask').textContent).toBe('Ask');
  });
  it('shows an inline error for empty or over-long text and sends nothing', () => {
    make().update(qa(), true);
    const ta = host.querySelector('textarea') as HTMLTextAreaElement;
    ta.value = '   ';
    btn('Ask').click();
    expect(host.textContent).toContain('Write a question.');
    ta.value = 'x'.repeat(281);
    btn('Ask').click();
    expect(host.textContent).toContain('Too long');
    expect(actions.ask).not.toHaveBeenCalled();
  });
  it('refused ask announces, keeps the text, and re-enables', async () => {
    actions.ask.mockRejectedValue(new Error('x'));
    make().update(qa(), true);
    const ta = host.querySelector('textarea') as HTMLTextAreaElement;
    ta.value = 'Why?';
    btn('Ask').click();
    await flush();
    expect(announce).toHaveBeenCalledWith('Your question was not sent. Please wait a little and try again.');
    expect(ta.value).toBe('Why?');
    expect(btn('Ask').disabled).toBe(false);
  });
  it('renders markup as text, marks own and answered, skips hidden', () => {
    make().update(
      qa([
        { id: '1', q: '<img src=x onerror=alert(1)>', by: 'other', t: 1, state: '' },
        { id: '2', q: 'Mine', by: SID, t: 2, state: 'answered' },
        { id: '3', q: 'Secret', by: 'o', t: 3, state: 'hidden' },
      ]),
      true,
    );
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(host.textContent).toContain('You');
    expect(host.textContent).toContain('Answered');
    expect(host.textContent).not.toContain('Secret');
  });
  it('keeps typed text and the same textarea across updates', () => {
    const v = make();
    v.update(qa(), true);
    const ta = host.querySelector('textarea') as HTMLTextAreaElement;
    ta.value = 'half typed';
    v.update(qa([{ id: '1', q: 'New', by: 'o', t: 1, state: '' }]), true);
    expect(host.querySelector('textarea')).toBe(ta);
    expect(ta.value).toBe('half typed');
  });
});

describe('timer', () => {
  it("shows the remaining time from the server clock, then Time's up", () => {
    const v = make();
    v.update(st({ timer: { start: 10_000, ms: 300_000 } }), true);
    v.tick(10_000 + 55_000);
    expect(host.querySelector('.class-timer')?.textContent).toBe('4:05');
    v.tick(10_000 + 300_000);
    expect(host.querySelector('.class-timer')?.textContent).toContain('0:00');
    expect(host.textContent).toContain("Time's up");
    expect(host.querySelector('.class-timer')?.classList.contains('done')).toBe(true);
    v.tick(10_000 + 999_999);
    expect(host.querySelector('.class-timer')?.textContent).toContain('0:00');
  });
});

describe('destroy', () => {
  it('empties and hides the host', () => {
    const v = make();
    v.update(st({ poll: poll() }), true);
    v.destroy();
    expect(host.childElementCount).toBe(0);
    expect(host.hidden).toBe(true);
  });
});
