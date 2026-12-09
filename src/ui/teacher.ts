import type { TeacherUser } from '../auth/auth';
import type { Access, PageMeta } from '../page/access';

/**
 * The "⋯" menu in the header: Share and Present for everyone; teacher
 * sign-in, claim, lock and follow mode for the teacher. All text is set with
 * textContent (names come from the Google account).
 */

export interface TeacherMenuState {
  user: TeacherUser | null;
  meta: PageMeta;
  access: Access;
  /** Follow mode is on for this page (/_v2/<id>/live/follow). */
  follow: boolean;
}

export interface TeacherMenuActions {
  share(): void;
  present(): void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  copyId(): Promise<void>;
  claim(): Promise<void>;
  setLocked(v: boolean): Promise<void>;
  setFollow(v: boolean): Promise<void>;
  classTools(): void;
}

/** Message shown when the server refuses one of this tab's edits. */
export function editErrorMessage(access: Access, meta: PageMeta): string {
  if (!access.editable || meta.locked) return 'This page was just locked by the host. Your last change was not saved.';
  return 'Your last change could not be saved (it may be too large). Copy your recent text somewhere safe, then reload the page.';
}

export function buildTeacherMenu(host: HTMLElement, actions: TeacherMenuActions): { update(s: TeacherMenuState): void } {
  const details = document.createElement('details');
  details.className = 'more';
  const summary = document.createElement('summary');
  summary.textContent = '⋯';
  summary.title = 'More';
  summary.setAttribute('aria-label', 'More');
  const menu = document.createElement('div');
  menu.className = 'menu';
  details.append(summary, menu);
  host.append(details);

  let state: TeacherMenuState | null = null;

  const close = () => (details.open = false);
  document.addEventListener('click', (ev) => {
    if (details.open && !details.contains(ev.target as Node)) close();
  });
  details.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && details.open) {
      close();
      summary.focus();
    }
  });

  const button = (text: string, run: () => void, pressed?: boolean) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', () => {
      close();
      run();
    });
    menu.append(b);
  };
  const note = (text: string) => {
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = text;
    menu.append(p);
  };
  const separator = () => {
    const hr = document.createElement('hr');
    menu.append(hr);
  };

  /** Small credit line, always last in the menu. */
  const credit = () => {
    separator();
    const p = document.createElement('p');
    p.className = 'credit';
    const a = document.createElement('a');
    a.href = 'https://github.com/navaneethnavi';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = 'Navi';
    p.append('Made by ', a);
    menu.append(p);
  };

  function render(): void {
    menu.replaceChildren();
    items();
    credit();
  }

  function items(): void {
    button('Share…', () => actions.share());
    button('Present', () => actions.present());
    separator();
    const s = state;
    if (!s || !s.user) {
      button('Host sign-in', () => void actions.signIn());
      return;
    }
    if (!s.user.isTeacher) {
      note(`Signed in as ${s.user.name} — not a host account.`);
      button('Copy my ID', () => void actions.copyId());
    } else if (s.meta.owner === null) {
      button('Claim this page', () => void actions.claim());
    } else if (s.access.isOwner) {
      button('Lock page', () => void actions.setLocked(!s.meta.locked), s.meta.locked);
      button('Audience follows me', () => void actions.setFollow(!s.follow), s.follow);
      button('Live tools…', () => actions.classTools());
    } else {
      note('Owned by another host.');
    }
    button('Sign out', () => void actions.signOut());
  }

  render();
  return {
    update(s) {
      state = s;
      render();
    },
  };
}
