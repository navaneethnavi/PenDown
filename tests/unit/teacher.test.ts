import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTeacherMenu, editErrorMessage, type TeacherMenuActions } from '../../src/ui/teacher';
import { accessFor, type PageMeta } from '../../src/page/access';

const actions = (): TeacherMenuActions => ({
  share: vi.fn(),
  present: vi.fn(),
  signIn: vi.fn(async () => {}),
  signOut: vi.fn(async () => {}),
  copyId: vi.fn(async () => {}),
  claim: vi.fn(async () => {}),
  setLocked: vi.fn(async () => {}),
  setFollow: vi.fn(async () => {}),
  classTools: vi.fn(),
});

const teacher = { uid: 'T', name: 'Teacher', isTeacher: true };
const student = { uid: 'S', name: 'Student', isTeacher: false };
const unowned: PageMeta = { owner: null, locked: false };
const mine: PageMeta = { owner: 'T', locked: false };

let host: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<div id="h"></div>';
  host = document.getElementById('h')!;
});

const items = () => Array.from(host.querySelectorAll('button')).map((b) => b.textContent);

describe('teacher menu', () => {
  it('shows Share and Present to everyone, and Teacher sign-in when signed out', () => {
    const m = buildTeacherMenu(host, actions());
    m.update({ user: null, meta: unowned, access: accessFor(unowned, null, false), follow: false });
    expect(items()).toEqual(expect.arrayContaining(['Share…', 'Present', 'Teacher sign-in']));
  });

  it('offers Copy my ID to a signed-in account that is not a teacher', () => {
    const m = buildTeacherMenu(host, actions());
    m.update({ user: student, meta: unowned, access: accessFor(unowned, 'S', false), follow: false });
    expect(items()).toEqual(expect.arrayContaining(['Copy my ID', 'Sign out']));
    expect(items()).not.toContain('Claim this page');
    expect(host.textContent).toContain('not a teacher account');
  });

  it('offers Claim this page to a teacher on an unowned page', () => {
    const a = actions();
    const m = buildTeacherMenu(host, a);
    m.update({ user: teacher, meta: unowned, access: accessFor(unowned, 'T', false), follow: false });
    const claim = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Claim this page')!;
    claim.click();
    expect(a.claim).toHaveBeenCalled();
  });

  it('Lock page is a toggle that follows the lock state', () => {
    const a = actions();
    const m = buildTeacherMenu(host, a);
    m.update({ user: teacher, meta: mine, access: accessFor(mine, 'T', false), follow: false });
    const lock = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Lock page')!;
    expect(lock().getAttribute('aria-pressed')).toBe('false');
    lock().click();
    expect(a.setLocked).toHaveBeenCalledWith(true);
    const locked = { owner: 'T', locked: true };
    m.update({ user: teacher, meta: locked, access: accessFor(locked, 'T', false), follow: true });
    expect(lock().getAttribute('aria-pressed')).toBe('true');
    const follow = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Students follow me')!;
    expect(follow.getAttribute('aria-pressed')).toBe('true');
  });

  it('tells a teacher when another teacher owns the page', () => {
    const other = { owner: 'X', locked: false };
    const m = buildTeacherMenu(host, actions());
    m.update({ user: teacher, meta: other, access: accessFor(other, 'T', false), follow: false });
    expect(host.textContent).toContain('Owned by another teacher');
    expect(items()).not.toContain('Lock page');
  });
});

describe('editErrorMessage', () => {
  it('locked mid-edit message', () => {
    const locked = { owner: 'T', locked: true };
    expect(editErrorMessage(accessFor(locked, null, false), locked)).toBe(
      'This page was just locked by the teacher. Your last change was not saved.',
    );
  });
  it('keeps the size message otherwise', () => {
    expect(editErrorMessage(accessFor(unowned, null, false), unowned)).toMatch(/could not be saved \(it may be too large\)/);
  });
});

describe('Class tools menu item', () => {
  it('owner sees Class tools… between Students follow me and Sign out', () => {
    const a = actions();
    const m = buildTeacherMenu(host, a);
    m.update({ user: teacher, meta: mine, access: accessFor(mine, 'T', false), follow: false });
    const list = items();
    expect(list.indexOf('Class tools…')).toBe(list.indexOf('Students follow me') + 1);
    expect(list.indexOf('Sign out')).toBe(list.indexOf('Class tools…') + 1);
    Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Class tools…')!.click();
    expect(a.classTools).toHaveBeenCalled();
  });

  it('non-owners do not see it', () => {
    const m = buildTeacherMenu(host, actions());
    m.update({ user: student, meta: mine, access: accessFor(mine, 'S', false), follow: false });
    expect(items()).not.toContain('Class tools…');
    const other = { owner: 'X', locked: false };
    m.update({ user: teacher, meta: other, access: accessFor(other, 'T', false), follow: false });
    expect(items()).not.toContain('Class tools…');
  });
});
