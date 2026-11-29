import { describe, expect, it, vi } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { download, exportFileName, toPlainText } from '../../src/export/text';
import { toMarkdown } from '../../src/export/markdown';

const t = (text: string, ...marks: (string | { type: string; attrs?: Record<string, unknown> })[]): JSONContent => ({
  type: 'text',
  text,
  ...(marks.length ? { marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)) } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const task = (checked: boolean, ...content: JSONContent[]): JSONContent => ({ type: 'taskItem', attrs: { checked }, content });

const sample = doc(
  { type: 'heading', attrs: { level: 1 }, content: [t('Week 3')] },
  p(t('Run '), t('ls', 'code'), t(' and '), t('read', 'bold'), t(' the '), t('docs', { type: 'link', attrs: { href: 'https://x.org' } })),
  { type: 'bulletList', content: [li(p(t('one')), { type: 'bulletList', content: [li(p(t('inner')))] }), li(p(t('two')))] },
  { type: 'orderedList', attrs: { start: 1 }, content: [li(p(t('first'))), li(p(t('second')))] },
  { type: 'taskList', content: [task(false, p(t('todo'))), task(true, p(t('done')))] },
  { type: 'codeBlock', attrs: { language: 'shell' }, content: [t('cd /tmp\nls')] },
  { type: 'blockquote', content: [p(t('quoted'))] },
  { type: 'horizontalRule' },
  p(t('x', 'italic'), t('y', 'strike'), t('z', 'underline', { type: 'textStyle', attrs: { color: 'red' } })),
);

describe('toPlainText', () => {
  it('writes every block on its own line', () => {
    expect(toPlainText(sample)).toBe(
      [
        'Week 3',
        'Run ls and read the docs',
        '- one',
        '  - inner',
        '- two',
        '1. first',
        '2. second',
        '[ ] todo',
        '[x] done',
        'cd /tmp',
        'ls',
        'quoted',
        '---',
        'xyz',
      ].join('\n'),
    );
  });
  it('empty page', () => {
    expect(toPlainText(doc(p()))).toBe('');
  });
});

describe('toMarkdown', () => {
  it('converts every construct', () => {
    expect(toMarkdown(sample)).toBe(
      [
        '# Week 3',
        '',
        'Run `ls` and **read** the [docs](https://x.org)',
        '',
        '- one',
        '  - inner',
        '- two',
        '',
        '1. first',
        '2. second',
        '',
        '- [ ] todo',
        '- [x] done',
        '',
        '```shell',
        'cd /tmp',
        'ls',
        '```',
        '',
        '> quoted',
        '',
        '---',
        '',
        '_x_~~y~~z',
        '',
      ].join('\n'),
    );
  });

  it('escapes markdown specials in plain text', () => {
    expect(toMarkdown(doc(p(t('*not bold*'))))).toBe('\\*not bold\\*\n');
    expect(toMarkdown(doc(p(t('# not a heading'))))).toBe('\\# not a heading\n');
  });

  it('uses a longer fence when the code contains one', () => {
    const md = toMarkdown(doc({ type: 'codeBlock', attrs: { language: null }, content: [t('```\nx\n```')] }));
    expect(md).toBe('````\n```\nx\n```\n````\n');
  });

  it('inline code with a backtick', () => {
    expect(toMarkdown(doc(p(t('a`b', 'code'))))).toBe('`` a`b ``\n');
  });

  it('only safe links become links', () => {
    const md = toMarkdown(doc(p(t('x', { type: 'link', attrs: { href: 'javascript:alert(1)' } }))));
    expect(md).toBe('x\n');
  });

  it('ordered list keeps its start number', () => {
    expect(toMarkdown(doc({ type: 'orderedList', attrs: { start: 4 }, content: [li(p(t('a'))), li(p(t('b')))] }))).toBe('4. a\n5. b\n');
  });
});

describe('files', () => {
  it('names the file after the page and date', () => {
    expect(exportFileName('python-class', 'md', new Date(2026, 10, 28))).toBe('python-class-2026-11-28.md');
    expect(exportFileName(null, 'txt', new Date(2026, 0, 5))).toBe('page-2026-01-05.txt');
    expect(exportFileName('a/b:c', 'txt', new Date(2026, 0, 5))).toBe('a-b-c-2026-01-05.txt');
  });

  it('downloads through a temporary link', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    download('a.txt', 'hi', 'text/plain');
    expect(click).toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
  });
});
