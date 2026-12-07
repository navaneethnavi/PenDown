import {
  onDisconnect,
  onValue,
  ref,
  remove,
  serverTimestamp,
  set,
  type Database,
  type OnDisconnect,
} from 'firebase/database';

export type Role = 'teacher' | 'editor' | 'viewer';

export interface PresenceState {
  /** Everyone with the page open. */
  count: number;
  /** How many of them can edit (teacher + editors). */
  editors: number;
  /** False until the first answer from the server (counts are 0 until then). */
  known: boolean;
}

export interface Presence {
  onChange(cb: (s: PresenceState) => void): void;
  state(): PresenceState;
  /** Change this tab's role (e.g. after the teacher signs in or the page is locked). */
  setRole(role: Role): void;
  stop(): void;
}

/**
 * Marks this tab as present on the page (removed by the server when the tab
 * disconnects) and keeps a live count of everyone present (spec §5.3).
 */
export function startPresence(db: Database, pageId: string, clientId: string, role: Role): Presence {
  const all = ref(db, `_v2/${pageId}/presence`);
  const me = ref(db, `_v2/${pageId}/presence/${clientId}`);
  let current: PresenceState = { count: 0, editors: 0, known: false };
  const listeners = new Set<(s: PresenceState) => void>();
  let disc: OnDisconnect | null = null;
  let currentRole = role;
  let connected = false;

  const offConn = onValue(ref(db, '.info/connected'), (s) => {
    connected = s.val() === true;
    if (!connected) return;
    // Register the server-side cleanup first, then announce ourselves (again, after a reconnect).
    disc = onDisconnect(me);
    disc
      .remove()
      .then(() => set(me, { role: currentRole, t: serverTimestamp() }))
      .catch(() => {});
  });

  const offAll = onValue(all, (s) => {
    let count = 0;
    let editors = 0;
    s.forEach((c) => {
      count++;
      const r = c.child('role').val();
      if (r === 'editor' || r === 'teacher') editors++;
    });
    current = { count, editors, known: true };
    for (const cb of listeners) cb(current);
  });

  return {
    onChange(cb) {
      listeners.add(cb);
      cb(current);
    },
    state: () => current,
    setRole(r) {
      if (r === currentRole) return;
      currentRole = r;
      if (connected) void set(me, { role: r, t: serverTimestamp() }).catch(() => {});
    },
    stop() {
      offConn();
      offAll();
      listeners.clear();
      void disc?.cancel().catch(() => {});
      void remove(me).catch(() => {});
    },
  };
}

/** A random id for this browser tab, kept for the tab's lifetime. */
export function clientId(): string {
  const KEY = 'pendown.cid';
  try {
    const existing = sessionStorage.getItem(KEY);
    if (existing) return existing;
  } catch {
    // storage blocked: a fresh id per load is fine
  }
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const id = Array.from(bytes, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('').slice(0, 16);
  try {
    sessionStorage.setItem(KEY, id);
  } catch {
    // ignore
  }
  return id;
}
