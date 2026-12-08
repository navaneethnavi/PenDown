import type { Editor } from '@tiptap/core';
import { type Alignment, isSafeHref } from '../editor/extensions';
import { safeLang } from '../editor/codeBlock';

type Item =
  | { kind: 'toggle'; label: string; text: string; run: (e: Editor) => void; active: (e: Editor) => boolean; cls?: string; icon?: () => SVGElement }
  | { kind: 'action'; label: string; text: string; run: (e: Editor) => void; cls?: string }
  | { kind: 'color'; label: string; text: string; apply: (e: Editor, c: string) => void; cls?: string }
  | { kind: 'lang' };

const LANGS = ['', 'shell', 'python', 'javascript', 'java', 'c', 'cpp', 'html', 'css', 'sql', 'json'];

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: 'Text style',
    items: [
      { kind: 'toggle', label: 'Bold', text: 'B', cls: 'b', run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive('bold') },
      { kind: 'toggle', label: 'Italic', text: 'I', cls: 'i', run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive('italic') },
      { kind: 'toggle', label: 'Underline', text: 'U', cls: 'u', run: (e) => e.chain().focus().toggleUnderline().run(), active: (e) => e.isActive('underline') },
      { kind: 'toggle', label: 'Strikethrough', text: 'S', cls: 's', run: (e) => e.chain().focus().toggleStrike().run(), active: (e) => e.isActive('strike') },
      { kind: 'color', label: 'Text colour', text: 'A', cls: 'color', apply: (e, c) => e.chain().focus().setColor(c).run() },
      { kind: 'color', label: 'Highlight', text: '▌', cls: 'hl', apply: (e, c) => e.chain().focus().toggleHighlight({ color: c }).run() },
    ],
  },
  {
    label: 'Blocks',
    items: [
      { kind: 'toggle', label: 'Heading 1', text: 'H1', run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(), active: (e) => e.isActive('heading', { level: 1 }) },
      { kind: 'toggle', label: 'Heading 2', text: 'H2', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(), active: (e) => e.isActive('heading', { level: 2 }) },
      { kind: 'toggle', label: 'Bullet list', text: '•', run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive('bulletList') },
      { kind: 'toggle', label: 'Numbered list', text: '1.', run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive('orderedList') },
      { kind: 'toggle', label: 'Checklist', text: '☑', run: (e) => e.chain().focus().toggleTaskList().run(), active: (e) => e.isActive('taskList') },
      { kind: 'toggle', label: 'Quote', text: '❝', run: (e) => e.chain().focus().toggleBlockquote().run(), active: (e) => e.isActive('blockquote') },
    ],
  },
  {
    label: 'Alignment',
    items: [
      align('left', 'Align left'),
      align('center', 'Align center'),
      align('right', 'Align right'),
      align('justify', 'Justify'),
    ],
  },
  {
    label: 'Code',
    items: [
      { kind: 'toggle', label: 'Inline code', text: '`x`', cls: 'mono', run: (e) => e.chain().focus().toggleCode().run(), active: (e) => e.isActive('code') },
      { kind: 'toggle', label: 'Code block', text: '{ }', cls: 'mono', run: (e) => e.chain().focus().toggleCodeBlock().run(), active: (e) => e.isActive('codeBlock') },
      { kind: 'lang' },
    ],
  },
  {
    label: 'Insert',
    items: [
      { kind: 'toggle', label: 'Link', text: '🔗', run: editLink, active: (e) => e.isActive('link') },
      { kind: 'action', label: 'Divider line', text: '―', run: (e) => e.chain().focus().setHorizontalRule().run() },
    ],
  },
  {
    label: 'History',
    items: [
      { kind: 'action', label: 'Undo', text: '↶', run: (e) => e.chain().focus().undo().run() },
      { kind: 'action', label: 'Redo', text: '↷', run: (e) => e.chain().focus().redo().run() },
    ],
  },
];

function align(a: Alignment, label: string): Item {
  return {
    kind: 'toggle',
    label,
    text: '',
    cls: 'icon',
    icon: () => alignIcon(a),
    run: (e) => e.chain().focus().setTextAlign(a).run(),
    active: (e) => e.isActive({ textAlign: a }),
  };
}

