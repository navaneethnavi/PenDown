import './styles.css';
import './print.css';
import * as Y from 'yjs';
import { db, newPageId } from './firebase';
import { parseHash } from './pageId';
import { rtdbStore } from './sync/rtdbStore';
import { YProvider } from './sync/provider';
import { clientId, startPresence } from './presence';
import { createEditor } from './editor/editor';
import { YDOC_FIELD } from './editor/extensions';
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
  let kind: 'v2' | 'migrated' | 'waited' | 'new' = 'v2';
  try {
    if (!(await store.getSnapshot()) && !(await store.hasUpdates())) {
      const { migrateIfNeeded } = await import('./migrate/migrate');
      kind = await migrateIfNeeded(store, cid);
    }
  } catch (e) {
    console.error(e);
    showProblem('This page could not be opened. Please check your connection and reload.');
    return;
  }

  const presence = startPresence(db, pageId, cid, view ? 'viewer' : 'editor');
  const doc = new Y.Doc();
  const provider = new YProvider(doc, store, {
    // Compact only when this tab is the only editor (Phase 2: or the teacher).
    canCompact: () => !view && presence.state().editors <= 1,
  });
  await provider.ready;

  const editor = createEditor({ el: $('editor'), doc, editable: !view });
  $('loading').hidden = true;

  if (kind === 'new' && !view && doc.getXmlFragment(YDOC_FIELD).length === 0) {
    editor.commands.setContent('<h1></h1><p></p>');
    editor.commands.focus('start');
  }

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
  const banner = $('banner');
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
  window.addEventListener('pagehide', () => provider.destroy());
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
