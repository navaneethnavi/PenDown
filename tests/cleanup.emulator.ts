// Cleanup report against the local database emulator (real REST calls).
// Run: npm run test:cleanup   (needs Java on PATH)
import { spawnSync } from 'node:child_process';
import { restDb } from '../scripts/cleanup/db';
import { runCleanup } from '../scripts/cleanup/run';
import { fixture, NOW } from './unit/cleanupIds';

const host = process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? '127.0.0.1:9000';
const base = `http://${host}`;
const NS = 'pendown-navi';
let pass = 0;
let fail = 0;

function check(name: string, ok: boolean): void {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
}

async function rest(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${base}/${path}.json?ns=${NS}`, {
    method,
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return res.json();
}

const seed = async () => {
  const f = fixture();
  await rest('PUT', '', f.data);
  return f;
};

function runMain(dryRun: string): { out: string; code: number | null } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/cleanup/main.ts'], {
    encoding: 'utf8',
    env: { ...process.env, DRY_RUN: dryRun, FIREBASE_DATABASE_EMULATOR_HOST: host, FIREBASE_SERVICE_ACCOUNT: '' },
  });
  return { out: `${r.stdout}\n${r.stderr}`, code: r.status };
}

const db = restDb({ baseUrl: base, ns: NS, token: async () => 'owner' });

// 1. Dry run changes nothing.
let f = await seed();
const before = JSON.stringify(await rest('GET', ''));
let c = await runCleanup(db, { dryRun: true, now: NOW });
check('dry run: nothing changed', JSON.stringify(await rest('GET', '')) === before);
check('dry run: 3 stale, 3 prunable updates', c.stale === 3 && c.prunableUpdates === 3 && c.deleted === 0);
check('dry run: kept counts', c.keptCustom === 2 && c.keptOwned === 1 && c.keptRecent === 2);

// 2. Delete mode.
c = await runCleanup(db, { dryRun: false, now: NOW });
const after = await rest('GET', '');
check('delete: 3 deleted, 3 pruned', c.deleted === 3 && c.prunedUpdates === 3);
check('delete: stale v1 page gone', after[f.v1Stale] === undefined && after[f.both] === undefined);
check('delete: stale v2 pages gone', after._v2[f.v2Stale] === undefined && after._v2[f.both] === undefined);
check('delete: owned and custom kept', after._v2[f.owned] !== undefined && after.oldcustom !== undefined && after._config !== undefined);
check(
  'delete: only covered old updates pruned',
  JSON.stringify(Object.keys(after._v2.maths.updates).sort()) === JSON.stringify([f.freshBefore, f.upTo, f.after].sort()) &&
    JSON.stringify(Object.keys(after._v2[f.recent].updates)) === JSON.stringify([f.recentUpTo]),
);

// 3. The script itself prints counts only, in both modes.
for (const mode of ['true', 'false']) {
  f = await seed();
  const ids = [f.v1Stale, f.v2Stale, f.both, f.owned, f.recent, 'maths', 'oldcustom'];
  const r = runMain(mode);
  check(`main (DRY_RUN=${mode}): exit 0`, r.code === 0);
  check(`main (DRY_RUN=${mode}): header`, r.out.includes(mode === 'true' ? 'DRY RUN' : '— DELETE'));
  check(`main (DRY_RUN=${mode}): no page ids in output`, ids.every((id) => !r.out.includes(id)));
  if (mode === 'true') console.log(r.out.trim());
}

await rest('PUT', '', null);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
