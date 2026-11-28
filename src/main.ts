import './styles.css';
import './print.css';
import * as Y from 'yjs';
import { db, newPageId } from './firebase';
import { parseHash } from './pageId';
import { rtdbStore } from './sync/rtdbStore';
import type { Snapshot } from './sync/store';
import type { Editor } from '@tiptap/core';
import { YProvider } from './sync/provider';
import { clientId, startPresence } from './presence';
import { createEditor } from './editor/editor';
import { copyText } from './editor/clipboard';
import { download, exportFileName, toPlainText } from './export/text';
import { buildHeader } from './ui/header';
import { buildToolbar } from './ui/toolbar';
import { applyScheme } from './ui/theme';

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
  if (view) document.body.classList.add('view-mode');

  const store = rtdbStore(db, pageId);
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

  const presence = startPresence(db, pageId, cid, view ? 'viewer' : 'editor');
  const doc = new Y.Doc();
  const banner = $('banner');
  let editor: Editor | null = null;
  const provider = new YProvider(doc, store, {
    snapshot,
    // Compact only when this tab is known to be the only editor (Phase 2: or the teacher).
    canCompact: () => !view && presence.state().known && presence.state().editors <= 1,
    onError: (e) => {
      console.error('PenDown: an edit was refused by the server', e);
      editor?.setEditable(false);
      banner.textContent = 'Your last change could not be saved (it may be too large). Copy your recent text somewhere safe, then reload the page.';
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
  editor = createEditor({ el: $('editor'), doc, editable: !view });
  $('loading').hidden = true;
  if (!view && editor.isEmpty) editor.commands.focus('start');

  const header = buildHeader($('top'), $('status'), {
    copyAll: () => copyText(toPlainText(editor.getJSON())),
    exportTxt: () => download(exportFileName(pageId, 'txt'), toPlainText(editor.getJSON()), 'text/plain'),
    exportMd: async () => {
      const { toMarkdown } = await import('./export/markdown');
      download(exportFileName(pageId, 'md'), toMarkdown(editor.getJSON()), 'text/markdown');
    },
    print: () => window.print(),
  });
  presence.onChange((s) => header.setCount(s.count));

  if (!view) {
    const bar = $('toolbar');
    buildToolbar(bar, editor);
    bar.hidden = false;
    keepToolbarAboveKeyboard(bar);
  }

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
