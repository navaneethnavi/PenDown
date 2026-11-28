import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { Editor, JSONContent } from '@tiptap/core';
import { createEditor } from '../../src/editor/editor';
import { MemoryServer, MemoryStore } from '../../src/sync/store';
import { YProvider } from '../../src/sync/provider';

const editors: Editor[] = [];
function make(doc = new Y.Doc(), editable = true) {
  const el = document.createElement('div');
  document.body.append(el);
  const editor = createEditor({ el, doc, editable });
  editors.push(editor);
  return { el, editor, doc };
}

afterEach(() => {
  while (editors.length) editors.pop()!.destroy();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const marksOf = (json: JSONContent): string[] =>
  [...(json.marks ?? []).map((m) => m.type), ...(json.content ?? []).flatMap(marksOf)];

describe('editor', () => {
  it('renders copy button in code block', () => {
    const { el, editor } = make();
    editor.commands.setContent('<pre><code>ls -la</code></pre>');
    expect(el.querySelector('pre button.copy')?.textContent).toBe('Copy');
  });

  it('copy button copies only code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { el, editor } = make();
    editor.commands.setContent('<pre><code class="language-shell">cd /tmp\nls</code></pre>');
    expect(el.querySelector('pre')?.dataset.lang).toBe('shell');
    expect(el.querySelector('pre .prompt')?.textContent).toBe('$\n$');
    (el.querySelector('pre button.copy') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('cd /tmp\nls'));
    await vi.waitFor(() => expect(el.querySelector('pre button.copy')?.textContent).toBe('Copied'));
  });

  it('ignores a strange language name', () => {
    const { el, editor } = make();
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'codeBlock', attrs: { language: '"><img src=x onerror=alert(1)>' }, content: [{ type: 'text', text: 'x' }] }],
    });
    expect(el.querySelector('pre')?.dataset.lang).toBe('');
    expect(el.querySelector('img')).toBeNull();
  });

  it('rejects javascript: href on paste', () => {
    const { editor } = make();
    editor.commands.insertContent('<a href="javascript:alert(1)">x</a>');
    expect(marksOf(editor.getJSON())).not.toContain('link');
  });

  it('keeps an https link', () => {
    const { editor } = make();
    editor.commands.insertContent('<a href="https://example.org">x</a>');
    expect(marksOf(editor.getJSON())).toContain('link');
  });

  it('read-only editor cannot be edited', () => {
    const { el } = make(new Y.Doc(), false);
    expect(el.querySelector('[contenteditable]')?.getAttribute('contenteditable')).toBe('false');
  });

  it('two editors on two Y docs sync through MemoryStore', async () => {
    vi.useFakeTimers();
    const server = new MemoryServer();
    const a = make();
    const b = make();
    const pa = new YProvider(a.doc, new MemoryStore(server), { canCompact: () => false });
    const pb = new YProvider(b.doc, new MemoryStore(server), { canCompact: () => false });
    await Promise.all([pa.ready, pb.ready]);
    a.editor.commands.insertContent('Hello class');
    await vi.advanceTimersByTimeAsync(300);
    expect(b.editor.getText()).toContain('Hello class');
    pa.destroy();
    pb.destroy();
  });
});
