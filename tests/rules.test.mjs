import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { ref, get, set, remove, update, push, serverTimestamp, runTransaction } from 'firebase/database';
const env = await initializeTestEnvironment({ projectId: 'pendown-navi',
  database: { host: '127.0.0.1', port: 9000, rules: readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8') } });
const db = env.unauthenticatedContext().database('http://127.0.0.1:9000?ns=pendown-navi');
const P = '-P7VNPuW5BBd6XzdiqkP';
let pass = 0, fail = 0;
async function t(name, p) { try { await p; console.log('PASS', name); pass++; } catch (e) { console.log('FAIL', name, '-', e.message.split('\n')[0]); fail++; } }
await env.withSecurityRulesDisabled(c => set(ref(c.database('http://127.0.0.1:9000?ns=pendown-navi'), P + '/history/A0'), { a: 'u1', o: ['hello'], t: 1 }));

console.log('-- normal Firepad use must work --');
await t('read a page by its link', assertSucceeds(get(ref(db, P))));
await t('add a new history entry (typing)', assertSucceeds(set(ref(db, P + '/history/A1'), { a: 'u1', o: [5, ' world'], t: 2 })));
await t('save a checkpoint', assertSucceeds(set(ref(db, P + '/checkpoint'), { a: 'u1', o: ['hello world'], id: 'A1' })));
await t('set own cursor', assertSucceeds(set(ref(db, P + '/users/u1/cursor'), { position: 3, selectionEnd: 3 })));
await t('set own color', assertSucceeds(set(ref(db, P + '/users/u1/color'), '#ff7f50')));
await t('remove cursor on disconnect', assertSucceeds(remove(ref(db, P + '/users/u1/cursor'))));
await t('one-letter page (#a)', assertSucceeds(set(ref(db, 'a/history/A0'), { a: 'u3', o: ['x'], t: 1 })));
await t('create a renamed page (#python-class)', assertSucceeds(set(ref(db, 'python-class/history/A0'), { a: 'u2', o: ['hi'], t: 1 })));

console.log('-- attacks must be blocked --');
await t('list all pages (read root)', assertFails(get(ref(db, '/'))));
await t('wipe whole database', assertFails(remove(ref(db, '/'))));
await t('delete a whole page', assertFails(remove(ref(db, P))));
await t('overwrite existing history (rewrite past text)', assertFails(set(ref(db, P + '/history/A0'), { a: 'evil', o: ['pwned'], t: 3 })));
await t('delete history', assertFails(remove(ref(db, P + '/history'))));
await t('delete checkpoint', assertFails(remove(ref(db, P + '/checkpoint'))));
await t('store junk data under a page', assertFails(set(ref(db, P + '/junk'), 'x'.repeat(1000))));
await t('malformed history entry', assertFails(set(ref(db, P + '/history/A9'), { junk: 1 })));
await t('script in cursor color', assertFails(set(ref(db, P + '/users/u1/color'), 'red;}</style><script>')));
await t('very long page name (abuse)', assertFails(set(ref(db, 'x'.repeat(100) + '/history/A0'), { a: 'u', o: [], t: 1 })));
await t('multi-path update that sneaks in a root write', assertFails(update(ref(db), { [P + '/history/A5']: { a: 'u', o: [], t: 1 }, 'other': 1 })));

console.log('-- v2 pages (_v2) must work --');
const V = '_v2/' + P;
const ts = () => serverTimestamp();
await t('v2: read a page', assertSucceeds(get(ref(db, V))));
const up1 = push(ref(db, V + '/updates'), { u: 'AAE=', t: ts() });
await t('v2: push an update', assertSucceeds(up1));
const up2 = push(ref(db, V + '/updates'), { u: 'AAE=', t: ts() });
await up2.catch(() => {});
await t('v2: first snapshot (migration, empty upTo)', assertSucceeds(set(ref(db, V + '/snapshot'), { s: 'AA==', upTo: '', t: ts() })));
await t('v2: snapshot up to an existing update', assertSucceeds(set(ref(db, V + '/snapshot'), { s: 'AA==', upTo: up2.key, t: ts() })));
await t('v2: snapshot up to an earlier update (safe: readers just read more)', assertSucceeds(set(ref(db, V + '/snapshot'), { s: 'AA==', upTo: up1.key, t: ts() })));
await t('v2: take migration lock (transaction)', assertSucceeds(runTransaction(ref(db, V + '/meta/migratedFrom'), cur => cur === null ? 'firepad-pending:c1' : undefined)));
await t('v2: finish migration', assertSucceeds(set(ref(db, V + '/meta/migratedFrom'), 'firepad')));
await t('v2: set created once', assertSucceeds(set(ref(db, V + '/meta/created'), ts())));
await t('v2: bump lastEdit', assertSucceeds(set(ref(db, V + '/meta/lastEdit'), ts())));
await t('v2: join presence', assertSucceeds(set(ref(db, V + '/presence/c1'), { role: 'viewer', t: ts() })));
await t('v2: leave presence', assertSucceeds(remove(ref(db, V + '/presence/c1'))));
await t('v2: remove a stuck migration lock', assertSucceeds((async () => {
  await set(ref(db, '_v2/stuck/meta/migratedFrom'), 'firepad-pending:c9');
  await remove(ref(db, '_v2/stuck/meta/migratedFrom'));
})()));

console.log('-- v2 attacks must be blocked --');
await env.withSecurityRulesDisabled(c => set(ref(c.database('http://127.0.0.1:9000?ns=pendown-navi'), V + '/updates/-K1'), { u: 'AAE=', t: 1 }));
await t('v2: list all pages (read /_v2)', assertFails(get(ref(db, '_v2'))));
await t('v2: read /_config', assertFails(get(ref(db, '_config'))));
await t('v2: make yourself a teacher', assertFails(set(ref(db, '_config/teachers/evil'), true)));
await t('v2: overwrite an existing update', assertFails(set(ref(db, V + '/updates/-K1'), { u: 'AAA=', t: ts() })));
await t('v2: delete all updates', assertFails(remove(ref(db, V + '/updates'))));
await t('v2: snapshot up to an update that does not exist', assertFails(set(ref(db, V + '/snapshot'), { s: 'AA==', upTo: '~~~~', t: ts() })));
await t('v2: empty-upTo snapshot over an existing one', assertFails(set(ref(db, V + '/snapshot'), { s: 'AA==', upTo: '', t: ts() })));
await t('v2: update with a crafted key', assertFails(set(ref(db, V + '/updates/~'), { u: 'AAE=', t: ts() })));
await t('v2: mark migrated without a snapshot', assertFails((async () => {
  await set(ref(db, '_v2/nosnap/meta/migratedFrom'), 'firepad-pending:c7');
  await set(ref(db, '_v2/nosnap/meta/migratedFrom'), 'firepad');
})()));
await t('v2: delete snapshot', assertFails(remove(ref(db, V + '/snapshot'))));
await t('v2: oversized update', assertFails(push(ref(db, V + '/updates'), { u: 'x'.repeat(1000001), t: ts() })));
await t('v2: update with fake time', assertFails(push(ref(db, V + '/updates'), { u: 'AAE=', t: 5 })));
await t('v2: junk under a page', assertFails(set(ref(db, V + '/junk'), 1)));
await t('v2: junk inside an update', assertFails(push(ref(db, V + '/updates'), { u: 'AAE=', t: ts(), x: 1 })));
await t('v2: presence role admin', assertFails(set(ref(db, V + '/presence/c2'), { role: 'admin', t: ts() })));
await t('v2: change created', assertFails(set(ref(db, V + '/meta/created'), ts())));
await t('v2: undo a finished migration', assertFails(remove(ref(db, V + '/meta/migratedFrom'))));
await t('v2: steal migration lock', assertFails(set(ref(db, '_v2/other/meta/migratedFrom'), 'firepad')));
await t('v2: delete whole v2 page', assertFails(remove(ref(db, V))));
await t('v2: old-style write to a _ page', assertFails(set(ref(db, '_x/history/A0'), { a: 'u', o: ['x'], t: 1 })));
console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup(); process.exit(fail ? 1 : 0);
