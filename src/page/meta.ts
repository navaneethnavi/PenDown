import { onValue, ref, set, type Database } from 'firebase/database';
import type { PageMeta } from './access';

/** Live owner/lock state of a page (/_v2/<pageId>/meta). */
export function watchMeta(db: Database, pageId: string, cb: (m: PageMeta) => void): () => void {
  return onValue(ref(db, `_v2/${pageId}/meta`), (s) => {
    const v = s.val() ?? {};
    cb({ owner: typeof v.owner === 'string' ? v.owner : null, locked: v.locked === true });
  });
}

/** Make the signed-in teacher this page's owner (the rules allow it only for a teacher, only if unowned). */
export function claimPage(db: Database, pageId: string, uid: string): Promise<void> {
  return set(ref(db, `_v2/${pageId}/meta/owner`), uid);
}

/** Lock or unlock the page (owner only). */
export function setLocked(db: Database, pageId: string, locked: boolean): Promise<void> {
  return set(ref(db, `_v2/${pageId}/meta/locked`), locked);
}
