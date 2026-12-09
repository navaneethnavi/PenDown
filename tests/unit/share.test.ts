import { afterEach, describe, expect, it, vi } from 'vitest';
import { openShareDialog, shareLinks } from '../../src/ui/share';

const loc = { origin: 'https://navaneethnavi.github.io', pathname: '/PenDown/' };

afterEach(() => {
  document.body.innerHTML = '';
});

describe('shareLinks', () => {
  it('builds the audience and edit links for a random page', () => {
    expect(shareLinks(loc, '-P7VNPuW5BBd6XzdiqkP')).toEqual({
      view: 'https://navaneethnavi.github.io/PenDown/#-P7VNPuW5BBd6XzdiqkP?view',
      edit: 'https://navaneethnavi.github.io/PenDown/#-P7VNPuW5BBd6XzdiqkP',
    });
  });
  it('keeps a renamed page name as it is', () => {
    expect(shareLinks(loc, 'python-class').view).toBe('https://navaneethnavi.github.io/PenDown/#python-class?view');
  });
});

describe('openShareDialog', () => {
  const links = shareLinks(loc, 'python-class');
  const visible = (d: HTMLElement) => [...d.querySelectorAll('*')].filter((e) => !e.closest('[hidden]'));
  const visibleText = (d: HTMLElement) =>
    visible(d)
      .filter((e) => e.children.length === 0)
      .map((e) => e.textContent)
      .join(' ');
  const btn = (d: HTMLElement, label: string) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement | undefined;
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('shows the QR code of the audience link first, links hidden', async () => {
    const d = await openShareDialog(links, { locked: false });
    expect(d.querySelector('img.qr')?.getAttribute('src')).toMatch(/^data:image\/gif/);
    expect(d.querySelector('img.qr')?.getAttribute('alt')).toBe('QR code for the audience link');
    expect(visibleText(d)).not.toContain(links.view);
    expect(visibleText(d)).not.toContain(links.edit);
    expect(btn(d, 'Show links')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('Show links reveals both links; Hide links hides them again', async () => {
    const d = await openShareDialog(links, { locked: false });
    btn(d, 'Show links')!.click();
    expect(visibleText(d)).toContain(links.view);
    expect(visibleText(d)).toContain(links.edit);
    expect(btn(d, 'Hide links')?.getAttribute('aria-expanded')).toBe('true');
    btn(d, 'Hide links')!.click();
    expect(visibleText(d)).not.toContain(links.edit);
  });

  it('unlocked page: says anyone can still edit; no Lock button for a non-host', async () => {
    const d = await openShareDialog(links, { locked: false });
    expect(d.querySelector('.share-lock-note')?.textContent).toBe('Not locked: anyone with this page can still edit it.');
    expect(btn(d, 'Lock page')).toBeUndefined();
  });

  it('unlocked page, host: Lock page locks and updates the note', async () => {
    const lock = vi.fn(async () => {});
    const d = await openShareDialog(links, { locked: false, lock });
    btn(d, 'Lock page')!.click();
    await flush();
    expect(lock).toHaveBeenCalledTimes(1);
    expect(d.querySelector('.share-lock-note')?.textContent).toBe('Locked: view only for everyone but you.');
    expect(btn(d, 'Lock page')).toBeUndefined();
  });

  it('a failed lock keeps the button and says so', async () => {
    const d = await openShareDialog(links, { locked: false, lock: async () => Promise.reject(new Error('x')) });
    btn(d, 'Lock page')!.click();
    await flush();
    expect(d.querySelector('.share-lock-note')?.textContent).toBe('Could not lock the page. Try again.');
    expect(btn(d, 'Lock page')?.disabled).toBe(false);
  });

  it('locked page: view-only note, no Lock button; edit link note says only the host can edit', async () => {
    const d = await openShareDialog(links, { locked: true, lock: vi.fn() });
    expect(d.querySelector('.share-lock-note')?.textContent).toBe('Locked: view only for everyone but the host.');
    expect(btn(d, 'Lock page')).toBeUndefined();
    btn(d, 'Show links')!.click();
    expect(visibleText(d)).toContain('Page is locked: only the host can edit.');
  });

  it('unlocked edit link note warns that anyone can edit', async () => {
    const d = await openShareDialog(links, { locked: false });
    btn(d, 'Show links')!.click();
    expect(visibleText(d)).toContain('Anyone with this link can edit.');
  });

  it('closes with the Close button and leaves nothing behind', async () => {
    const d = await openShareDialog(links, { locked: false });
    (d.querySelector('button.close') as HTMLButtonElement).click();
    expect(document.querySelector('dialog.share')).toBeNull();
  });

  it('opening twice keeps a single dialog', async () => {
    await openShareDialog(links, { locked: false });
    await openShareDialog(links, { locked: false });
    expect(document.querySelectorAll('dialog.share')).toHaveLength(1);
  });
});
