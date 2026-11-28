import {
  get,
  limitToFirst,
  onChildAdded,
  onValue,
  orderByKey,
  push,
  query,
  ref,
  remove,
  runTransaction,
  serverTimestamp,
  set,
  startAt,
  type Database,
} from 'firebase/database';
import type { LegacyPage, PageStore, Snapshot, UpdateRec } from './store';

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
      await p; // resolves when the server accepts it (later, if offline); rejects if refused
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

    async hasUpdates() {
      return (await get(query(ref(db, `${base}/updates`), orderByKey(), limitToFirst(1)))).exists();
    },

    async getLegacy(): Promise<LegacyPage | null> {
      // Old Firepad data lives at /<pageId>; v2 only ever reads it.
      const [cp, hist] = await Promise.all([get(ref(db, `${pageId}/checkpoint`)), get(ref(db, `${pageId}/history`))]);
      if (!cp.exists() && !hist.exists()) return null;
      return { checkpoint: cp.val() ?? undefined, history: hist.val() ?? undefined };
    },

    async tryLock(clientId) {
      const mine = `firepad-pending:${clientId}`;
      const res = await runTransaction(ref(db, `${base}/meta/migratedFrom`), (cur) => (cur === null ? mine : undefined));
      return res.committed && res.snapshot.val() === mine;
    },

    async getLock() {
      return (await get(ref(db, `${base}/meta/migratedFrom`))).val() ?? null;
    },

    async clearLock() {
      await remove(ref(db, `${base}/meta/migratedFrom`));
    },

    async finishMigration() {
      await set(ref(db, `${base}/meta/migratedFrom`), 'firepad');
      await set(ref(db, `${base}/meta/created`), serverTimestamp()).catch(() => {}); // write-once; fine if it exists
    },
  };
}
