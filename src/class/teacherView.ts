/** Teacher class dock: pure DOM, actions injected. Inputs stay stable across update(). */
import {
  EMPTY_CLASS,
  checkPollDraft,
  formatClock,
  pollCounts,
  remainingMs,
  type ClassState,
} from './model';
import { button, el, type ClassView } from './studentView';

export interface TeacherActions {
  startPoll(q: string, opts: string[]): Promise<void>;
  closePoll(): Promise<void>;
  clearPoll(): Promise<void>;
  setHandsOpen(v: boolean): Promise<void>;
  clearHands(): Promise<void>;
  setQaOpen(v: boolean): Promise<void>;
  markQuestion(id: string, state: 'answered' | 'hidden' | null): Promise<void>;
  startTimer(minutes: number): Promise<void>;
  stopTimer(): Promise<void>;
  lock(): Promise<void>;
  hide(): void;
}

const SAVE_ERROR = 'Could not save — check the connection';
const MAX_OPTS = 6;
const MIN_OPTS = 2;

export function buildTeacherView(
  host: HTMLElement,
  actions: TeacherActions,
  ctx: { announce(msg: string): void },
): ClassView {
  let state: ClassState = EMPTY_CLASS;
  let locked = false;
  let serverNow = Date.now();
  let destroyed = false;
  let pending = false;
  let composing = false;
  let hiddenOpen = false;

  host.replaceChildren();
  host.classList.add('class-dock', 'class-teacher');
  host.hidden = false;

  const body = el('div', 'class-body');
  host.append(body);

  /** Run an action once at a time; buttons stay disabled only while it is pending. */
  function run(fn: () => Promise<void>, onOk?: () => void): void {
    if (pending) return;
    pending = true;
    applyPending();
    let p: Promise<void>;
    try {
      p = fn();
    } catch (e) {
      p = Promise.reject(e);
    }
    p.then(
      () => {
        pending = false;
        if (destroyed) return;
        onOk?.();
        applyPending();
      },
      () => {
        pending = false;
        if (destroyed) return;
        ctx.announce(SAVE_ERROR);
        applyPending();
      },
    );
  }
  function applyPending(): void {
    for (const b of host.querySelectorAll('button')) {
      if (!b.classList.contains('class-hide')) b.disabled = pending;
    }
    labelOpts();
  }
  const act = (b: HTMLButtonElement, fn: () => Promise<void>, onOk?: () => void) =>
    b.addEventListener('click', () => run(fn, onOk));
  const err = () => {
    const p = el('p', 'class-error');
    p.setAttribute('role', 'alert');
    return p;
  };

  // Unlocked
  const lockSec = el('section', 'class-sec class-lock');
  lockSec.append(el('p', 'class-note', 'Lock the page to use class tools — students can answer only on a locked page.'));
  const lockBtn = button('Lock page', 'class-btn');
  act(lockBtn, () => actions.lock());
  lockSec.append(lockBtn);

  // Poll: persistent form + rebuilt live view
  const pollSec = el('section', 'class-sec class-poll');
  pollSec.append(el('h3', 'class-h', 'Poll'));
  const pollForm = el('div', 'poll-form');
  const qField = el('input', 'poll-q-input');
  qField.type = 'text';
  qField.maxLength = 200;
  qField.placeholder = 'Question';
  qField.setAttribute('aria-label', 'Poll question');
  qField.autocomplete = 'off';
  const optBox = el('div', 'poll-opt-fields');
  const optFields: HTMLInputElement[] = [];
  function addOptField(): void {
    const i = el('input', 'poll-opt-input');
    i.type = 'text';
    i.maxLength = 80;
    i.autocomplete = 'off';
    optFields.push(i);
    optBox.append(i);
    labelOpts();
  }
  function labelOpts(): void {
    optFields.forEach((f, n) => {
      f.placeholder = `Option ${n + 1}`;
      f.setAttribute('aria-label', `Option ${n + 1}`);
    });
    addOpt.disabled = pending || optFields.length >= MAX_OPTS;
    delOpt.disabled = pending || optFields.length <= MIN_OPTS;
  }
  const addOpt = button('+ option', 'class-btn');
  addOpt.addEventListener('click', () => {
    if (optFields.length < MAX_OPTS) addOptField();
  });
  const delOpt = button('−', 'class-btn');
  delOpt.setAttribute('aria-label', 'Remove last option');
  delOpt.addEventListener('click', () => {
    if (optFields.length > MIN_OPTS) {
      optFields.pop()!.remove();
      labelOpts();
    }
  });
  const startPollBtn = button('Start poll', 'class-btn');
  const cancelPollBtn = button('Cancel', 'class-btn');
  cancelPollBtn.addEventListener('click', () => {
    composing = false;
    pollErr.textContent = '';
    renderPoll();
  });
  const pollErr = err();
  const formRow = el('div', 'class-row');
  formRow.append(addOpt, delOpt, startPollBtn, cancelPollBtn);
  pollForm.append(qField, optBox, formRow);
  const pollLive = el('div', 'poll-live');
  pollSec.append(pollForm, pollLive, pollErr);
  addOptField();
  addOptField();

  function resetForm(): void {
    qField.value = '';
    while (optFields.length > MIN_OPTS) optFields.pop()!.remove();
    for (const f of optFields) f.value = '';
    labelOpts();
  }

  startPollBtn.addEventListener('click', () => {
    if (pending) return;
    pollErr.textContent = '';
    const r = checkPollDraft(qField.value, optFields.map((f) => f.value));
    if (!r.ok) {
      pollErr.textContent = r.error;
      return;
    }
    run(
      () => actions.startPoll(r.q, r.opts),
      () => {
        resetForm();
        composing = false;
        renderPoll();
      },
    );
  });

  function renderPoll(): void {
    const p = state.poll;
    if (!p) composing = false;
    const showForm = !p || composing;
    pollForm.hidden = !showForm;
    cancelPollBtn.hidden = !p;
    pollLive.replaceChildren();
    pollLive.hidden = showForm;
    if (p && !showForm) {
      const counts = pollCounts(state);
      const total = counts.reduce((n, c) => n + c.count, 0);
      pollLive.append(el('h4', 'class-h poll-q', p.q));
      const ul = el('ul', 'poll-opts');
      for (const c of counts) {
        const li = el('li', 'poll-opt');
        li.append(el('span', 'poll-text', `${c.text}: ${c.count}`));
        const bar = el('div', 'poll-bar');
        const fill = el('div', 'poll-fill');
        fill.style.width = `${total ? Math.round((c.count / total) * 100) : 0}%`;
        bar.append(fill);
        li.append(bar);
        ul.append(li);
      }
      pollLive.append(ul, el('p', 'class-note', `Total: ${total}`));
      const row = el('div', 'class-row');
      if (p.open) {
        const close = button('Close poll', 'class-btn');
        act(close, () => actions.closePoll());
        row.append(close);
      } else {
        const fresh = button('New poll', 'class-btn');
        fresh.addEventListener('click', () => {
          resetForm();
          pollErr.textContent = '';
          composing = true;
          renderPoll();
        });
        const remove = button('Remove poll', 'class-btn');
        act(remove, () => actions.clearPoll());
        row.append(fresh, remove);
      }
      pollLive.append(row);
    }
    labelOpts();
  }

  // Hands
  const handSec = el('section', 'class-sec class-hand');
  handSec.append(el('h3', 'class-h', 'Hands'));
  const handBox = el('div');
  handSec.append(handBox);
  function renderHands(): void {
    handBox.replaceChildren();
    const toggle = button('Hands on', 'class-btn');
    toggle.setAttribute('aria-pressed', String(state.handsOpen));
    act(toggle, () => actions.setHandsOpen(!state.handsOpen));
    handBox.append(toggle);
    if (state.hands.length) {
      const ol = el('ol', 'hand-list');
      for (const h of state.hands) ol.append(el('li', 'hand-li', h.name));
      handBox.append(ol);
      const clear = button('Clear hands', 'class-btn');
      act(clear, () => actions.clearHands());
      handBox.append(clear);
    }
  }

  // Questions
  const qaSec = el('section', 'class-sec class-qa');
  qaSec.append(el('h3', 'class-h', 'Questions'));
  const qaBox = el('div');
  qaSec.append(qaBox);
  function renderQa(): void {
    qaBox.replaceChildren();
    const toggle = button('Questions on', 'class-btn');
    toggle.setAttribute('aria-pressed', String(state.qaOpen));
    act(toggle, () => actions.setQaOpen(!state.qaOpen));
    qaBox.append(toggle);
    const shown = state.questions.filter((q) => q.state !== 'hidden');
    const hidden = state.questions.filter((q) => q.state === 'hidden');
    const ul = el('ul', 'qa-list');
    for (const q of shown) {
      const li = el('li', 'qa-item');
      li.append(el('span', 'qa-text', q.q));
      const done = button('Answered', 'class-btn');
      done.setAttribute('aria-pressed', String(q.state === 'answered'));
      act(done, () => actions.markQuestion(q.id, q.state === 'answered' ? null : 'answered'));
      const hide = button('Hide', 'class-btn');
      act(hide, () => actions.markQuestion(q.id, 'hidden'));
      li.append(done, hide);
      ul.append(li);
    }
    qaBox.append(ul);
    if (hidden.length) {
      const d = el('details', 'qa-hidden');
      d.open = hiddenOpen;
      d.addEventListener('toggle', () => (hiddenOpen = d.open));
      d.append(el('summary', undefined, `Hidden (${hidden.length})`));
      const hul = el('ul', 'qa-list');
      for (const q of hidden) {
        const li = el('li', 'qa-item');
        li.append(el('span', 'qa-text', q.q));
        const un = button('Unhide', 'class-btn');
        act(un, () => actions.markQuestion(q.id, null));
        li.append(un);
        hul.append(li);
      }
      d.append(hul);
      qaBox.append(d);
    }
  }

  // Timer: persistent minutes field, rebuilt running view
  const timerSec = el('section', 'class-sec class-timer-sec');
  timerSec.append(el('h3', 'class-h', 'Timer'));
  const mins = el('input', 'timer-mins');
  mins.type = 'number';
  mins.min = '1';
  mins.max = '180';
  mins.step = '1';
  mins.value = '5';
  mins.setAttribute('aria-label', 'Timer minutes');
  const startTimerBtn = button('Start', 'class-btn');
  const timerErr = err();
  const timerRow = el('div', 'class-row');
  timerRow.append(mins, startTimerBtn);
  const timerRun = el('div', 'timer-run');
  const timerClock = el('span', 'class-timer');
  const timerNote = el('span', 'class-timer-note');
  const stopBtn = button('Stop', 'class-btn');
  act(stopBtn, () => actions.stopTimer());
  timerRun.append(timerClock, timerNote, stopBtn);
  timerSec.append(timerRow, timerErr, timerRun);
  startTimerBtn.addEventListener('click', () => {
    if (pending) return;
    timerErr.textContent = '';
    const n = Number(mins.value);
    if (mins.value.trim() === '' || !Number.isInteger(n) || n < 1 || n > 180) {
      timerErr.textContent = 'Enter whole minutes from 1 to 180.';
      return;
    }
    run(() => actions.startTimer(n));
  });
  function renderTimer(): void {
    const t = state.timer;
    timerRun.hidden = !t;
    if (!t) return;
    const left = remainingMs(t, serverNow);
    timerClock.textContent = formatClock(left);
    timerClock.classList.toggle('done', left <= 0);
    timerNote.textContent = left <= 0 ? "Time's up" : '';
  }

  const hideBtn = button('Hide', 'class-btn class-hide');
  hideBtn.addEventListener('click', () => actions.hide());
  const foot = el('div', 'class-row');
  foot.append(hideBtn);

  body.append(lockSec, pollSec, handSec, qaSec, timerSec, foot);

  function render(): void {
    lockSec.hidden = locked;
    for (const s of [pollSec, handSec, qaSec, timerSec]) s.hidden = !locked;
    if (locked) {
      renderPoll();
      renderHands();
      renderQa();
      renderTimer();
    }
    applyPending();
  }
  render();

  return {
    update(s, pageLocked) {
      if (destroyed) return;
      state = s;
      locked = pageLocked;
      render();
    },
    tick(now) {
      if (destroyed) return;
      serverNow = now;
      if (locked) renderTimer();
    },
    destroy() {
      destroyed = true;
      host.replaceChildren();
      host.classList.remove('class-dock', 'class-teacher');
    },
  };
}
