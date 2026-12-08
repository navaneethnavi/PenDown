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

describe('alignment toolbar buttons', () => {
  const setup = () => {
    const { editor } = make();
    const bar = document.createElement('div');
    document.body.append(bar);
    buildToolbar(bar, editor);
    const btn = (label: string) => bar.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    return { editor, bar, btn };
  };

  it('has labelled Left, Center, Right and Justify buttons in their own group', () => {
    const { bar, btn } = setup();
    const group = bar.querySelector('[role="group"][aria-label="Alignment"]');
    expect(group).not.toBeNull();
    for (const l of ['Align left', 'Align center', 'Align right', 'Justify']) {
      expect(btn(l)?.closest('[role="group"]')).toBe(group);
      expect(btn(l).getAttribute('aria-pressed')).not.toBeNull();
    }
  });

  it('marks only the active alignment as pressed', () => {
    const { editor, btn } = setup();
    editor.commands.setContent('<p>x</p>');
    editor.commands.setTextSelection(1);
    expect(btn('Align left').getAttribute('aria-pressed')).toBe('true');
    expect(btn('Align center').getAttribute('aria-pressed')).toBe('false');

    btn('Align center').click();
    expect(alignOf(editor.getJSON())).toBe('center');
    expect(btn('Align center').getAttribute('aria-pressed')).toBe('true');
    expect(btn('Align left').getAttribute('aria-pressed')).toBe('false');

    btn('Justify').click();
    expect(alignOf(editor.getJSON())).toBe('justify');
    expect(btn('Justify').getAttribute('aria-pressed')).toBe('true');
    expect(btn('Align center').getAttribute('aria-pressed')).toBe('false');

    btn('Align left').click();
    expect(alignOf(editor.getJSON())).toBe('left');
    expect(btn('Align left').getAttribute('aria-pressed')).toBe('true');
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
