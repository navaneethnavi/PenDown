import type { Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import TextStyle from '@tiptap/extension-text-style';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import TextAlign from '@tiptap/extension-text-align';
import { FontSize, SafeHighlight, TextColor } from './styleAttrs';
import { PenCodeBlock } from './codeBlock';

/** Block alignments the editor offers; "left" is the default and is not written out. */
export const ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const;
export type Alignment = (typeof ALIGNMENTS)[number];

/** The Yjs field the editor's Collaboration extension and the migration both use. */
export const YDOC_FIELD = 'default';

const SAFE_LINK = /^(https?:|mailto:)/i;
const LINK_REL = 'noopener noreferrer nofollow';

/**
 * Links always open in a new tab with a safe rel, and never carry a class from
 * page content (a class could pin a link over the page, e.g. "toast").
 */
const SafeLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      target: { default: '_blank', parseHTML: () => '_blank', renderHTML: () => ({ target: '_blank' }) },
      rel: { default: LINK_REL, parseHTML: () => LINK_REL, renderHTML: () => ({ rel: LINK_REL }) },
      class: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
    };
  },
});

/**
 * Text alignment that checks the stored value on render as well as on parse:
 * a crafted Yjs update could hold any string, and it must never reach a style
 * attribute. The default (left) writes no style, so right-to-left text stays right.
 */
const SafeTextAlign = TextAlign.extend({
  addGlobalAttributes() {
    return (this.parent?.() ?? []).map((g) => ({
      ...g,
      attributes: {
        textAlign: {
          ...g.attributes.textAlign,
          renderHTML: (a: { textAlign?: unknown }) =>
            isAlignment(a.textAlign) && a.textAlign !== 'left' ? { style: `text-align: ${a.textAlign}` } : {},
        },
      },
    }));
  },
});

export const isAlignment = (v: unknown): v is Alignment => (ALIGNMENTS as readonly unknown[]).includes(v);

export const isSafeHref = (href: string) => SAFE_LINK.test(href.trim());

/**
 * The one list of editor extensions. The editor and the migration both use it,
 * so migrated pages always fit the editor's schema.
 */
export function baseExtensions(): Extensions {
  return [
    StarterKit.configure({ history: false, codeBlock: false }), // Yjs has its own undo
    PenCodeBlock,
    Underline,
    SafeLink.configure({
      autolink: true,
      openOnClick: false,
      isAllowedUri: (url) => isSafeHref(url),
    }),
    TextStyle,
    TextColor,
    FontSize,
    SafeHighlight.configure({ multicolor: true }),
    TaskList,
    TaskItem.configure({ nested: true }),
    // Only these four values are ever parsed or rendered, so page content cannot inject CSS.
    SafeTextAlign.configure({ types: ['heading', 'paragraph'], alignments: [...ALIGNMENTS], defaultAlignment: 'left' }),
  ];
}
