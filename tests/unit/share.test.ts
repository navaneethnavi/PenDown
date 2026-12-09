import { afterEach, describe, expect, it } from 'vitest';
import { openShareDialog, shareLinks } from '../../src/ui/share';

const loc = { origin: 'https://navaneethnavi.github.io', pathname: '/PenDown/' };

afterEach(() => {
  document.body.innerHTML = '';
});

describe('shareLinks', () => {
  it('builds the student and edit links for a random page', () => {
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

  it('shows the student link and a QR code', async () => {
    const d = await openShareDialog(links, false);
    expect(d.textContent).toContain(links.view);
    expect(d.querySelector('img.qr')?.getAttribute('src')).toMatch(/^data:image\/gif/);
    expect(d.querySelector('img.qr')?.getAttribute('alt')).toBe('QR code for the audience link');
  });

  it('warns that the edit link lets anyone edit an unlocked page', async () => {
    const d = await openShareDialog(links, false);
    expect(d.textContent).toContain('Anyone with this link can edit');
  });

  it('says only the teacher can edit a locked page', async () => {
    const d = await openShareDialog(links, true);
    expect(d.textContent).toContain('Page is locked: only you can edit');
  });

  it('closes with the Close button and leaves nothing behind', async () => {
    const d = await openShareDialog(links, false);
    (d.querySelector('button.close') as HTMLButtonElement).click();
    expect(document.querySelector('dialog.share')).toBeNull();
  });

  it('opening twice keeps a single dialog', async () => {
    await openShareDialog(links, false);
    await openShareDialog(links, false);
    expect(document.querySelectorAll('dialog.share')).toHaveLength(1);
  });
});
