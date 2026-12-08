/** Student class dock (and projector display): pure DOM, actions injected. */
import {
  EMPTY_CLASS,
  checkName,
  checkQuestion,
  formatClock,
  isActive,
  pollCounts,
  remainingMs,
  type ClassState,
  type OptKey,
} from './model';

export interface ClassView {
  update(s: ClassState, pageLocked: boolean): void;
  tick(serverNow: number): void;
  destroy(): void;
}
export interface StudentActions {
  vote(o: OptKey): Promise<void>;
  raiseHand(name: string): Promise<void>;
  lowerHand(): Promise<void>;
  ask(text: string): Promise<void>;
}
export interface StudentCtx {
  sid: string;
  display: boolean;
  savedName(): string;
  saveName(n: string): void;
  announce(msg: string): void;
  now(): number;
}

export const ASK_COOLDOWN_MS = 30000;

export function refusedMessage(action: 'vote' | 'hand' | 'ask'): string {
  return action === 'ask'
    ? 'Your question was not sent. Please wait a little and try again.'
    : 'The teacher has closed this — your answer was not sent.';
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
export function button(label: string, cls?: string): HTMLButtonElement {
  const b = el('button', cls, label);
  b.type = 'button';
  return b;
}

export function buildStudentView(host: HTMLElement, actions: StudentActions, ctx: StudentCtx): ClassView {
  const display = ctx.display;
  let state: ClassState = EMPTY_CLASS;
  let serverNow = ctx.now();
  let destroyed = false;
  let pendingVote = false;
  let pendingHand = false;
  let pendingAsk = false;
  let cooldownUntil = 0;

  host.replaceChildren();
  host.classList.add('class-dock');
  host.classList.toggle('class-display', display);
  host.hidden = true;

  const body = el('div', 'class-body');
  if (!display) {
    const head = button('Class', 'class-head');
    head.setAttribute('aria-expanded', 'true');
    head.addEventListener('click', () => {
      const open = head.getAttribute('aria-expanded') !== 'true';
      head.setAttribute('aria-expanded', String(open));
      body.hidden = !open;
    });
    host.append(head);
  }
  host.append(body);

  // Timer
  const timerSec = el('section', 'class-sec class-timer-sec');
  const timerClock = el('span', 'class-timer');
  const timerNote = el('span', 'class-timer-note');
  timerSec.append(timerClock, timerNote);

  // Poll (elements kept across updates; see renderPoll)
  const pollSec = el('section', 'class-sec class-poll');
  const pollBox = el('div');
  const pollErr = el('p', 'class-error');
  pollErr.setAttribute('role', 'alert');
  pollSec.append(pollBox, pollErr);

  // Hand (persistent name field)
  const handSec = el('section', 'class-sec class-hand');
  const handList = el('p', 'class-hand-list');
  const nameInput = el('input', 'hand-name');
  nameInput.type = 'text';
  nameInput.maxLength = 40;
  nameInput.placeholder = 'Your name';
  nameInput.setAttribute('aria-label', 'Your name');
  nameInput.autocomplete = 'off';
  const handBtn = button('Raise hand', 'hand-toggle');
  const handErr = el('p', 'class-error');
  handErr.setAttribute('role', 'alert');
  handSec.append(handList, nameInput, handBtn, handErr);

  // Questions (persistent textarea)
  const qaSec = el('section', 'class-sec class-qa');
  const qaHead = el('h3', 'class-h', 'Questions');
  const qInput = el('textarea', 'qa-input');
  qInput.maxLength = 280;
  qInput.rows = 2;
  qInput.placeholder = 'Ask a question';
  qInput.setAttribute('aria-label', 'Your question');
  const askBtn = button('Ask', 'qa-ask');
  const qaErr = el('p', 'class-error');
  qaErr.setAttribute('role', 'alert');
  const qaList = el('ul', 'qa-list');
  if (display) qaSec.append(qaHead, qaList);
  else qaSec.append(qaHead, qInput, askBtn, qaErr, qaList);

  if (display) {
    handSec.replaceChildren(handList);
    pollSec.replaceChildren(pollBox);
  }
  body.append(timerSec, pollSec, handSec, qaSec);

  function renderTimer(): void {
    const t = state.timer;
    timerSec.hidden = !t;
    if (!t) return;
    const left = remainingMs(t, serverNow);
    timerClock.textContent = formatClock(left);
    timerClock.classList.toggle('done', left <= 0);
    timerNote.textContent = left <= 0 ? "Time's up" : '';
  }

  /** Always tell the student (even if an unlock destroyed the dock meanwhile); inline text only while alive. */
  function refuse(kind: 'vote' | 'hand' | 'ask', errEl: HTMLElement): void {
    const msg = refusedMessage(kind);
    ctx.announce(msg);
    if (!destroyed) errEl.textContent = msg;
  }

  /**
   * Poll elements stay in place across updates (a button replaced between mousedown and
   * mouseup loses the click); they are rebuilt only when the poll id, text, open state or
   * option set changes.
   */
  interface OptRow { key: OptKey; li: HTMLLIElement; btn?: HTMLButtonElement; bar: HTMLDivElement; fill: HTMLDivElement; count: HTMLSpanElement }
  let pollShape = '';
  let optRows: OptRow[] = [];

  function vote(key: OptKey): void {
    pendingVote = true;
    pollErr.textContent = '';
    renderPoll();
    actions.vote(key).then(
      () => {
        pendingVote = false;
        if (!destroyed) renderPoll();
      },
      () => {
        pendingVote = false;
        refuse('vote', pollErr);
        if (!destroyed) renderPoll();
      },
    );
  }

  function buildPoll(p: NonNullable<ClassState['poll']>): void {
    pollBox.replaceChildren();
    pollBox.append(el('h3', 'class-h poll-q', p.q));
    const ul = el('ul', 'poll-opts');
    optRows = p.opts.map((o) => {
      const li = el('li', 'poll-opt');
      const row: OptRow = { key: o.key, li, bar: el('div', 'poll-bar'), fill: el('div', 'poll-fill'), count: el('span', 'poll-count') };
      row.bar.append(row.fill);
      if (display) {
        li.append(el('span', 'poll-text', o.text));
      } else {
        const b = button(o.text, 'poll-btn');
        b.addEventListener('click', () => vote(o.key));
        row.btn = b;
        li.append(b);
      }
      ul.append(li);
      return row;
    });
    pollBox.append(ul);
    if (!p.open) pollBox.append(el('p', 'class-note', 'Poll closed'));
  }

  function renderPoll(): void {
    const p = state.poll;
    pollSec.hidden = !p;
    if (!p) {
      pollShape = '';
      optRows = [];
      pollBox.replaceChildren();
      return;
    }
    const shape = JSON.stringify([p.id, p.q, p.open, p.opts]);
    if (shape !== pollShape) {
      pollShape = shape;
      buildPoll(p);
    }
    const mine = state.votes[ctx.sid];
    const showBars = display || mine !== undefined || !p.open;
    const counts = pollCounts(state);
    const total = counts.reduce((n, c) => n + c.count, 0);
    optRows.forEach((row, i) => {
      const c = counts[i];
      if (row.btn) {
        row.btn.setAttribute('aria-pressed', String(mine === row.key));
        row.btn.disabled = !p.open || pendingVote;
      }
      row.fill.style.width = `${total ? Math.round((c.count / total) * 100) : 0}%`;
      row.count.textContent = String(c.count);
      if (showBars && !row.bar.isConnected) row.li.append(row.bar, row.count);
      if (!showBars && row.bar.isConnected) {
        row.bar.remove();
        row.count.remove();
      }
    });
  }

  function renderHand(): void {
    handSec.hidden = !state.handsOpen;
    if (display) {
      handList.textContent = state.hands.length
        ? `Hands up: ${state.hands.map((h) => h.name).join(', ')}`
        : 'Hands open';
      return;
    }
    const up = state.hands.some((h) => h.sid === ctx.sid);
    handBtn.textContent = up ? 'Lower hand' : 'Raise hand';
    handBtn.setAttribute('aria-pressed', String(up));
    handBtn.disabled = pendingHand;
    nameInput.hidden = up || ctx.savedName() !== '';
    handList.hidden = true;
  }

  handBtn.addEventListener('click', () => {
    if (pendingHand) return;
    handErr.textContent = '';
    const up = state.hands.some((h) => h.sid === ctx.sid);
    let run: () => Promise<void>;
    if (up) {
      run = () => actions.lowerHand();
    } else {
      const raw = ctx.savedName() !== '' ? ctx.savedName() : nameInput.value;
      const r = checkName(raw);
      if (!r.ok) {
        handErr.textContent = r.error;
        return;
      }
      run = () => actions.raiseHand(r.name).then(() => ctx.saveName(r.name));
    }
    pendingHand = true;
    renderHand();
    run().then(
      () => {
        pendingHand = false;
        if (!destroyed) renderHand();
      },
      () => {
        pendingHand = false;
        refuse('hand', handErr);
        if (!destroyed) renderHand();
      },
    );
  });

  function renderAsk(): void {
    if (display) return;
    const left = cooldownUntil - ctx.now();
    if (left > 0) {
      askBtn.textContent = `Wait ${Math.ceil(left / 1000)} s`;
      askBtn.disabled = true;
    } else {
      askBtn.textContent = 'Ask';
      askBtn.disabled = pendingAsk;
    }
  }

  function renderQa(): void {
    qaSec.hidden = !state.qaOpen;
    qaList.replaceChildren();
    for (const q of state.questions) {
      if (q.state === 'hidden') continue;
      const li = el('li', 'qa-item');
      li.append(el('span', 'qa-text', q.q));
      if (q.by === ctx.sid) li.append(el('span', 'qa-tag qa-you', 'You'));
      if (q.state === 'answered') li.append(el('span', 'qa-tag qa-answered', 'Answered'));
      qaList.append(li);
    }
    renderAsk();
  }

  askBtn.addEventListener('click', () => {
    if (pendingAsk || cooldownUntil - ctx.now() > 0) return;
    qaErr.textContent = '';
    const r = checkQuestion(qInput.value);
    if (!r.ok) {
      qaErr.textContent = r.error;
      return;
    }
    pendingAsk = true;
    renderAsk();
    actions.ask(r.q).then(
      () => {
        pendingAsk = false;
        cooldownUntil = ctx.now() + ASK_COOLDOWN_MS;
        if (destroyed) return;
        qInput.value = '';
        renderAsk();
      },
      () => {
        pendingAsk = false;
        refuse('ask', qaErr);
        if (!destroyed) renderAsk();
      },
    );
  });

  return {
    update(s, pageLocked) {
      if (destroyed) return;
      state = pageLocked ? s : EMPTY_CLASS;
      host.hidden = !isActive(state);
      renderTimer();
      renderPoll();
      renderHand();
      renderQa();
    },
    tick(now) {
      if (destroyed) return;
      serverNow = now;
      renderTimer();
      renderAsk();
    },
    destroy() {
      destroyed = true;
      host.replaceChildren();
      host.hidden = true;
      host.classList.remove('class-dock', 'class-display');
    },
  };
}
