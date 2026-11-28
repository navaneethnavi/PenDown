// Two-browser sync against the local database emulator, with the real rules.
// Run: npm run test:sync   (needs Java on PATH)
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectDatabaseEmulator, get, getDatabase, goOffline, ref } from 'firebase/database';
import * as Y from 'yjs';
import { rtdbStore } from '../src/sync/rtdbStore';
import { YProvider, type ProviderOpts } from '../src/sync/provider';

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

for (const x of [a, b, c]) {
  x.provider.destroy();
  goOffline(x.db);
}
await Promise.all(apps.map((app) => deleteApp(app)));
await env.cleanup();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
