import { describe, expect, it } from 'vitest';
import { generateHTML, type JSONContent } from '@tiptap/core';
import { baseExtensions } from '../../src/editor/extensions';
import { isSafeColor, normFontSize } from '../../src/editor/styleAttrs';

const html = (marks: NonNullable<JSONContent['marks']>) =>
  generateHTML({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks }] }] }, baseExtensions());

describe('safe style values', () => {
  it('accepts plain colors', () => {
    for (const c of ['red', '#f00', '#ff000080', 'rgb(1, 2, 3)', 'rgba(1,2,3,0.5)']) expect(isSafeColor(c)).toBe(true);
  });
  it('rejects css tricks', () => {
    for (const c of ['red;position:fixed', 'url(x)', 'red}', '', null, 5]) expect(isSafeColor(c)).toBe(false);
  });
  it('normalises font sizes', () => {
    expect(normFontSize(18)).toBe('18px');
    expect(normFontSize('24px')).toBe('24px');
    expect(normFontSize('1.5em')).toBe('1.5em');
    expect(normFontSize('12px;color:red')).toBeNull();
    expect(normFontSize('9999px')).toBeNull();
  });
});

describe('rendering never outputs unsafe css', () => {
  it('drops a bad text color', () => {
    const out = html([{ type: 'textStyle', attrs: { color: 'red;position:fixed;inset:0', fontSize: null } }]);
    expect(out).not.toContain('position');
  });
  it('drops a bad font size', () => {
    const out = html([{ type: 'textStyle', attrs: { color: null, fontSize: '1px;background:url(https://evil)' } }]);
    expect(out).not.toContain('evil');
  });
  it('drops a bad highlight color', () => {
    const out = html([{ type: 'highlight', attrs: { color: 'red;background-image:url(https://evil)' } }]);
    expect(out).not.toContain('evil');
  });
  it('keeps good values', () => {
    const out = html([{ type: 'textStyle', attrs: { color: 'red', fontSize: '24px' } }]);
    expect(out).toContain('color: red');
    expect(out).toContain('font-size: 24px');
  });
});
