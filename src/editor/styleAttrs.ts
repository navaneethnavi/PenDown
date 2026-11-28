import { Extension } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import '@tiptap/extension-text-style';

/**
 * Text color, font size and highlight, with every value checked before it
 * becomes CSS. Page content comes from anyone with the link, so a crafted
 * value like "red;position:fixed" must never reach a style attribute.
 */

const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\(\s*[0-9.]+%?\s*,\s*[0-9.]+%?\s*,\s*[0-9.]+%?\s*(,\s*[0-9.]+\s*)?\))$/i;

export function isSafeColor(v: unknown): v is string {
  return typeof v === 'string' && COLOR.test(v.trim());
}

/** Largest allowed size per unit (a bigger one could cover the whole screen). */
const MAX_FONT_SIZE: Record<string, number> = { px: 200, pt: 150, em: 10, rem: 10, '%': 1000 };

/** "18" / 18 → "18px"; "24px", "1.5em", "120%" kept; anything else → null. */
export function normFontSize(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  const m = /^([0-9]+(?:\.[0-9]+)?)(px|pt|em|rem|%)?$/.exec(s);
  if (!m || parseFloat(m[1]) > MAX_FONT_SIZE[m[2] ?? 'px']) return null;
  return m[2] ? s : `${s}px`;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    textColor: {
      setColor: (color: string) => ReturnType;
      unsetColor: () => ReturnType;
    };
    fontSize: {
      setFontSize: (size: string) => ReturnType;
      unsetFontSize: () => ReturnType;
    };
  }
}

const cssValue = (el: HTMLElement, prop: string) => el.style.getPropertyValue(prop).replace(/['"]+/g, '') || null;

export const TextColor = Extension.create({
  name: 'textColor',
  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          color: {
            default: null,
            parseHTML: (el) => cssValue(el, 'color'),
            renderHTML: (a) => (isSafeColor(a.color) ? { style: `color: ${a.color}` } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setColor:
        (color) =>
        ({ chain }) =>
          chain().setMark('textStyle', { color }).run(),
      unsetColor:
        () =>
        ({ chain }) =>
          chain().setMark('textStyle', { color: null }).removeEmptyTextStyle().run(),
    };
  },
});

export const FontSize = Extension.create({
  name: 'fontSize',
  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (el) => normFontSize(cssValue(el, 'font-size')),
            renderHTML: (a) => {
              const size = normFontSize(a.fontSize);
              return size ? { style: `font-size: ${size}` } : {};
            },
          },
        },
      },
    ];
  },
  addCommands() {
    return {
      setFontSize:
        (size) =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontSize: size }).run(),
      unsetFontSize:
        () =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run(),
    };
  },
});

export const SafeHighlight = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-color') || cssValue(el, 'background-color'),
        renderHTML: (a: { color?: unknown }) =>
          isSafeColor(a.color) ? { 'data-color': a.color, style: `background-color: ${a.color}; color: inherit` } : {},
      },
    };
  },
});
