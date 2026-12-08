import { renderedScheme, toggleScheme, watchScheme } from './theme';

export interface HeaderActions {
  copyAll: () => Promise<void>;
  exportTxt: () => void;
  exportMd: () => Promise<void>;
  print: () => void;
}

export interface Header {
  setCount(n: number | string): void;
  announce(msg: string): void;
  /** Where the "⋯" menu goes (see ui/teacher.ts). */
  moreSlot: HTMLElement;
}

const toastTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** Show a short plain-text message in the #status toast. */
export function showToast(status: HTMLElement, msg: string, ms = 2500): void {
  status.textContent = msg;
  status.hidden = false;
  clearTimeout(toastTimers.get(status));
  toastTimers.set(status, setTimeout(() => (status.hidden = true), ms));
}

/** Top bar: name, live viewer count, Copy all, Export menu, light/dark switch. */
export function buildHeader(host: HTMLElement, status: HTMLElement, actions: HeaderActions): Header {
  host.innerHTML = `
    <a class="brand" href="./" aria-label="PenDown home"><img src="${import.meta.env.BASE_URL}logo.png" alt="" width="28" height="28"><span>PenDown</span></a>
    <span class="count" title="People on this page" aria-live="off"><span aria-hidden="true">👁</span> <span class="n">0</span><span class="sr-only"> people on this page</span></span>
    <span class="spacer"></span>
    <button type="button" class="copy-all">Copy all</button>
    <details class="export">
      <summary>Export</summary>
      <div class="menu">
        <button type="button" data-x="txt">Text file (.txt)</button>
        <button type="button" data-x="md">Markdown (.md)</button>
        <button type="button" data-x="pdf">PDF / Print</button>
      </div>
    </details>
    <span class="more-slot"></span>
    <button type="button" class="theme" aria-label=""></button>`;

  const announce = (msg: string) => showToast(status, msg);

  host.querySelector('.copy-all')!.addEventListener('click', () => {
    actions.copyAll().then(
      () => announce('Page copied'),
      () => announce('Copy failed'),
    );
  });

  const details = host.querySelector<HTMLDetailsElement>('details.export')!;
  details.querySelector('.menu')!.addEventListener('click', (ev) => {
    const x = (ev.target as HTMLElement).closest('button')?.dataset.x;
    if (!x) return;
    details.open = false;
    if (x === 'txt') actions.exportTxt();
    else if (x === 'md') void actions.exportMd().catch(() => announce('Export failed'));
    else actions.print();
  });
  document.addEventListener('click', (ev) => {
    if (details.open && !details.contains(ev.target as Node)) details.open = false;
  });
  details.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && details.open) {
      details.open = false;
      details.querySelector('summary')!.focus();
    }
  });

  const themeBtn = host.querySelector<HTMLButtonElement>('button.theme')!;
  const paintTheme = () => {
    const dark = renderedScheme() === 'dark';
    themeBtn.textContent = dark ? '☀' : '☾';
    themeBtn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    themeBtn.title = themeBtn.getAttribute('aria-label')!;
  };
  themeBtn.addEventListener('click', () => {
    toggleScheme();
    paintTheme();
  });
  watchScheme(paintTheme);
  paintTheme();

  const n = host.querySelector('.count .n')!;
  return {
    setCount: (c) => (n.textContent = String(c)),
    announce,
    moreSlot: host.querySelector<HTMLElement>('.more-slot')!,
  };
}
