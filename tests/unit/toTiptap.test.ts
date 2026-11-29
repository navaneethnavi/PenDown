import { describe, expect, it } from 'vitest';
import { getSchema, type JSONContent } from '@tiptap/core';
import { baseExtensions } from '../../src/editor/extensions';
import type { Attrs, FirepadDoc } from '../../src/migrate/firepadDoc';
import { firepadToTiptap } from '../../src/migrate/toTiptap';

const LINE = '\uE000'; // Firepad line sentinel
const ENT = '\uE001'; // Firepad entity sentinel
const schema = getSchema(baseExtensions());

/** Build a FirepadDoc from [text, attrs] runs. */
function fp(...runs: [string, Attrs?][]): FirepadDoc {
  let text = '';
  const attrs: Attrs[] = [];
  for (const [t, a = {}] of runs) {
    text += t;
    for (let i = 0; i < t.length; i++) attrs.push(a);
  }
  return { text, attrs };
}

function convert(d: FirepadDoc): JSONContent {
  const json = firepadToTiptap(d);
  schema.nodeFromJSON(json).check(); // output validates
  return json;
}

const para = (...content: JSONContent[]): JSONContent =>
  content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
const txt = (text: string, marks?: JSONContent['marks']): JSONContent => (marks ? { type: 'text', text, marks } : { type: 'text', text });

describe('firepadToTiptap', () => {
  it('plain lines become paragraphs', () => {
    expect(convert(fp(['one\ntwo']))).toEqual({ type: 'doc', content: [para(txt('one')), para(txt('two'))] });
  });

  it('empty lines and empty page', () => {
    expect(convert(fp(['a\n\nb'])).content).toEqual([para(txt('a')), para(), para(txt('b'))]);
    expect(convert(fp())).toEqual({ type: 'doc', content: [para()] });
  });

  it('bold, italic, underline, strike', () => {
    const doc = convert(fp(['x', { b: true, i: true }], ['y', { u: true, s: true }]));
    expect(doc.content![0].content).toEqual([
      txt('x', [{ type: 'bold' }, { type: 'italic' }]),
      txt('y', [{ type: 'strike' }, { type: 'underline' }]), // schema order
    ]);
  });

  it('color and size share one textStyle mark', () => {
    const doc = convert(fp(['hi', { c: 'red', fs: '24px' }]));
    expect(doc.content![0].content).toEqual([txt('hi', [{ type: 'textStyle', attrs: { color: 'red', fontSize: '24px' } }])]);
  });

  it('a bare number size gets px', () => {
    const doc = convert(fp(['hi', { fs: 18 }]));
    expect(doc.content![0].content![0].marks).toEqual([{ type: 'textStyle', attrs: { color: null, fontSize: '18px' } }]);
  });

  it('background color becomes highlight', () => {
    const doc = convert(fp(['hi', { bc: '#ff0' }]));
    expect(doc.content![0].content![0].marks).toEqual([{ type: 'highlight', attrs: { color: '#ff0' } }]);
  });

  it('drops css-injection color and size', () => {
    const doc = convert(fp(['hi', { c: 'red;}</style>', fs: '12px;color:red' }]));
    expect(doc.content![0].content).toEqual([txt('hi')]);
  });

  it('monospace font becomes code, other fonts dropped', () => {
    const doc = convert(fp(['ls', { f: 'monospace', b: true }], [' and ', { f: 'Arial' }], ['x']));
    expect(doc.content![0].content).toEqual([txt('ls', [{ type: 'code' }]), txt(' and x')]);
  });

  it('bullet list nests by indent', () => {
    const doc = convert(
      fp([LINE, { l: true, lt: 'u', li: 1 }], ['a\n'], [LINE, { l: true, lt: 'u', li: 2 }], ['b\n'], [LINE, { l: true, lt: 'u', li: 1 }], ['c']),
    );
    expect(doc.content).toEqual([
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [para(txt('a')), { type: 'bulletList', content: [{ type: 'listItem', content: [para(txt('b'))] }] }] },
          { type: 'listItem', content: [para(txt('c'))] },
        ],
      },
    ]);
  });

  it('ordered list then paragraph', () => {
    const doc = convert(fp([LINE, { l: true, lt: 'o', li: 1 }], ['one\n'], [LINE, { l: true, lt: 'o', li: 1 }], ['two\n'], ['after']));
    expect(doc.content![0].type).toBe('orderedList');
    expect(doc.content![0].content).toHaveLength(2);
    expect(doc.content![1]).toEqual(para(txt('after')));
  });

  it('task list checked', () => {
    const doc = convert(fp([LINE, { l: true, lt: 't', li: 1 }], ['todo\n'], [LINE, { l: true, lt: 'tc', li: 1 }], ['done']));
    expect(doc.content).toEqual([
      {
        type: 'taskList',
        content: [
          { type: 'taskItem', attrs: { checked: false }, content: [para(txt('todo'))] },
          { type: 'taskItem', attrs: { checked: true }, content: [para(txt('done'))] },
        ],
      },
    ]);
  });

  it('indent or alignment without a list is a plain paragraph', () => {
    const doc = convert(fp([LINE, { l: true, li: 2, la: 'center' }], ['middle']));
    expect(doc.content).toEqual([para(txt('middle'))]);
  });

  it('image becomes a link', () => {
    const doc = convert(fp(['see '], [ENT, { ent: 'img', ent_src: 'https://x.org/a.png' }]));
    expect(doc.content![0].content).toEqual([
      txt('see '),
      txt('[image] https://x.org/a.png', [{ type: 'link', attrs: { href: 'https://x.org/a.png', target: '_blank', rel: 'noopener noreferrer nofollow', class: null } }]),
    ]);
  });

  it('drops javascript: link', () => {
    const doc = convert(fp([ENT, { ent: 'img', ent_src: 'javascript:alert(1)' }]));
    expect(doc.content![0].content).toEqual([txt('[image]')]);
  });

  it('data: image becomes a label only', () => {
    const doc = convert(fp([ENT, { ent: 'img', ent_src: 'data:image/png;base64,AAAA' }]));
    expect(doc.content![0].content).toEqual([txt('[image]')]);
  });
});
