import type { Editor } from '@tiptap/core';
import { ALIGNMENTS, type Alignment } from '../editor/extensions';

/**
 * Text alignment as one menu button: the button shows the alignment where the
 * cursor is, and opens a small menu of Left, Center, Right and Justify.
 *
 * The menu is a popover (top layer), so the toolbar's sideways scrolling cannot
 * clip it. Browsers without popovers (older iPads) get the same menu as a fixed
 * element on <body>, opened and closed by this script. All text is set with DOM
 * calls, never markup strings.
 */

const NAMES: Record<Alignment, string> = { left: 'Left', center: 'Center', right: 'Right', justify: 'Justify' };

let menus = 0;

/** Four lines drawn the way the alignment lays out text. */
export function alignIcon(a: Alignment): SVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const widths = a === 'justify' ? [16, 16, 16, 10] : [16, 10, 14, 8];
  widths.forEach((w, i) => {
    const x = a === 'center' ? (20 - w) / 2 : a === 'right' ? 18 - w : 2;
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', String(x));
    line.setAttribute('x2', String(x + w));
    line.setAttribute('y1', String(4 + i * 4));
    line.setAttribute('y2', String(4 + i * 4));
    svg.append(line);
  });
  return svg;
}

export interface AlignMenu {
  /** The toolbar button. */
  trigger: HTMLButtonElement;
  /** The popover menu, to place right after the button; null where the menu lives on <body>. */
  menu: HTMLElement | null;
  /** Show the alignment at the cursor; close the menu if the page became read-only. */
  update(): void;
}

/** `guard` wraps an action so it does nothing on a read-only page. */
export function buildAlignMenu(editor: Editor, guard: (fn: () => void) => () => void): AlignMenu {
  const native = 'popover' in HTMLElement.prototype;
  const id = `pd-align-menu-${++menus}`;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'icon align-trigger';
  trigger.title = 'Text alignment';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', id);
  const caret = document.createElement('span');
  caret.className = 'caret';
  caret.textContent = '▾';
  caret.setAttribute('aria-hidden', 'true');
  trigger.append(alignIcon('left'), caret);

  const menu = document.createElement('div');
  menu.id = id;
  menu.className = 'align-menu no-print';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Text alignment');

  const items = ALIGNMENTS.map((a) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.tabIndex = -1;
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', 'false');
    item.dataset.align = a;
    const label = document.createElement('span');
    label.textContent = NAMES[a];
    item.append(alignIcon(a), label);
    item.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep the editor's selection
    item.addEventListener('pointermove', () => {
      if (document.activeElement !== item) item.focus({ preventScroll: true }); // hover follows focus
    });
    item.addEventListener('click', () => {
      guard(() => editor.chain().focus().setTextAlign(a).run())();
      close(false);
    });
    return item;
  });
  menu.append(...items);

  if (native) {
    menu.setAttribute('popover', 'auto');
    // The invoker relationship keeps the button inside the menu's light-dismiss group.
    trigger.setAttribute('popovertarget', id);
    menu.addEventListener('toggle', (ev) => onToggle((ev as ToggleEvent).newState === 'open'));
  } else {
    menu.hidden = true;
    document.body.append(menu); // fixed on <body>: a transformed, scrolling toolbar cannot clip it
  }

  const isOpen = () => (native ? menu.matches(':popover-open') : !menu.hidden);
  const checked = () => items.find((i) => i.getAttribute('aria-checked') === 'true') ?? items[0];
  let enterOnOpen = false;
  let pointerDown = false;

  function open(enter: boolean): void {
    enterOnOpen = enter;
    if (native) menu.showPopover();
    else {
      menu.hidden = false;
      onToggle(true);
    }
  }

  function close(focusTrigger: boolean): void {
    if (!isOpen()) return;
    if (native) menu.hidePopover();
    else {
      menu.hidden = true;
      onToggle(false);
    }
    if (focusTrigger) trigger.focus();
  }

  function onToggle(opened: boolean): void {
    trigger.setAttribute('aria-expanded', String(opened));
    if (!opened) return;
    update();
    if (!native || !CSS.supports?.('position-area: block-end')) place();
    if (enterOnOpen) checked().focus({ preventScroll: true });
    enterOnOpen = false;
  }

  /** Below the button, flipped above or kept inside the screen when there is no room. */
  function place(): void {
    const r = trigger.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = r.bottom + 4;
    const top = below + h > window.innerHeight && r.top - h - 4 >= 0 ? r.top - h - 4 : below;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  trigger.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep the editor's selection
  trigger.addEventListener('pointerdown', () => (pointerDown = true));
  trigger.addEventListener('click', () => {
    const fromKeyboard = !pointerDown;
    pointerDown = false;
    if (native) {
      enterOnOpen = fromKeyboard; // popovertarget opens it right after this event
      return;
    }
    if (isOpen()) close(false);
    else open(fromKeyboard);
  });
  trigger.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    ev.preventDefault();
    ev.stopPropagation(); // not the toolbar's arrow keys
    if (isOpen()) checked().focus();
    else open(true);
  });

  menu.addEventListener('keydown', (ev) => {
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (ev.key === 'ArrowDown') next = (i + 1) % items.length;
    else if (ev.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = items.length - 1;
    else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close(true);
      return;
    } else if (ev.key === 'Tab') {
      close(false);
      return;
    } else return;
    ev.preventDefault();
    ev.stopPropagation();
    items[next].focus();
  });

  // Close when the user clicks or tabs somewhere else (popovers also light-dismiss natively).
  const outside = (ev: Event) => {
    const t = ev.target as Node | null;
    if (isOpen() && t && !menu.contains(t) && !trigger.contains(t)) close(false);
  };
  document.addEventListener('pointerdown', outside);
  document.addEventListener('focusin', outside);

  function update(): void {
    const a = ALIGNMENTS.find((x) => editor.isActive({ textAlign: x })) ?? 'left';
    if (trigger.dataset.align !== a) {
      trigger.dataset.align = a;
      trigger.firstElementChild?.replaceWith(alignIcon(a));
      trigger.setAttribute('aria-label', `Text alignment: ${NAMES[a]}`);
    }
    for (const item of items) item.setAttribute('aria-checked', String(item.dataset.align === a));
    if (!editor.isEditable) close(false);
  }

  return { trigger, menu: native ? menu : null, update };
}
