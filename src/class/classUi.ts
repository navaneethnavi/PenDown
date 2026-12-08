/** Classroom tools wiring (lazy chunk): one live watcher, one view per mode. */
import type { Database } from 'firebase/database';
import * as classDb from './classDb';
import { EMPTY_CLASS, isActive, remainingMs, type ClassState } from './model';
import type { ClassMode } from './mode';
import { saveName, savedName, studentId } from './studentId';
import { buildStudentView, ASK_COOLDOWN_MS, type ClassView } from './studentView';
import { buildTeacherView } from './teacherView';

export interface ClassUi {
  setMode(mode: ClassMode, pageLocked: boolean): void;
  showTeacher(): void;
  stop(): void;
}

export const ACTION_TIMEOUT_MS = 10000;

/** Realtime Database writes never settle while offline: give up so the views show their error. */
export function withTimeout<T>(p: Promise<T>, ms = ACTION_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * The teacher dock shows when asked for, or while anything is running on a locked page
 * (leftover class data on an unlocked page does not pop it up).
 */
export function teacherVisible(
  requested: boolean,
  state: ClassState,
  pageLocked: boolean,
  hiddenByUser = false,
): boolean {
  if (hiddenByUser) return false;
  return requested || (pageLocked && isActive(state));
}

export function startClassUi(
  db: Database,
  pageId: string,
  host: HTMLElement,
  opts: { announce(msg: string): void; lock(): Promise<void> },
): ClassUi {
  let state: ClassState = EMPTY_CLASS;
  let offset = 0;
  let mode: ClassMode = 'off';
  let pageLocked = false;
  let view: ClassView | null = null;
  let teacherRequested = false;
  let hiddenByUser = false;
  let askUntil = 0;
  let interval: ReturnType<typeof setInterval> | undefined;
  let stopped = false;

  const serverNow = () => Date.now() + offset;
  const w = <T>(p: Promise<T>) => withTimeout(p);

  /** `now` is the server time the caller just showed, so the stop check matches the display. */
  function needsTick(now = serverNow()): boolean {
    if (!view) return false;
    if (Date.now() < askUntil) return true;
    return state.timer !== null && remainingMs(state.timer, now) > 0;
  }

  function syncInterval(): void {
    if (needsTick() && interval === undefined) {
      interval = setInterval(() => {
        const now = serverNow(); // read once: tick and stop check must agree, or it can stop at 0:01
        view?.tick(now);
        if (!needsTick(now)) {
          clearInterval(interval);
          interval = undefined;
        }
      }, 1000);
    } else if (!needsTick() && interval !== undefined) {
      clearInterval(interval);
      interval = undefined;
    }
  }

  function paint(): void {
    if (!view) return;
    if (mode === 'teacher') host.hidden = !teacherVisible(teacherRequested, state, pageLocked, hiddenByUser);
    view.update(state, pageLocked);
    if (mode === 'teacher') host.hidden = !teacherVisible(teacherRequested, state, pageLocked, hiddenByUser);
    view.tick(serverNow());
    syncInterval();
  }

  function destroyView(): void {
    view?.destroy();
    view = null;
    host.replaceChildren();
    host.hidden = true;
    syncInterval();
  }

  function build(): void {
    if (mode === 'student' || mode === 'display') {
      const sid = studentId();
      view = buildStudentView(
        host,
        {
          vote: (o) => w(classDb.vote(db, pageId, sid, state.poll?.id ?? '', o)),
          raiseHand: (name) => w(classDb.raiseHand(db, pageId, sid, name)),
          lowerHand: () => w(classDb.lowerHand(db, pageId, sid)),
          ask: (text) =>
            w(classDb.askQuestion(db, pageId, sid, text)).then(() => {
              askUntil = Date.now() + ASK_COOLDOWN_MS + 1000;
              syncInterval();
            }),
        },
        {
          sid,
          display: mode === 'display',
          savedName,
          saveName,
          announce: opts.announce,
          now: () => Date.now(),
        },
      );
    } else if (mode === 'teacher') {
      view = buildTeacherView(
        host,
        {
          startPoll: (q, o) => w(classDb.startPoll(db, pageId, q, o)),
          closePoll: () => w(classDb.closePoll(db, pageId)),
          clearPoll: () => w(classDb.clearPoll(db, pageId)),
          setHandsOpen: (v) => w(classDb.setHandsOpen(db, pageId, v)),
          clearHands: () => w(classDb.clearHands(db, pageId)),
          setQaOpen: (v) => w(classDb.setQaOpen(db, pageId, v)),
          markQuestion: (id, s) => w(classDb.markQuestion(db, pageId, id, s)),
          startTimer: (m) => w(classDb.startTimer(db, pageId, m)),
          stopTimer: () => w(classDb.stopTimer(db, pageId)),
          lock: () => w(opts.lock()),
          hide: () => {
            teacherRequested = false;
            hiddenByUser = true;
            host.hidden = true;
          },
        },
        { announce: opts.announce },
      );
    }
    paint();
  }

  const offWatch = classDb.watchClass(db, pageId, (s) => {
    state = s;
    paint();
  });
  const offOffset = classDb.watchServerOffset(db, (o) => {
    offset = o;
    paint();
  });

  return {
    setMode(next, locked) {
      if (stopped) return;
      pageLocked = locked;
      if (next !== mode) {
        destroyView();
        teacherRequested = false;
        hiddenByUser = false;
        mode = next;
        if (mode !== 'off') build();
      } else {
        paint();
      }
    },
    showTeacher() {
      if (stopped || mode !== 'teacher') return;
      teacherRequested = true;
      hiddenByUser = false;
      paint();
    },
    stop() {
      stopped = true;
      offWatch();
      offOffset();
      destroyView();
    },
  };
}
