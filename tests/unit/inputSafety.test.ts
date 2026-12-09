import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkName, checkPollDraft, checkQuestion, cleanText, EMPTY_CLASS, parseClass } from '../../src/class/model';
import { buildStudentView, type StudentActions } from '../../src/class/studentView';
import { buildTeacherView, type TeacherActions } from '../../src/class/teacherView';

const HOSTILE = [
  '<img src=x onerror=alert(1)>',
  '<script>alert(1)</script>',
  '"><svg onload=alert(1)>',
  'javascript:alert(1)',
  '$(rm -rf /); `id`',
];

describe('cleanText', () => {
  it('removes control, bidi-override and zero-width characters', () => {
    expect(cleanText('Ann‮eb‬')).toBe('Anneb');
    expect(cleanText('a\u0000b\u0007c\u009Fd')).toBe('abcd');
    expect(cleanText('x​y⁦z⁩﻿')).toBe('xyz');
  });
  it('turns line breaks and tabs into single spaces', () => {
    expect(cleanText('one\ntwo\r\nthree\tfour')).toBe('one two three four');
  });
  it('keeps normal text, accents and emoji', () => {
    expect(cleanText('José — 2+2? 👍 नमस्ते')).toBe('José — 2+2? 👍 नमस्ते');
  });
});

describe('input checks clean before saving', () => {
  it('name, question and poll text', () => {
    expect(checkName(' Bob‮ ')).toEqual({ ok: true, name: 'Bob' });
    expect(checkName('​​')).toEqual({ ok: false, error: 'Type your name.' });
    expect(checkQuestion('Why?\u0000\nReally')).toEqual({ ok: true, q: 'Why? Really' });
    expect(checkPollDraft('Q‮', ['a​', 'b'])).toEqual({ ok: true, q: 'Q', opts: ['a', 'b'] });
  });
});

describe('database text is cleaned when read', () => {
  it('parseClass cleans names, questions and poll text written by any client', () => {
    const s = parseClass({
      poll: { id: 'p', q: 'Q‮', open: true, opts: { a: 'A\u0007', b: 'B' } },
      hands: { open: true, list: { s1: { n: 'Eve‮txt.exe', t: 1 } } },
      qa: { open: true, items: { q1: { q: 'Hi​', by: 's1', t: 1 } } },
    });
    expect(s.poll?.q).toBe('Q');
    expect(s.poll?.opts[0].text).toBe('A');
    expect(s.hands[0].name).toBe('Evetxt.exe');
    expect(s.questions[0].q).toBe('Hi');
  });
});

describe('hostile text is shown as text, never run', () => {
  let host: HTMLElement;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.replaceChildren(host);
  });

  const state = () => ({
    ...EMPTY_CLASS,
    poll: { id: 'p', q: HOSTILE[0], open: true, opts: HOSTILE.slice(1, 3).map((t, i) => ({ key: (['a', 'b'] as const)[i], text: t })) },
    handsOpen: true,
    hands: HOSTILE.map((n, i) => ({ sid: `s${i}`, name: n, t: i })),
    qaOpen: true,
    questions: HOSTILE.map((q, i) => ({ id: `q${i}`, q, by: `s${i}`, t: i, state: '' as const })),
  });
  const noMarkup = () => {
    expect(host.querySelectorAll('img, script, svg, iframe, object, embed').length).toBe(0);
    expect([...host.querySelectorAll('*')].some((e) => [...e.attributes].some((a) => a.name.startsWith('on')))).toBe(false);
    for (const h of HOSTILE) expect(host.textContent).toContain(h);
  };

  it('host view', () => {
    const v = buildTeacherView(host, {} as TeacherActions, { announce: vi.fn() });
    v.update(state(), true);
    noMarkup();
  });

  it('audience view', () => {
    const v = buildStudentView(host, {} as StudentActions, {
      sid: 's0', display: false, savedName: () => '', saveName: () => {}, announce: vi.fn(), now: () => 0,
    });
    v.update(state(), true);
    noMarkup();
  });
});

describe('source rules', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
    });

  it('no HTML-string or code-string sinks in the app (one fixed header template allowed)', () => {
    const bad = /\.innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(|createContextualFragment/;
    const hits = files('src').filter((f) => bad.test(readFileSync(f, 'utf8')));
    expect(hits.map((f) => f.replace(/\\/g, '/'))).toEqual(['src/ui/header.ts']);
    const header = readFileSync('src/ui/header.ts', 'utf8');
    const template = header.slice(header.indexOf('host.innerHTML = `'), header.indexOf('`;', header.indexOf('host.innerHTML = `')));
    // Only a build-time constant is interpolated into the header template.
    expect(template.match(/\$\{[^}]*\}/g)).toEqual(['${import.meta.env.BASE_URL}']);
  });
});
