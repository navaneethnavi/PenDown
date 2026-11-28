import { Editor } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import Placeholder from '@tiptap/extension-placeholder';
import type * as Y from 'yjs';
import { YDOC_FIELD, baseExtensions } from './extensions';

export interface EditorOpts {
  el: HTMLElement;
  doc: Y.Doc;
  editable: boolean;
}

/** The PenDown editor, bound to a Yjs document (live sync is the provider's job). */
export function createEditor({ el, doc, editable }: EditorOpts): Editor {
  return new Editor({
    element: el,
    editable,
    extensions: [
      ...baseExtensions(),
      Collaboration.configure({ document: doc, field: YDOC_FIELD }),
      Placeholder.configure({
        placeholder: ({ node, editor }) =>
          node.type.name === 'heading' ? 'Title' : editor.isEmpty ? 'Start typing… (tip: H1 for a title)' : '',
      }),
    ],
    editorProps: {
      attributes: { class: 'pd-editor', spellcheck: 'true', autocapitalize: 'sentences' },
    },
  });
}
