// Two-browser sync against the local database emulator, with the real rules.
// Run: npm run test:sync   (needs Java on PATH)
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectDatabaseEmulator, get, getDatabase, goOffline, ref, set } from 'firebase/database';
import * as Y from 'yjs';
import { rtdbStore } from '../src/sync/rtdbStore';
import { migrateIfNeeded } from '../src/migrate/migrate';
import { yDocToProsemirrorJSON } from 'y-prosemirror';
import { YProvider, type ProviderOpts } from '../src/sync/provider';
import { startPresence, type PresenceState } from '../src/presence';
import { claimPage, setLocked, watchMeta } from '../src/page/meta';
import type { PageMeta } from '../src/page/access';

const env = await initializeTestEnvironment({
  projectId: 'pendown-navi',
  database: { host: '127.0.0.1', port: 9000, rules: readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8') },
});

const PAGE = '-SyncTest' + Date.now().toString(36);
const apps: FirebaseApp[] = [];
let pass = 0;
let fail = 0;

function browser(name: string, opts: Partial<ProviderOpts> = {}) {
  const app = initializeApp({ databaseURL: 'https://pendown-navi.firebaseio.com', projectId: 'pendown-navi' }, name);
  apps.push(app);
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  const doc = new Y.Doc();
  const provider = new YProvider(doc, rtdbStore(db, PAGE), { canCompact: () => false, ...opts });
  return { db, doc, provider, text: () => doc.getText('t').toString() };
}

async function until(cond: () => boolean | Promise<boolean>, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

function check(name: string, ok: boolean) {
  console.log(ok ? 'PASS' : 'FAIL', name);
  ok ? pass++ : fail++;
}

const a = browser('a');
const b = browser('b', { canCompact: () => true, compactAfter: 3 });
await Promise.all([a.provider.ready, b.provider.ready]);

a.doc.getText('t').insert(0, 'hello');
check('B sees what A typed', await until(() => b.text() === 'hello'));

for (const w of [' one', ' two', ' three', ' four']) {
  a.doc.getText('t').insert(a.doc.getText('t').length, w);
  await new Promise((r) => setTimeout(r, 300));
}
check('B sees all of A\'s typing', await until(() => b.text() === 'hello one two three four'));
check('B wrote a snapshot', await until(async () => (await get(ref(b.db, `_v2/${PAGE}/snapshot`))).exists()));

const c = browser('c');
await c.provider.ready;
check('a newcomer loads snapshot + later updates', await until(() => c.text() === 'hello one two three four'));

c.doc.getText('t').insert(0, '> ');
check('A sees the newcomer\'s edit', await until(() => a.text() === '> hello one two three four'));

// --- migration of an old Firepad page, under the real rules ---
const OLD = '-OldFirepad' + Date.now().toString(36);
await env.withSecurityRulesDisabled((ctx) =>
  set(ref(ctx.database('http://127.0.0.1:9000?ns=pendown-navi'), OLD), {
    history: { A0: { a: 'u1', o: [{ b: true }, 'Old page'], t: 1 }, A1: { a: 'u1', o: [8, ' text'], t: 2 } },
  }),
);
const m1 = rtdbStore(a.db, OLD);
const m2 = rtdbStore(b.db, OLD);
const kinds = await Promise.all([migrateIfNeeded(m1, 'ca', { pollMs: 100 }), migrateIfNeeded(m2, 'cb', { pollMs: 100 })]);
check('one browser migrates, the other waits', kinds.sort().join() === 'migrated,waited');
const mdoc = new Y.Doc();
const mp = new YProvider(mdoc, m1, { canCompact: () => false });
await mp.ready;
const json = JSON.stringify(yDocToProsemirrorJSON(mdoc, 'default'));
const joined = [...json.matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]).join('');
check('migrated page has the old text', joined === 'Old page text');
check('migrated page keeps bold', json.includes('"bold"'));
check('meta marks it migrated', (await get(ref(a.db, `_v2/${OLD}/meta/migratedFrom`))).val() === 'firepad');
check('old data untouched', (await get(ref(a.db, `${OLD}/history/A1`))).val()?.o?.[1] === ' text');
check('opening again is plain v2', (await migrateIfNeeded(m1, 'ca')) === 'v2');
mp.destroy();

// --- presence: live viewer count ---
const PP = '-Presence' + Date.now().toString(36);
const seen: PresenceState[] = [];
const pa = startPresence(a.db, PP, 'cidA', 'editor');
pa.onChange((s) => seen.push(s));
const pb = startPresence(b.db, PP, 'cidB', 'viewer');
check('two people present', await until(() => pa.state().count === 2));
check('one editor among them', pa.state().editors === 1);
pb.stop();
check('count drops when one leaves', await until(() => pa.state().count === 1));
check('onChange was called', seen.length > 0);
pa.stop();

// --- Phase 2: claim and lock, seen by others; locked page refuses visitors' edits ---
const LP = '-LockPage' + Date.now().toString(36);
const NS = 'http://127.0.0.1:9000?ns=pendown-navi';
await env.withSecurityRulesDisabled((ctx) => set(ref(ctx.database(NS), '_config/teachers/teacherUid'), true));
const teacherDb = env.authenticatedContext('teacherUid').database(NS) as unknown as Parameters<typeof claimPage>[0];
const metas: PageMeta[] = [];
const offMeta = watchMeta(a.db, LP, (m) => metas.push(m));
check('meta starts empty', await until(() => metas.length > 0 && metas[metas.length - 1].owner === null && !metas[metas.length - 1].locked));
await claimPage(teacherDb, LP, 'teacherUid');
await setLocked(teacherDb, LP, true);
check('others see the page claimed and locked', await until(() => {
  const m = metas[metas.length - 1];
  return m.owner === 'teacherUid' && m.locked;
}));
let refused = false;
await rtdbStore(a.db, LP).pushUpdate('AAE=').catch(() => (refused = true));
check("a visitor's edit is refused on a locked page", refused);
await setLocked(teacherDb, LP, false);
check('others see it unlocked', await until(() => metas[metas.length - 1].locked === false));
offMeta();

for (const x of [a, b, c]) {
  x.provider.destroy();
  goOffline(x.db);
}
await Promise.all(apps.map((app) => deleteApp(app)));
await env.cleanup();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
