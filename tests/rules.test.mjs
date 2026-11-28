import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { ref, get, set, remove, update } from 'firebase/database';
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
console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup(); process.exit(fail ? 1 : 0);
