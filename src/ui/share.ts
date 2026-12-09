import { copyText } from '../editor/clipboard';

export interface ShareLinks {
  /** Read-only student link (…#page?view). */
  view: string;
  /** Normal link (…#page). */
  edit: string;
}

export function shareLinks(location: { origin: string; pathname: string }, pageId: string): ShareLinks {
  const base = `${location.origin}${location.pathname}#${pageId}`;
  return { view: `${base}?view`, edit: base };
}

/** QR code of a link as a GIF data URL (library loaded only when sharing). */
async function qrDataUrl(text: string): Promise<string> {
  const { default: qrcode } = await import('qrcode-generator');
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createDataURL(6, 8);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function linkRow(label: string, url: string, note: string): HTMLElement {
  const row = el('div', 'share-row');
  const heading = el('p', 'share-label', label);
  const value = el('output', 'share-url', url);
  const copy = el('button', 'share-copy', 'Copy');
  copy.type = 'button';
  copy.setAttribute('aria-label', `Copy ${label.toLowerCase()}`);
  copy.addEventListener('click', () => {
    copyText(url).then(
      () => (copy.textContent = 'Copied'),
      () => (copy.textContent = 'Copy failed'),
    );
    setTimeout(() => (copy.textContent = 'Copy'), 1500);
  });
  row.append(heading, value, copy);
  if (note) row.append(el('p', 'share-note', note));
  return row;
}

export interface ShareOpts {
  locked: boolean;
  /** Given only to the page's host: locks the page from the share window. */
  lock?: () => Promise<void>;
}

const LOCK_NOTE = {
  locked: 'Locked: view only for everyone but the host.',
  lockedByMe: 'Locked: view only for everyone but you.',
  unlocked: 'Not locked: anyone with this page can still edit it.',
  failed: 'Could not lock the page. Try again.',
};

/**
 * Opens the "Share this page" window: the QR code of the audience (view-only) link first,
 * a note on whether the page is locked (with Lock page for the host), and the links
 * themselves only after "Show links". `?view` only hides the editing tools; the lock is
 * what stops edits, so an unlocked page says so.
 */
export async function openShareDialog(links: ShareLinks, opts: ShareOpts): Promise<HTMLDialogElement> {
  document.querySelector('dialog.share')?.remove();

  const dialog = el('dialog', 'share no-print');
  dialog.setAttribute('aria-labelledby', 'share-title');
  const title = el('h2', undefined, 'Share this page');
  title.id = 'share-title';
  const close = el('button', 'close', 'Close');
  close.type = 'button';
  close.addEventListener('click', () => dialog.close());

  const qr = el('img', 'qr');
  qr.alt = 'QR code for the audience link';
  qr.width = 210;
  qr.height = 210;

  const lockRow = el('div', 'share-lock');
  const lockNote = el('p', 'share-lock-note', opts.locked ? LOCK_NOTE.locked : LOCK_NOTE.unlocked);
  lockNote.setAttribute('role', 'status');
  lockRow.append(lockNote);
  const lockFn = opts.lock;
  if (!opts.locked && lockFn) {
    const lockBtn = el('button', 'share-lock-btn', 'Lock page');
    lockBtn.type = 'button';
    lockBtn.addEventListener('click', () => {
      lockBtn.disabled = true;
      lockFn().then(
        () => {
          lockNote.textContent = LOCK_NOTE.lockedByMe;
          lockBtn.remove();
          editNote.textContent = 'Page is locked: only the host can edit.';
        },
        () => {
          lockNote.textContent = LOCK_NOTE.failed;
          lockBtn.disabled = false;
        },
      );
    });
    lockRow.append(lockBtn);
  }

  const editRow = linkRow(
    'Edit link',
    links.edit,
    opts.locked ? 'Page is locked: only the host can edit.' : 'Anyone with this link can edit.',
  );
  const editNote = editRow.querySelector('.share-note') as HTMLElement;
  const linkBox = el('div', 'share-links');
  linkBox.id = 'share-links';
  linkBox.hidden = true;
  linkBox.append(linkRow('Audience link (view only)', links.view, 'The audience can read along but not type.'), editRow);

  const toggle = el('button', 'share-toggle', 'Show links');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'share-links');
  toggle.addEventListener('click', () => {
    linkBox.hidden = !linkBox.hidden;
    toggle.textContent = linkBox.hidden ? 'Show links' : 'Hide links';
    toggle.setAttribute('aria-expanded', String(!linkBox.hidden));
  });

  const buttons = el('div', 'share-buttons');
  buttons.append(toggle, close);

  dialog.append(title, qr, lockRow, linkBox, buttons);
  dialog.addEventListener('close', () => dialog.remove());
  // Tap outside the window to close it.
  dialog.addEventListener('click', (ev) => {
    if (ev.target === dialog) dialog.close();
  });
  document.body.append(dialog);

  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  // Some test browsers lack dialog.close(): keep the Close button working there too.
  if (typeof dialog.close !== 'function') {
    dialog.close = () => dialog.remove();
  }

  try {
    qr.src = await qrDataUrl(links.view);
  } catch {
    qr.remove(); // links still work without the picture
  }
  return dialog;
}
