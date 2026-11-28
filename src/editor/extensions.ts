import type { Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import TextStyle from '@tiptap/extension-text-style';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { FontSize, SafeHighlight, TextColor } from './styleAttrs';
import { PenCodeBlock } from './codeBlock';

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
  ];
}
