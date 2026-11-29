import type { JSONContent } from '@tiptap/core';

/** Page → plain text (also used by "Copy all"). One block per line; lists keep simple markers. */
export function toPlainText(doc: JSONContent): string {
  return lines(doc, 0).join('\n');
}

function inlineText(n: JSONContent): string {
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'hardBreak') return '\n';
  return (n.content ?? []).map(inlineText).join('');
}

function itemLines(item: JSONContent, depth: number, marker: string): string[] {
  const [first, ...rest] = item.content ?? [];
  const pad = '  '.repeat(depth);
  const head = `${pad}${marker}${first ? inlineText(first) : ''}`;
  return [head, ...rest.flatMap((c) => lines(c, depth + 1))];
}

function lines(n: JSONContent, depth: number): string[] {
  const pad = '  '.repeat(depth);
  switch (n.type) {
    case 'doc':
    case 'blockquote':
      return (n.content ?? []).flatMap((c) => lines(c, depth));
    case 'paragraph':
    case 'heading':
      return inlineText(n).split('\n').map((l) => pad + l);
    case 'codeBlock':
      return inlineText(n).split('\n').map((l) => pad + l);
    case 'horizontalRule':
      return [pad + '---'];
    case 'bulletList':
      return (n.content ?? []).flatMap((li) => itemLines(li, depth, '- '));
    case 'orderedList': {
      const start = Number(n.attrs?.start) || 1;
      return (n.content ?? []).flatMap((li, i) => itemLines(li, depth, `${start + i}. `));
    }
    case 'taskList':
      return (n.content ?? []).flatMap((li) => itemLines(li, depth, li.attrs?.checked ? '[x] ' : '[ ] '));
    default:
      return n.content ? n.content.flatMap((c) => lines(c, depth)) : [];
  }
}

/** "python-class-2026-11-28.md"; anything odd in the page name becomes "-". */
export function exportFileName(pageId: string | null, ext: string, date = new Date()): string {
  const name = (pageId ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'page';
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${name}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.${ext}`;
}

/** Saves text as a file through a temporary download link. */
export function download(name: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
