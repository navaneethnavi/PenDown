/**
 * Who may do what on this page, from the page's owner/lock state and who is
 * signed in. The database rules enforce the same thing; this only decides
 * what the app shows (editable or read-only, which banner).
 */

export interface PageMeta {
  owner: string | null;
  locked: boolean;
}

export interface Access {
  /** The editor may type. */
  editable: boolean;
  /** Signed in as this page's owner. */
  isOwner: boolean;
  /** Role in the "who's here" list. */
  role: 'teacher' | 'editor' | 'viewer';
  /** Which banner to show ('' = none). */
  hint: '' | 'locked' | 'locked-sign-in' | 'view-link';
}

export function accessFor(meta: PageMeta, uid: string | null, viewLink: boolean): Access {
  if (uid !== null && uid === meta.owner) {
    // The teacher's own ?view tab (e.g. on the projector) stays read-only.
    return { editable: !viewLink, isOwner: true, role: 'teacher', hint: '' };
  }
  if (meta.locked) {
    return { editable: false, isOwner: false, role: 'viewer', hint: uid === null ? 'locked-sign-in' : 'locked' };
  }
  if (viewLink) {
    return { editable: false, isOwner: false, role: 'viewer', hint: 'view-link' };
  }
  return { editable: true, isOwner: false, role: 'editor', hint: '' };
}
