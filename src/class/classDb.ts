/** The only module that reads or writes /_v2/<page>/class. */
import {
  type Database, onDisconnect, onValue, push, ref, remove, serverTimestamp, set, update,
} from 'firebase/database';
import { checkPollDraft, parseClass, type ClassState, type OptKey } from './model';

const classRef = (db: Database, pageId: string, sub = '') => ref(db, `_v2/${pageId}/class${sub}`);

export function watchClass(db: Database, pageId: string, cb: (s: ClassState) => void): () => void {
  return onValue(classRef(db, pageId), (snap) => cb(parseClass(snap.val())));
}

export function watchServerOffset(db: Database, cb: (offsetMs: number) => void): () => void {
  return onValue(ref(db, '.info/serverTimeOffset'), (snap) => {
    const v = snap.val();
    cb(typeof v === 'number' ? v : 0);
  });
}

export async function startPoll(db: Database, pageId: string, q: string, opts: string[]): Promise<void> {
  const draft = checkPollDraft(q, opts);
  if (!draft.ok) throw new Error(draft.error);
  const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
  const options: Record<string, string> = {};
  draft.opts.forEach((text, i) => (options[keys[i]] = text));
  const id = push(ref(db, '_v2')).key;
  await update(classRef(db, pageId), {
    poll: { id, q: draft.q, opts: options, open: true, t: serverTimestamp() },
    votes: null,
  });
}

export function closePoll(db: Database, pageId: string): Promise<void> {
  return set(classRef(db, pageId, '/poll/open'), false);
}

export function clearPoll(db: Database, pageId: string): Promise<void> {
  return update(classRef(db, pageId), { poll: null, votes: null });
}

export function vote(db: Database, pageId: string, sid: string, pollId: string, o: OptKey): Promise<void> {
  return set(classRef(db, pageId, `/votes/${sid}`), { p: pollId, o });
}

export function setHandsOpen(db: Database, pageId: string, open: boolean): Promise<void> {
  if (open) return set(classRef(db, pageId, '/hands/open'), true);
  return update(classRef(db, pageId, '/hands'), { open: false, list: null });
}

export async function raiseHand(db: Database, pageId: string, sid: string, name: string): Promise<void> {
  const r = classRef(db, pageId, `/hands/list/${sid}`);
  await onDisconnect(r).remove();
  await set(r, { n: name, t: serverTimestamp() });
}

export async function lowerHand(db: Database, pageId: string, sid: string): Promise<void> {
  const r = classRef(db, pageId, `/hands/list/${sid}`);
  await remove(r);
  await onDisconnect(r).cancel();
}

export function clearHands(db: Database, pageId: string): Promise<void> {
  return remove(classRef(db, pageId, '/hands/list'));
}

export function setQaOpen(db: Database, pageId: string, open: boolean): Promise<void> {
  return set(classRef(db, pageId, '/qa/open'), open);
}

export async function askQuestion(db: Database, pageId: string, sid: string, text: string): Promise<void> {
  const qa = classRef(db, pageId, '/qa');
  const qid = push(ref(db, '_v2')).key;
  await update(qa, {
    [`items/${qid}`]: { q: text, by: sid, t: serverTimestamp() },
    [`last/${sid}`]: { t: serverTimestamp(), q: qid },
  });
}

export function markQuestion(db: Database, pageId: string, qid: string, state: 'answered' | 'hidden' | null): Promise<void> {
  const r = classRef(db, pageId, `/qa/items/${qid}/state`);
  return state === null ? remove(r) : set(r, state);
}

export async function startTimer(db: Database, pageId: string, minutes: number): Promise<void> {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
    throw new Error('Timer must be a whole number of minutes from 1 to 180.');
  }
  await set(classRef(db, pageId, '/timer'), { start: serverTimestamp(), ms: minutes * 60000 });
}

export function stopTimer(db: Database, pageId: string): Promise<void> {
  return remove(classRef(db, pageId, '/timer'));
}
