import type { JSONContent } from '@tiptap/core';
import { isAlignment, isSafeHref } from '../editor/extensions';
import { safeLang } from '../editor/codeBlock';

/**
 * Page → Markdown. Colour, size, highlight and underline have no Markdown
 * form and are dropped. Centred, right and justified blocks are wrapped in an
 * HTML `<div align>`, which GitHub and most Markdown viewers honour. Loaded only when the user exports.
 */
export function toMarkdown(doc: JSONContent): string {
  const body = blocks(doc.content ?? []).join('\n\n');
  return body ? body + '\n' : '';
}

const escapeText = (s: string) => s.replace(/[\\`*_[\]<>~|]/g, '\\$&');
const escapeLineStart = (s: string) => (/^(#{1,6}\s|>|[-+]\s|\d+[.)]\s)/.test(s) ? '\\' + s : s);

function codeSpan(s: string): string {
  if (!s.includes('`')) return '`' + s + '`';
  return '`` ' + s + ' ``';
}

function inline(nodes: JSONContent[] = []): string {
  return nodes
    .map((n) => {
      if (n.type === 'hardBreak') return '  \n';
      if (n.type !== 'text') return inline(n.content);
      const marks = new Map((n.marks ?? []).map((m) => [m.type, m]));
      if (marks.has('code')) return codeSpan(n.text ?? '');
      let s = escapeText(n.text ?? '');
      if (marks.has('strike')) s = `~~${s}~~`;
      if (marks.has('italic')) s = `_${s}_`;
      if (marks.has('bold')) s = `**${s}**`;
      const href = marks.get('link')?.attrs?.href;
      if (typeof href === 'string' && isSafeHref(href)) s = `[${s}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
      return s;
    })
    .join('');
}

const indent = (text: string, pad: string) =>
  text
    .split('\n')
    .map((l) => (l ? pad + l : l))
    .join('\n');

function item(li: JSONContent, marker: string): string {
  const [first, ...rest] = li.content ?? [];
  const head = marker + (first ? escapeLineStart(inline(first.content)) : '');
  const pad = ' '.repeat(marker.length > 4 ? 2 : marker.length);
  return [head, ...rest.map((c) => indent(block(c), pad))].join('\n');
}

function fence(code: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((m) => m.length));
  return '`'.repeat(Math.max(3, longest + 1));
}

function block(n: JSONContent): string {
  switch (n.type) {
    case 'paragraph':
      return escapeLineStart(inline(n.content));
    case 'heading':
      return '#'.repeat(Number(n.attrs?.level) || 1) + ' ' + inline(n.content);
    case 'bulletList':
      return (n.content ?? []).map((li) => item(li, '- ')).join('\n');
    case 'orderedList': {
      const start = Number(n.attrs?.start) || 1;
      return (n.content ?? []).map((li, i) => item(li, `${start + i}. `)).join('\n');
    }
    case 'taskList':
      return (n.content ?? []).map((li) => item(li, li.attrs?.checked ? '- [x] ' : '- [ ] ')).join('\n');
    case 'codeBlock': {
      const code = (n.content ?? []).map((c) => c.text ?? '').join('');
      const f = fence(code);
      return `${f}${safeLang(n.attrs?.language)}\n${code}\n${f}`;
    }
    case 'blockquote':
      return blocks(n.content ?? [])
        .join('\n\n')
        .split('\n')
        .map((l) => (l ? '> ' + l : '>'))
        .join('\n');
    case 'horizontalRule':
      return '---';
    default:
      return inline(n.content);
  }
}

/** Wraps a block in `<div align>` when it is not left-aligned (only the four known values). */
function aligned(n: JSONContent, md: string): string {
  const a = n.attrs?.textAlign;
  if (!isAlignment(a) || a === 'left') return md;
  return `<div align="${a}">

${md}

</div>`;
}

function blocks(nodes: JSONContent[]): string[] {
  return nodes.map((n) => aligned(n, block(n)));
}
