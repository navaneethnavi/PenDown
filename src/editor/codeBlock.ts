import CodeBlock from '@tiptap/extension-code-block';
import type { Node as PMNode } from '@tiptap/pm/model';
import { copyText } from './clipboard';

const SAFE_LANG = /^[a-z0-9+#-]{1,20}$/i;
const SHELL = new Set(['shell', 'bash', 'sh', 'zsh', 'console']);

export const safeLang = (lang: unknown): string => (typeof lang === 'string' && SAFE_LANG.test(lang) ? lang.toLowerCase() : '');

/**
 * Code / command block: monospace, a Copy button, and for shell blocks a "$"
 * at the start of each line that is shown but never copied (spec §5.5).
 */
export const PenCodeBlock = CodeBlock.extend({
  addNodeView() {
    return ({ node }) => {
      let current: PMNode = node;
      const pre = document.createElement('pre');
      pre.className = 'code-block';

      const prompt = document.createElement('span');
      prompt.className = 'prompt';
      prompt.contentEditable = 'false';
      prompt.setAttribute('aria-hidden', 'true');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy';
      btn.contentEditable = 'false';
      btn.textContent = 'Copy';
      btn.setAttribute('aria-label', 'Copy code');

      const code = document.createElement('code');
      pre.append(btn, prompt, code);

      const render = () => {
        const lang = safeLang(current.attrs.language);
        pre.dataset.lang = lang;
        const isShell = SHELL.has(lang);
        prompt.hidden = !isShell;
        prompt.textContent = isShell ? Array(current.textContent.split('\n').length).fill('$').join('\n') : '';
      };
      render();

      let resetTimer: ReturnType<typeof setTimeout> | undefined;
      btn.addEventListener('mousedown', (e) => e.preventDefault()); // keep the text cursor where it is
      btn.addEventListener('click', () => {
        copyText(current.textContent).then(
          () => (btn.textContent = 'Copied'),
          () => (btn.textContent = 'Copy failed'),
        );
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => (btn.textContent = 'Copy'), 1500);
      });

      return {
        dom: pre,
        contentDOM: code,
        update(n) {
          if (n.type !== current.type) return false;
          current = n;
          render();
          return true;
        },
        ignoreMutation(m) {
          return !code.contains(m.target);
        },
        stopEvent(e) {
          return btn.contains(e.target as Node);
        },
        destroy() {
          clearTimeout(resetTimer);
        },
      };
    };
  },
});
