import './styles.css';
import './print.css';
import * as Y from 'yjs';
import { db, DB_REST_URL, newPageId } from './firebase';
import { parseHash } from './pageId';
import { rtdbStore } from './sync/rtdbStore';
import type { Snapshot } from './sync/store';
import type { Editor } from '@tiptap/core';
import { YProvider } from './sync/provider';
import { clientId, startPresence, type Presence } from './presence';
import { decidePoll, pollStore } from './sync/pollStore';
import { createEditor } from './editor/editor';
import { copyText } from './editor/clipboard';
import { download, exportFileName, toPlainText } from './export/text';
import { buildHeader } from './ui/header';
import { buildToolbar } from './ui/toolbar';
import { applyScheme } from './ui/theme';
import { onValue, ref, set } from 'firebase/database';
import { accessFor, type Access, type PageMeta } from './page/access';
import { claimPage, setLocked, watchMeta } from './page/meta';
import { hadSession, loadAuth } from './auth/session';
import type { TeacherUser } from './auth/auth';
import { buildTeacherMenu, editErrorMessage } from './ui/teacher';
import { openShareDialog, shareLinks } from './ui/share';
import { enterPresentation } from './ui/present';
import { startFollowing, startLeading } from './follow';

/** Characters Firebase does not allow in a key, plus control characters. */
const BAD_KEY = /[.$#[\]/\u0000-\u001f\u007f]/;
const OFFLINE_GRACE_MS = 2500;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function showProblem(msg: string): void {
  const loading = $('loading');
  loading.textContent = msg;
  loading.className = 'problem';
  loading.hidden = false;
}

async function start(): Promise<void> {
  applyScheme();
  const raw = location.hash.replace(/#/g, '');
  let { pageId, view } = parseHash(location.hash);

  if (!raw) {
    // No page in the link: make a new one, like the old app did.
    pageId = newPageId();
    history.replaceState(null, '', `#${pageId}`);
  }
  if (!pageId || BAD_KEY.test(pageId)) {
    showProblem('This link is not valid. Check the address, or open PenDown without “#…” to start a new page.');
    return;
  }

  document.title = `${pageId} · PenDown`;

  // Very large class on a locked page: poll instead of holding a live connection
  // (optional, off unless switched on in /_config/public/pollFallback).
  const pollCheck = await decidePoll(DB_REST_URL, pageId, hadSession());
  const polling = pollCheck.poll;
  const store = polling ? pollStore(DB_REST_URL, pageId) : rtdbStore(db, pageId);
  const cid = clientId();

  // Old Firepad page? Convert it once (the converter is loaded only when needed).
  let snapshot: Snapshot | null | undefined;
  try {
    snapshot = await store.getSnapshot();
    if (!snapshot && !(await store.hasUpdates())) {
      const { migrateIfNeeded } = await import('./migrate/migrate');
      const kind = await migrateIfNeeded(store, cid);
      if (kind === 'migrated' || kind === 'waited') snapshot = undefined; // let the provider read the new one
    }
  } catch (e) {
    console.error(e);
    showProblem('This page could not be opened. Please check your connection and reload.');
    return;
  }

  // Who may edit: page owner/lock (from the database) + who is signed in + ?view.
  let meta: PageMeta = pollCheck.meta;
  let user: TeacherUser | null = null;
  let follow = false;
  let access: Access = accessFor(meta, null, view);

  // In large-class mode this tab opens no live connection at all, so it is not counted.
  const presence: Presence = polling
    ? { onChange: () => {}, state: () => ({ count: 0, editors: 0, known: true }), setRole: () => {}, stop: () => {} }
    : startPresence(db, pageId, cid, access.role);
  const doc = new Y.Doc();
  const banner = $('banner');
  let editor: Editor | null = null;
  const provider = new YProvider(doc, store, {
    snapshot,
    // The teacher compacts; otherwise only a tab known to be the only editor.
    canCompact: () => access.isOwner || (access.editable && presence.state().known && presence.state().editors <= 1),
    onError: (e) => {
      console.error('PenDown: an edit was refused by the server', e);
      editor?.setEditable(false);
      banner.textContent = editErrorMessage(access, meta);
      banner.hidden = false;
    },
  });
  try {
    await provider.ready;
  } catch (e) {
    console.error(e);
    showProblem('This page could not be opened. Please check your connection and reload.');
    return;
  }

  // New pages are not written until someone types (the placeholder invites a title).
  editor = createEditor({ el: $('editor'), doc, editable: access.editable });
  $('loading').hidden = true;
  if (access.editable && editor.isEmpty) editor.commands.focus('start');

  const header = buildHeader($('top'), $('status'), {
    copyAll: () => copyText(toPlainText(editor.getJSON())),
    exportTxt: () => download(exportFileName(pageId, 'txt'), toPlainText(editor.getJSON()), 'text/plain'),
    exportMd: async () => {
      const { toMarkdown } = await import('./export/markdown');
      download(exportFileName(pageId, 'md'), toMarkdown(editor.getJSON()), 'text/markdown');
    },
    print: () => window.print(),
  });
  if (polling) header.setCount('80+');
  else presence.onChange((s) => header.setCount(s.count));

  const bar = $('toolbar');
  buildToolbar(bar, editor);
  keepToolbarAboveKeyboard(bar);
  const notice = $('notice');
  const NOTICES: Record<Access['hint'], string> = {
    '': '',
    'view-link': '',
    locked: 'This page is locked by the teacher — view only.',
    'locked-sign-in': 'This page is locked by the teacher — view only. Teacher? Sign in from the ⋯ menu to edit.',
  };

  // Sign-in is loaded only when needed (tap "Teacher sign-in", or signed in last time).
  let auth: typeof import('./auth/auth') | null = null;
  const ensureAuth = async () => {
    if (!auth) {
      auth = await loadAuth();
      auth.watchUser((u) => {
        user = u;
        refresh();
      });
    }
    return auth;
  };

  const menu = buildTeacherMenu(header.moreSlot, {
    share: () => void openShareDialog(shareLinks(location, pageId), meta.locked),
    present: () => enterPresentation(),
    signIn: async () => {
      try {
        await (await ensureAuth()).signIn();
      } catch (e) {
        const code = (e as { code?: string })?.code ?? '';
        header.announce(auth ? auth.signInErrorMessage(code) : 'Sign-in could not load. Check the connection.');
      }
    },
    signOut: async () => {
      await (await ensureAuth()).signOut();
      header.announce('Signed out');
    },
    copyId: async () => {
      if (!user) return;
      await copyText(user.uid).then(
        () => header.announce('Your ID is copied'),
        () => header.announce('Copy failed'),
      );
    },
    claim: async () => {
      if (!user) return;
      await claimPage(db, pageId, user.uid).catch(() => header.announce('Could not claim this page'));
    },
    setLocked: async (v) => {
      await setLocked(db, pageId, v).then(
        () => header.announce(v ? 'Page locked: only you can edit' : 'Page unlocked'),
        () => header.announce('Could not change the lock'),
      );
    },
    setFollow: async (v) => {
      await set(ref(db, `_v2/${pageId}/live/follow`), v).catch(() => header.announce('Could not change follow mode'));
    },
  });

  // Follow mode: the owner's tabs lead (while it is on); everyone else's tabs follow.
  const editorEl = $('editor').querySelector<HTMLElement>('.pd-editor') ?? $('editor');
  const pid: string = pageId;
  const resumeBtn = document.createElement('button');
  resumeBtn.type = 'button';
  resumeBtn.className = 'follow-resume no-print';
  resumeBtn.textContent = 'Follow teacher';
  resumeBtn.hidden = true;
  document.body.append(resumeBtn);
  let stopLeading: (() => void) | null = null;
  let following: ReturnType<typeof startFollowing> | null = null;
  resumeBtn.addEventListener('click', () => following?.resume());

  function updateFollow(): void {
    if (polling) return; // follow mode needs a live connection
    if (access.isOwner) {
      following?.stop();
      following = null;
      if (follow && !stopLeading) stopLeading = startLeading(db, pid, editorEl);
      if (!follow && stopLeading) {
        stopLeading();
        stopLeading = null;
      }
    } else {
      stopLeading?.();
      stopLeading = null;
      following ??= startFollowing(db, pid, editorEl, { showResume: (v) => (resumeBtn.hidden = !v) });
    }
  }

  function refresh(): void {
    if (!editor) return;
    access = accessFor(meta, user?.uid ?? null, view);
    editor.setEditable(access.editable);
    bar.hidden = !access.editable;
    document.body.classList.toggle('view-mode', !access.editable);
    presence.setRole(access.role);
    notice.textContent = NOTICES[access.hint];
    notice.hidden = !notice.textContent;
    menu.update({ user, meta, access, follow });
    updateFollow();
  }

  if (!polling) {
    watchMeta(db, pageId, (m) => {
      meta = m;
      refresh();
    });
    onValue(ref(db, `_v2/${pageId}/live/follow`), (s) => {
      follow = s.val() === true;
      refresh();
    });
  }
  if (hadSession()) void ensureAuth().catch(() => {});
  refresh();

  // Offline banner (after a short grace period, so a normal page load doesn't flash it).
  let offlineTimer: ReturnType<typeof setTimeout> | undefined;
  store.onConnected((online) => {
    clearTimeout(offlineTimer);
    if (online) banner.hidden = true;
    else
      offlineTimer = setTimeout(() => {
        banner.textContent = view ? 'Offline — reconnecting…' : 'Offline — your changes will sync when you reconnect.';
        banner.hidden = false;
      }, OFFLINE_GRACE_MS);
  });

  window.addEventListener('hashchange', () => location.reload());
  // Send anything not yet sent when the tab is hidden or closed. If the browser later restores
  // this page from its back/forward cache, the live connection is gone: reload to reconnect.
  window.addEventListener('pagehide', () => provider.flush());
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
}

/**
 * iPad/iPhone: when the on-screen keyboard is open, Safari scrolls the page
 * under a fixed layout, so move the sticky toolbar to the top of what is visible.
 */
function keepToolbarAboveKeyboard(bar: HTMLElement): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const place = () => {
    const offset = Math.max(0, vv.offsetTop);
    bar.style.transform = offset ? `translateY(${offset}px)` : '';
  };
  vv.addEventListener('resize', place);
  vv.addEventListener('scroll', place);
}

void start();
