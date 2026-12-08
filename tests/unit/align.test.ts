import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { Editor, JSONContent } from '@tiptap/core';
import { createEditor } from '../../src/editor/editor';
import { buildToolbar } from '../../src/ui/toolbar';
import { toMarkdown } from '../../src/export/markdown';
import { toPlainText } from '../../src/export/text';

const editors: Editor[] = [];
function make(doc = new Y.Doc()) {
  const el = document.createElement('div');
  document.body.append(el);
  const editor = createEditor({ el, doc, editable: true });
  editors.push(editor);
  return { el, editor, doc };
}

afterEach(() => {
  while (editors.length) editors.pop()!.destroy();
  document.body.replaceChildren();
});

const alignOf = (json: JSONContent, i = 0) => json.content?.[i]?.attrs?.textAlign;

describe('text alignment', () => {
  it('centres, right-aligns and justifies paragraphs and headings', () => {
    const { el, editor } = make();
    editor.commands.setContent('<h1>Title</h1><p>Body</p>');
    editor.chain().setTextSelection(2).setTextAlign('center').run();
    expect(alignOf(editor.getJSON(), 0)).toBe('center');
    expect(el.querySelector('h1')?.style.textAlign).toBe('center');

    editor.chain().setTextSelection(editor.state.doc.content.size - 1).setTextAlign('justify').run();
    expect(alignOf(editor.getJSON(), 1)).toBe('justify');
    editor.commands.setTextAlign('right');
    expect(el.querySelector('p')?.style.textAlign).toBe('right');
  });

  it('left is the default and adds no style', () => {
    const { el, editor } = make();
    editor.commands.setContent('<p style="text-align: center">x</p>');
    editor.chain().setTextSelection(1).setTextAlign('left').run();
    expect(el.querySelector('p')?.getAttribute('style')).toBeNull();
  });

  it('keeps alignment from pasted HTML (copy and paste between pages)', () => {
    const { editor } = make();
    editor.commands.setContent('<p style="text-align: right">r</p><h2 style="text-align: justify">j</h2>');
    expect(alignOf(editor.getJSON(), 0)).toBe('right');
    expect(alignOf(editor.getJSON(), 1)).toBe('justify');
  });

  it('ignores an unknown alignment value', () => {
    const { el, editor } = make();
    editor.commands.setContent('<p style="text-align: start">x</p>');
    expect(alignOf(editor.getJSON())).toBe('left');
    expect(editor.commands.setTextAlign('evil;position:fixed')).toBe(false);
    expect(el.querySelector('p')?.getAttribute('style')).toBeNull();
  });

  it('never renders a crafted stored value as CSS', () => {
    const { el, editor } = make();
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { textAlign: 'center;position:fixed' }, content: [{ type: 'text', text: 'x' }] }],
    });
    expect(el.querySelector('p')?.getAttribute('style')).toBeNull();
  });

  it('lives in the Yjs document, so it syncs', () => {
    const a = make();
    a.editor.commands.setContent('<p>shared</p>');
    a.editor.chain().setTextSelection(1).setTextAlign('center').run();
    const b = make();
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    expect(alignOf(b.editor.getJSON())).toBe('center');
    expect(b.el.querySelector('p')?.style.textAlign).toBe('center');
  });
});

describe('alignment menu in the toolbar', () => {
  const setup = () => {
    const { editor } = make();
    editor.commands.setContent('<p>x</p>');
    editor.commands.setTextSelection(1);
    const bar = document.createElement('div');
    document.body.append(bar);
    buildToolbar(bar, editor);
    const trigger = bar.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    const menu = document.getElementById(trigger.getAttribute('aria-controls')!)!;
    const item = (name: string) =>
      [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((b) => b.textContent === name)!;
    const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    return { editor, bar, trigger, menu, item, key };
  };

  it('is one menu button instead of four buttons', () => {
    const { bar, trigger, menu } = setup();
    expect(bar.querySelectorAll('button[aria-haspopup="menu"]')).toHaveLength(1);
    expect(trigger.getAttribute('aria-label')).toBe('Text alignment: Left');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(bar.querySelector('button[aria-label="Align center"]')).toBeNull();
    expect([...menu.querySelectorAll('[role="menuitemradio"]')].map((b) => b.textContent)).toEqual(['Left', 'Center', 'Right', 'Justify']);
    expect(menu.hidden).toBe(true);
  });

  it('opens on click, applies the chosen alignment and closes', () => {
    const { editor, trigger, menu, item } = setup();
    trigger.click();
    expect(menu.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(item('Left').getAttribute('aria-checked')).toBe('true');

    item('Center').click();
    expect(alignOf(editor.getJSON())).toBe('center');
    expect(menu.hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-label')).toBe('Text alignment: Center');
    expect(trigger.dataset.align).toBe('center');
    expect(item('Center').getAttribute('aria-checked')).toBe('true');
    expect(item('Left').getAttribute('aria-checked')).toBe('false');
  });

  it('follows the cursor: the button shows the alignment where the cursor is', () => {
    const { editor, trigger } = setup();
    editor.commands.setContent('<p style="text-align: right">a</p><p>b</p>');
    editor.commands.setTextSelection(1);
    expect(trigger.dataset.align).toBe('right');
    editor.commands.setTextSelection(4);
    expect(trigger.dataset.align).toBe('left');
  });

  it('works from the keyboard: ArrowDown opens on the checked item, arrows move, Escape returns to the button', () => {
    const { editor, trigger, menu, item, key } = setup();
    trigger.focus();
    key(trigger, 'ArrowDown');
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(item('Left'));
    key(item('Left'), 'ArrowDown');
    expect(document.activeElement).toBe(item('Center'));
    key(item('Center'), 'End');
    expect(document.activeElement).toBe(item('Justify'));
    key(item('Justify'), 'ArrowDown');
    expect(document.activeElement).toBe(item('Left'));
    key(item('Left'), 'ArrowUp');
    expect(document.activeElement).toBe(item('Justify'));
    key(item('Justify'), 'Escape');
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    expect(alignOf(editor.getJSON())).toBe('left');
  });

  it('closes when the user clicks elsewhere', () => {
    const { trigger, menu } = setup();
    trigger.click();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menu.hidden).toBe(true);
  });

  it("menu items are not part of the toolbar's arrow-key order", () => {
    const { bar, menu } = setup();
    for (const b of menu.querySelectorAll('button')) expect(bar.contains(b) && b.tabIndex === 0).toBe(false);
  });
});

describe('alignment in exports', () => {
  const p = (align: string, text: string): JSONContent => ({ type: 'paragraph', attrs: { textAlign: align }, content: [{ type: 'text', text }] });
  const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

  it('Markdown wraps centred, right and justified blocks in an aligned div', () => {
    const md = toMarkdown(
      doc(
        { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: 'T' }] },
        p('left', 'plain'),
        p('right', 'r <b>'),
        p('justify', 'j'),
      ),
    );
    expect(md).toBe(
      [
        '<div align="center">',
        '',
        '# T',
        '',
        '</div>',
        '',
        'plain',
        '',
        '<div align="right">',
        '',
        'r \\<b\\>',
        '',
        '</div>',
        '',
        '<div align="justify">',
        '',
        'j',
        '',
        '</div>',
        '',
      ].join('\n'),
    );
  });

  it('Markdown ignores an unknown alignment value', () => {
    expect(toMarkdown(doc(p('"><script>', 'x')))).toBe('x\n');
  });

  it('plain text keeps the words', () => {
    expect(toPlainText(doc(p('center', 'mid')))).toBe('mid');
  });
});
