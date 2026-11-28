import {
  get,
  onChildAdded,
  onValue,
  orderByKey,
  push,
  query,
  ref,
  serverTimestamp,
  set,
  startAt,
  type Database,
} from 'firebase/database';
import type { PageStore, Snapshot, UpdateRec } from './store';

/** PageStore backed by the Firebase Realtime Database, under /_v2/<pageId>. */
export function rtdbStore(db: Database, pageId: string): PageStore {
  const base = `_v2/${pageId}`;

  return {
    async getSnapshot(): Promise<Snapshot | null> {
      const snap = await get(ref(db, `${base}/snapshot`));
      if (!snap.exists()) return null;
      const v = snap.val();
      return { s: v.s, upTo: v.upTo };
    },

    onUpdates(startAtKey, cb, onInitialLoaded) {
      const r = ref(db, `${base}/updates`);
      const q = startAtKey ? query(r, orderByKey(), startAt(startAtKey)) : query(r, orderByKey());
      const offAdded = onChildAdded(q, (s) => {
        const v = s.val();
        if (s.key && v && typeof v.u === 'string') cb([{ key: s.key, u: v.u } as UpdateRec]);
      });
      // Firebase fires every existing child_added before the first value event on the same query.
      const offValue = onValue(q, () => onInitialLoaded(), { onlyOnce: true });
      return () => {
        offAdded();
        offValue();
      };
    },

    async pushUpdate(u) {
      const p = push(ref(db, `${base}/updates`), { u, t: serverTimestamp() });
      p.catch((e) => console.warn('PenDown: update not saved', e));
      return p.key as string;
    },

    async writeSnapshot(s) {
      await set(ref(db, `${base}/snapshot`), { s: s.s, upTo: s.upTo, t: serverTimestamp() });
    },

    async touchLastEdit() {
      await set(ref(db, `${base}/meta/lastEdit`), serverTimestamp());
    },

    onConnected(cb) {
      return onValue(ref(db, '.info/connected'), (s) => cb(s.val() === true));
    },
  };
}
