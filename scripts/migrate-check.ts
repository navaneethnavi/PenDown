// Local-only check: converts every old page in a database export, writes nothing.
// Prints counts and page *numbers* only (never page names or text; the export holds real data).
// Run: npx tsx scripts/migrate-check.ts <path-to-export.json>
import { readFileSync } from 'node:fs';
import { getSchema, type JSONContent } from '@tiptap/core';
import { baseExtensions } from '../src/editor/extensions';
import { replayFirepad } from '../src/migrate/firepadDoc';
import { firepadToTiptap } from '../src/migrate/toTiptap';

const path = process.argv[2];
if (!path) {
  console.error('usage: npx tsx scripts/migrate-check.ts <export.json>');
  process.exit(2);
}
const data: Record<string, unknown> = JSON.parse(readFileSync(path, 'utf8'));
const schema = getSchema(baseExtensions());

const visibleText = (s: string) => s.replace(/[\uE000\uE001\s]/g, '');
const docText = (n: JSONContent): string =>
  n.type === 'text' ? (n.text ?? '').replace(/^\[image\]( \S+)?/, '') : (n.content ?? []).map(docText).join('');

let ok = 0;
let empty = 0;
let failed = 0;
let textMismatch = 0;
let slowestMs = 0;
let n = 0;
for (const [name, page] of Object.entries(data)) {
  if (name.startsWith('_')) continue;
  n++;
  try {
    const t0 = performance.now();
    const fp = replayFirepad(page as never);
    const json = firepadToTiptap(fp);
    schema.nodeFromJSON(json).check();
    slowestMs = Math.max(slowestMs, performance.now() - t0);
    const want = visibleText(fp.text);
    if (!want) empty++;
    if (visibleText(docText(json)) !== want) textMismatch++;
    ok++;
  } catch (e) {
    failed++;
    console.log(`page #${n} failed: ${(e as Error).message.split('\n')[0]}`);
  }
}
console.log(`pages ${n}: ok ${ok}, failed ${failed}, empty ${empty}, text mismatch ${textMismatch}, slowest ${Math.round(slowestMs)} ms`);
process.exit(failed ? 1 : 0);
