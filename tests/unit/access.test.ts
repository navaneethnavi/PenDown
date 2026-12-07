import { describe, expect, it } from 'vitest';
import { accessFor, type PageMeta } from '../../src/page/access';

const open: PageMeta = { owner: null, locked: false };
const ownedOpen: PageMeta = { owner: 'T', locked: false };
const locked: PageMeta = { owner: 'T', locked: true };

describe('accessFor', () => {
  it('unlocked page, anyone edits', () => {
    expect(accessFor(open, null, false)).toEqual({ editable: true, isOwner: false, role: 'editor', hint: '' });
    expect(accessFor(ownedOpen, null, false)).toEqual({ editable: true, isOwner: false, role: 'editor', hint: '' });
  });

  it('view link is read-only', () => {
    expect(accessFor(open, null, true)).toEqual({ editable: false, isOwner: false, role: 'viewer', hint: 'view-link' });
  });

  it('locked page, student read-only', () => {
    expect(accessFor(locked, null, false)).toEqual({ editable: false, isOwner: false, role: 'viewer', hint: 'locked-sign-in' });
    expect(accessFor(locked, 'S', false)).toEqual({ editable: false, isOwner: false, role: 'viewer', hint: 'locked' });
    expect(accessFor(locked, 'S', true).hint).toBe('locked');
  });

  it('owner edits own locked page', () => {
    expect(accessFor(locked, 'T', false)).toEqual({ editable: true, isOwner: true, role: 'teacher', hint: '' });
  });

  it('owner signed out sees locked-sign-in', () => {
    expect(accessFor(locked, null, false).hint).toBe('locked-sign-in');
  });

  it("owner's own ?view tab is read-only but keeps role teacher", () => {
    expect(accessFor(locked, 'T', true)).toEqual({ editable: false, isOwner: true, role: 'teacher', hint: '' });
  });

  it('signed-in non-owner on unlocked page is editor', () => {
    expect(accessFor(ownedOpen, 'S', false)).toEqual({ editable: true, isOwner: false, role: 'editor', hint: '' });
  });
});
