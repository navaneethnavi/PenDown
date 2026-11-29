/**
 * Rebuilds an old Firepad page (checkpoint + history) into text plus
 * per-character attributes, the way Firepad itself loaded it.
 * Ported from the original firepad.min.js (TextOperation + monitorHistory_).
 */

export type Attrs = Record<string, string | number | boolean>;

export interface FirepadDoc {
  text: string;
  /** One entry per character of `text`. */
  attrs: Attrs[];
}

export interface FirepadPage {
  checkpoint?: unknown;
  history?: Record<string, unknown>;
}

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function revisionToId(n: number): string {
  if (n === 0) return 'A0';
  let digits = '';
  while (n > 0) {
    const d = n % ALPHABET.length;
    digits = ALPHABET[d] + digits;
    n = (n - d) / ALPHABET.length;
  }
  return ALPHABET[digits.length + 9] + digits;
}

export function revisionFromId(id: string): number {
  let n = 0;
  for (const ch of id.slice(1)) n = n * ALPHABET.length + ALPHABET.indexOf(ch);
  return n;
}

type Op =
  | { kind: 'retain'; n: number; attrs: Attrs }
  | { kind: 'insert'; text: string; attrs: Attrs }
  | { kind: 'delete'; n: number };

/** Firebase may hand back an array as an object with "0", "1", … keys. */
function asArray(o: unknown): unknown[] | null {
  if (Array.isArray(o)) return o;
  if (o && typeof o === 'object') {
    const keys = Object.keys(o);
    if (keys.every((k) => /^\d+$/.test(k))) {
      return keys.sort((a, b) => +a - +b).map((k) => (o as Record<string, unknown>)[k]);
    }
  }
  return null;
}

/** TextOperation.fromJSON: an attributes object applies to the next item. */
function parseOps(json: unknown): Op[] | null {
  const arr = asArray(json);
  if (!arr) return null;
  const ops: Op[] = [];
  for (let i = 0; i < arr.length; i++) {
    let item = arr[i];
    let attrs: Attrs = {};
    if (item && typeof item === 'object') {
      attrs = item as Attrs;
      item = arr[++i];
    }
    if (typeof item === 'number') {
      if (item > 0) ops.push({ kind: 'retain', n: item, attrs });
      else if (item < 0) ops.push({ kind: 'delete', n: -item });
    } else if (typeof item === 'string') {
      ops.push({ kind: 'insert', text: item, attrs });
    } else {
      return null;
    }
  }
  return ops;
}

function baseLength(ops: Op[]): number {
  let n = 0;
  for (const op of ops) if (op.kind !== 'insert') n += op.n;
  return n;
}

const EMPTY: Attrs = Object.freeze({}) as Attrs;

function cleanAttrs(a: Attrs): Attrs {
  const out: Attrs = {};
  let any = false;
  for (const k in a) {
    if (a[k] !== false) {
      out[k] = a[k];
      any = true;
    }
  }
  return any ? out : EMPTY;
}

/** TextOperation.apply with attributes. Caller has checked the base length. */
function apply(doc: FirepadDoc, ops: Op[]): FirepadDoc {
  // Build from slices (native copies) so long pages with many small edits stay fast.
  const parts: string[] = [];
  const chunks: Attrs[][] = [];
  let pos = 0;
  for (const op of ops) {
    if (op.kind === 'retain') {
      parts.push(doc.text.slice(pos, pos + op.n));
      const old = doc.attrs.slice(pos, pos + op.n);
      chunks.push(Object.keys(op.attrs).length ? old.map((a) => cleanAttrs({ ...a, ...op.attrs })) : old);
      pos += op.n;
    } else if (op.kind === 'insert') {
      parts.push(op.text);
      chunks.push(new Array<Attrs>(op.text.length).fill(cleanAttrs(op.attrs)));
    } else {
      pos += op.n;
    }
  }
  return { text: parts.join(''), attrs: ([] as Attrs[]).concat(...chunks) };
}

/** parseRevision_: needs a string author and an op that fits the current text. */
function tryApply(doc: FirepadDoc, entry: unknown): FirepadDoc | null {
  if (!entry || typeof entry !== 'object') return null;
  const e = entry as { a?: unknown; o?: unknown };
  if (typeof e.a !== 'string' || typeof e.o !== 'object' || e.o === null) return null;
  const ops = parseOps(e.o);
  if (!ops || baseLength(ops) !== doc.text.length) return null;
  return apply(doc, ops);
}

export function replayFirepad(page: FirepadPage): FirepadDoc {
  const history = page.history ?? {};
  let doc: FirepadDoc = { text: '', attrs: [] };
  let rev = 0;

  const cp = page.checkpoint as { id?: unknown; o?: unknown; a?: unknown } | undefined;
  const pending: Record<string, unknown> = { ...history };
  if (cp && typeof cp.id === 'string' && cp.o != null && cp.a != null) {
    rev = revisionFromId(cp.id);
    pending[cp.id] = { o: cp.o, a: cp.a };
  }

  // handleInitialRevisions_: apply in order, skip invalid ones, stop at the first gap.
  for (let id = revisionToId(rev); pending[id] != null; id = revisionToId(++rev)) {
    doc = tryApply(doc, pending[id]) ?? doc;
  }
  return doc;
}
