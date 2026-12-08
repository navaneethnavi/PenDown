import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { createEditor } from '../../src/editor/editor';
import { buildToolbar } from '../../src/ui/toolbar';

const editors: Editor[] = [];
afterEach(() => {
  while (editors.length) editors.pop()!.destroy();
  document.body.replaceChildren();
});

function readOnlySetup() {
  const doc = new Y.Doc();
  const el = document.createElement('div');
  document.body.append(el);
  const editor = createEditor({ el, doc, editable: true });
  editors.push(editor);
  editor.commands.setContent('<p>hello</p><pre><code>x</code></pre>');
  editor.commands.setTextSelection({ from: 1, to: 6 });
  const bar = document.createElement('div');
  document.body.append(bar);
  buildToolbar(bar, editor);
  editor.setEditable(false); // e.g. the page was locked, or this is a ?view tab
  return { editor, bar, before: JSON.stringify(editor.getJSON()) };
}

describe('toolbar on a read-only page', () => {
  it('buttons change nothing', () => {
    const { editor, bar, before } = readOnlySetup();
    // The alignment menu may live outside the bar (older browsers), so click every toolbar button on the page.
    for (const b of document.querySelectorAll<HTMLButtonElement>('button')) {
      if (b.getAttribute('aria-label') === 'Link') continue; // opens a prompt
      b.click();
    }
    expect(JSON.stringify(editor.getJSON())).toBe(before);
  });

  it('colour pickers and the code language change nothing', () => {
    const { editor, bar, before } = readOnlySetup();
    for (const input of bar.querySelectorAll<HTMLInputElement>('input[type="color"]')) {
      input.value = '#00ff00';
      input.dispatchEvent(new Event('input'));
    }
    const sel = bar.querySelector('select')!;
    sel.value = 'python';
    sel.dispatchEvent(new Event('change'));
    expect(JSON.stringify(editor.getJSON())).toBe(before);
  });

  it('the hidden toolbar is really hidden (its display rule must not beat [hidden])', () => {
    const css = readFileSync('src/styles.css', 'utf8'); // tests run from the project folder
    expect(css).toMatch(/\.toolbar\[hidden\]\s*\{[^}]*display:\s*none/);
  });
});
