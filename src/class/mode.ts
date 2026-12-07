import type { Access, PageMeta } from '../page/access';

export type ClassMode = 'off' | 'student' | 'display' | 'teacher';

/** Which classroom dock (if any) this tab shows. First match wins. */
export function classMode(access: Access, meta: PageMeta, polling: boolean): ClassMode {
  if (polling) return 'off';
  if (access.isOwner && access.editable) return 'teacher';
  if (!meta.locked || meta.owner === null) return 'off';
  if (access.isOwner) return 'display'; // the owner's own ?view / projector tab
  return 'student';
}
