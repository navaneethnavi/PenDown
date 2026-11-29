import { getSchema, type JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { baseExtensions, isSafeHref } from '../editor/extensions';
import { isSafeColor, normFontSize } from '../editor/styleAttrs';
import type { Attrs, FirepadDoc } from './firepadDoc';

/** Turns a rebuilt Firepad page into Tiptap JSON (spec §5.4). */

const LINE = String.fromCharCode(0xe000); // Firepad line sentinel: starts a line and carries its attributes
const ENT = String.fromCharCode(0xe001); // Firepad entity sentinel (images)
const MONO = /mono|courier|consolas/i;

type Mark = NonNullable<JSONContent['marks']>[number];
type Kind = 'u' | 'o' | 't' | 'tc';
interface ListLine {
  kind: Kind;
  level: number;
  inline: JSONContent[];
}

/** ProseMirror requires marks in schema order; `schema.marks` keys are in that order. */
let markOrder: string[] | null = null;
const rank = (name: string) => (markOrder ??= Object.keys((getSchema(baseExtensions()) as Schema).marks)).indexOf(name);

function marksFor(a: Attrs): Mark[] {
  if (typeof a.f === 'string' && MONO.test(a.f)) return [{ type: 'code' }]; // code excludes other marks
  const marks: Mark[] = [];
  if (a.b) marks.push({ type: 'bold' });
  if (a.i) marks.push({ type: 'italic' });
  if (a.u) marks.push({ type: 'underline' });
  if (a.s) marks.push({ type: 'strike' });
  const color = isSafeColor(a.c) ? a.c : null;
  const fontSize = normFontSize(a.fs);
  if (color || fontSize) marks.push({ type: 'textStyle', attrs: { color, fontSize } });
  if (isSafeColor(a.bc)) marks.push({ type: 'highlight', attrs: { color: a.bc } });
  return marks.sort((x, y) => rank(x.type) - rank(y.type));
}

function imageRun(a: Attrs): { text: string; marks: Mark[] } {
  const src = typeof a.ent_src === 'string' ? a.ent_src.trim() : '';
  if (!src || !/^https?:/i.test(src) || !isSafeHref(src)) return { text: '[image]', marks: [] };
  const link: Mark = { type: 'link', attrs: { href: src, target: '_blank', rel: 'noopener noreferrer nofollow', class: null } };
  return { text: `[image] ${src}`, marks: [link] };
}

/** Characters of one line → text nodes, joining neighbours with the same marks. */
function inline(text: string, attrs: Attrs[], from: number, to: number): JSONContent[] {
  const out: JSONContent[] = [];
  let lastKey = '';
  const add = (t: string, marks: Mark[]) => {
    const key = JSON.stringify(marks);
    const prev = out[out.length - 1];
    if (prev && key === lastKey) prev.text += t;
    else out.push(marks.length ? { type: 'text', text: t, marks } : { type: 'text', text: t });
    lastKey = key;
  };
  for (let i = from; i < to; i++) {
    const ch = text[i];
    const a = attrs[i] ?? {};
    if (ch === LINE) continue;
    if (ch === ENT) {
      if (a.ent === 'img') {
        const r = imageRun(a);
        add(r.text, r.marks);
      }
      continue;
    }
    add(ch, marksFor(a));
  }
  return out;
}

const para = (content: JSONContent[]): JSONContent => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const isTask = (k: Kind) => k === 't' || k === 'tc';
const listType = (k: Kind) => (isTask(k) ? 'taskList' : k === 'o' ? 'orderedList' : 'bulletList');

/** Consecutive list lines → nested lists. A deeper line nests under the line before it. */
function buildLists(items: ListLine[]): JSONContent[] {
  const out: JSONContent[] = [];
  let i = 0;
  while (i < items.length) {
    const level = items[i].level;
    const type = listType(items[i].kind);
    const list: JSONContent = { type, content: [] };
    while (i < items.length && items[i].level === level && listType(items[i].kind) === type) {
      const it = items[i++];
      const children: ListLine[] = [];
      while (i < items.length && items[i].level > level) children.push(items[i++]);
      const content = [para(it.inline), ...buildLists(children)];
      list.content!.push(
        isTask(it.kind) ? { type: 'taskItem', attrs: { checked: it.kind === 'tc' }, content } : { type: 'listItem', content },
      );
    }
    out.push(list);
  }
  return out;
}

export function firepadToTiptap(d: FirepadDoc): JSONContent {
  const blocks: JSONContent[] = [];
  let pendingList: ListLine[] = [];
  const flushList = () => {
    if (pendingList.length) blocks.push(...buildLists(pendingList));
    pendingList = [];
  };

  let start = 0;
  while (start <= d.text.length) {
    let end = d.text.indexOf('\n', start);
    if (end === -1) end = d.text.length;
    const lineAttrs = d.text[start] === LINE ? (d.attrs[start] ?? {}) : {};
    const content = inline(d.text, d.attrs, start, end);
    const lt = lineAttrs.lt;
    if (lt === 'u' || lt === 'o' || lt === 't' || lt === 'tc') {
      pendingList.push({ kind: lt, level: Math.max(1, Number(lineAttrs.li) || 1), inline: content });
    } else {
      flushList();
      blocks.push(para(content));
    }
    start = end + 1;
  }
  flushList();
  return { type: 'doc', content: blocks.length ? blocks : [para([])] };
}
