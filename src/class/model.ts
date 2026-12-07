/** Pure classroom data model: parsing /_v2/<page>/class and input checks. */

export type OptKey = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';
export interface PollState { id: string; q: string; opts: { key: OptKey; text: string }[]; open: boolean }
export interface Hand { sid: string; name: string; t: number }
export interface Question { id: string; q: string; by: string; t: number; state: '' | 'answered' | 'hidden' }
export interface TimerState { start: number; ms: number }
export interface ClassState {
  poll: PollState | null;
  votes: Record<string, OptKey>; // sid -> option, only votes for poll.id
  handsOpen: boolean;
  hands: Hand[]; // arrival order
  qaOpen: boolean;
  questions: Question[]; // arrival order
  timer: TimerState | null;
}

export const EMPTY_CLASS: ClassState = {
  poll: null, votes: {}, handsOpen: false, hands: [], qaOpen: false, questions: [], timer: null,
};

const KEYS: OptKey[] = ['a', 'b', 'c', 'd', 'e', 'f'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isKey = (v: unknown): v is OptKey => typeof v === 'string' && (KEYS as string[]).includes(v);
const byTime = (a: { t: number }, b: { t: number }, ka: string, kb: string) =>
  a.t - b.t || (ka < kb ? -1 : ka > kb ? 1 : 0);

function parsePoll(raw: unknown): PollState | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || typeof raw.q !== 'string' || !isObj(raw.opts)) return null;
  const opts: PollState['opts'] = [];
  for (const key of KEYS) {
    const text = raw.opts[key];
    if (typeof text === 'string') opts.push({ key, text });
  }
  if (opts.length === 0) return null;
  return { id: raw.id, q: raw.q, opts, open: raw.open === true };
}

export function parseClass(raw: unknown): ClassState {
  if (!isObj(raw)) return EMPTY_CLASS;
  const poll = parsePoll(raw.poll);

  const votes: Record<string, OptKey> = {};
  if (poll && isObj(raw.votes)) {
    for (const [sid, v] of Object.entries(raw.votes)) {
      if (isObj(v) && v.p === poll.id && isKey(v.o) && poll.opts.some((o) => o.key === v.o)) votes[sid] = v.o;
    }
  }

  const hands: Hand[] = [];
  let handsOpen = false;
  if (isObj(raw.hands)) {
    handsOpen = raw.hands.open === true;
    if (isObj(raw.hands.list)) {
      for (const [sid, h] of Object.entries(raw.hands.list)) {
        if (isObj(h) && typeof h.n === 'string' && typeof h.t === 'number') hands.push({ sid, name: h.n, t: h.t });
      }
    }
  }
  hands.sort((a, b) => byTime(a, b, a.sid, b.sid));

  const questions: Question[] = [];
  let qaOpen = false;
  if (isObj(raw.qa)) {
    qaOpen = raw.qa.open === true;
    if (isObj(raw.qa.items)) {
      for (const [id, it] of Object.entries(raw.qa.items)) {
        if (isObj(it) && typeof it.q === 'string' && typeof it.by === 'string' && typeof it.t === 'number') {
          const state = it.state === 'answered' || it.state === 'hidden' ? it.state : '';
          questions.push({ id, q: it.q, by: it.by, t: it.t, state });
        }
      }
    }
  }
  questions.sort((a, b) => byTime(a, b, a.id, b.id));

  let timer: TimerState | null = null;
  if (isObj(raw.timer) && typeof raw.timer.start === 'number' && typeof raw.timer.ms === 'number') {
    timer = { start: raw.timer.start, ms: raw.timer.ms };
  }

  return { poll, votes, handsOpen, hands, qaOpen, questions, timer };
}

export function pollCounts(s: ClassState): { key: OptKey; text: string; count: number }[] {
  if (!s.poll) return [];
  const voted = Object.values(s.votes);
  return s.poll.opts.map((o) => ({ key: o.key, text: o.text, count: voted.filter((k) => k === o.key).length }));
}

export function isActive(s: ClassState): boolean {
  return s.poll !== null || s.timer !== null || s.handsOpen || s.qaOpen;
}

type Fail = { ok: false; error: string };
const tooLong = (n: number): Fail => ({ ok: false, error: `Too long (max ${n} characters).` });

export function checkPollDraft(q: string, opts: string[]): { ok: true; q: string; opts: string[] } | Fail {
  const question = q.trim();
  if (!question) return { ok: false, error: 'Write a question.' };
  if (question.length > 200) return tooLong(200);
  const cleaned = opts.map((o) => o.trim()).filter((o) => o !== '');
  if (cleaned.length < 2) return { ok: false, error: 'Add at least two options.' };
  if (cleaned.length > 6) return { ok: false, error: 'Up to six options.' };
  if (cleaned.some((o) => o.length > 80)) return tooLong(80);
  return { ok: true, q: question, opts: cleaned };
}

export function checkQuestion(text: string): { ok: true; q: string } | Fail {
  const q = text.trim();
  if (!q) return { ok: false, error: 'Write a question.' };
  if (q.length > 280) return tooLong(280);
  return { ok: true, q };
}

export function checkName(text: string): { ok: true; name: string } | Fail {
  const name = text.trim();
  if (!name) return { ok: false, error: 'Type your name.' };
  if (name.length > 40) return tooLong(40);
  return { ok: true, name };
}

export function remainingMs(t: TimerState, serverNow: number): number {
  return Math.max(0, t.start + t.ms - serverNow);
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
