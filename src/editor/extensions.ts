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
    Link.configure({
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