/** Four lines drawn the way the alignment lays out text (built with DOM calls, no markup strings). */
function alignIcon(a: Alignment): SVGElement {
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

function editLink(e: Editor): void {
  const prev = (e.getAttributes('link').href as string | undefined) ?? 'https://';
  const url = window.prompt('Link address (https://…). Leave empty to remove the link.', prev);
  if (url === null) return;
  if (!url.trim()) {
    e.chain().focus().extendMarkRange('link').unsetLink().run();
  } else if (isSafeHref(url)) {
    e.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run();
  } else {
    window.alert('Only http, https and mailto links are allowed.');
  }
}

function button(label: string, text: string, cls?: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.title = label;
  b.setAttribute('aria-label', label);
  if (cls) b.className = cls;
  b.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep the editor's selection
  return b;
}

/** Formatting toolbar (role="toolbar", one tab stop, arrow keys move between controls). */
export function buildToolbar(host: HTMLElement, editor: Editor): void {
  host.setAttribute('role', 'toolbar');
  host.setAttribute('aria-label', 'Formatting');
  host.setAttribute('focusgroup', 'toolbar wrap');
  const updaters: Array<() => void> = [];
  // The bar is hidden on read-only pages, but never let a control edit one anyway.
  const ifEditable = (fn: () => void) => () => {
    if (editor.isEditable) fn();
  };

  GROUPS.forEach((g, gi) => {
    if (gi) {
      const sep = document.createElement('span');
      sep.setAttribute('role', 'separator');
      sep.setAttribute('aria-orientation', 'vertical');
      host.append(sep);
    }
    const group = document.createElement('div');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', g.label);
    for (const it of g.items) {
      if (it.kind === 'lang') {
        const sel = document.createElement('select');
        sel.title = 'Code language';
        sel.setAttribute('aria-label', 'Code language');
        for (const l of LANGS) sel.add(new Option(l || 'plain', l));
        sel.addEventListener('change', ifEditable(() => {
          const language = sel.value || null;
          if (editor.isActive('codeBlock')) editor.chain().focus().updateAttributes('codeBlock', { language }).run();
          else editor.chain().focus().setCodeBlock({ language: language ?? '' }).run();
        }));
        updaters.push(() => {
          const inCode = editor.isActive('codeBlock');
          sel.value = inCode ? safeLang(editor.getAttributes('codeBlock').language) : '';
        });
        group.append(sel);
      } else if (it.kind === 'color') {
        const wrap = document.createElement('label');
        wrap.className = `swatch ${it.cls ?? ''}`;
        wrap.title = it.label;
        const span = document.createElement('span');
        span.textContent = it.text;
        span.setAttribute('aria-hidden', 'true');
        const input = document.createElement('input');
        input.type = 'color';
        input.value = it.cls === 'hl' ? '#fff59d' : '#d32f2f';
        input.setAttribute('aria-label', it.label);
        input.addEventListener('input', ifEditable(() => it.apply(editor, input.value)));
        wrap.append(span, input);
        group.append(wrap);
      } else {
        const b = button(it.label, it.text, it.cls);
        if (it.kind === 'toggle' && it.icon) b.append(it.icon());
        b.addEventListener('click', ifEditable(() => it.run(editor)));
        if (it.kind === 'toggle') {
          b.setAttribute('aria-pressed', 'false');
          updaters.push(() => b.setAttribute('aria-pressed', String(it.active(editor))));
        }
        group.append(b);
      }
    }
    host.append(group);
  });

  const update = () => updaters.forEach((u) => u());
  editor.on('transaction', update);
  editor.on('selectionUpdate', update);
  update();
  rovingFocus(host);
}

/** Roving tab stop, for browsers without native `focusgroup`. */
function rovingFocus(bar: HTMLElement): void {
  if ('focusGroup' in HTMLElement.prototype) return;
  const items = () => Array.from(bar.querySelectorAll<HTMLElement>('button, select, input'));
  items().forEach((b, i) => (b.tabIndex = i ? -1 : 0));
  bar.addEventListener('focusin', ({ target }) => {
    const list = items();
    if (list.includes(target as HTMLElement)) list.forEach((b) => (b.tabIndex = b === target ? 0 : -1));
  });
  bar.addEventListener('keydown', (ev) => {
    if ((ev.target as HTMLElement).tagName === 'SELECT' && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) return;
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const rtl = getComputedStyle(bar).direction === 'rtl';
    const step: Record<string, number> = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };
    let next = -1;
    if (ev.key in step) next = (i + step[ev.key] + list.length) % list.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = list.length - 1;
    if (next < 0) return;
    ev.preventDefault();
    list[next].focus();
  });
}
