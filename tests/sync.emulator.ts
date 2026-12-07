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
import * as classDb from '../src/class/classDb';
import { pollCounts } from '../src/class/model';
import type { ClassState } from '../src/class/model';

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

// --- Phase 3: class tools ---
const CP = '-ClassPage' + Date.now().toString(36);
const tdb = teacherDb as unknown as Parameters<typeof classDb.startPoll>[0];
const plain = (name: string) => {
  const app = initializeApp({ databaseURL: 'https://pendown-navi.firebaseio.com', projectId: 'pendown-navi' }, name);
  apps.push(app);
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  return db;
};
const s1 = plain('stu1');
const s2 = plain('stu2');
const s3 = plain('stu3');
const watcher = plain('watch');
let cs: ClassState | null = null;
const offClass = classDb.watchClass(watcher, CP, (s) => (cs = s));
let offset: number | null = null;
const offOff = classDb.watchServerOffset(watcher, (o) => (offset = o));
check('server offset is reported', await until(() => typeof offset === 'number'));
offOff();
await claimPage(tdb, CP, 'teacherUid');
await setLocked(tdb, CP, true);
let badDraft = '';
await classDb.startPoll(tdb, CP, '  ', ['x', 'y']).catch((e) => (badDraft = e instanceof Error ? e.message : 'not an Error'));
check('invalid poll draft rejects with its error', badDraft === 'Write a question.');
await classDb.startPoll(tdb, CP, '2+2?', ['3', '4']);
check('watcher sees the poll', await until(() => cs?.poll?.q === '2+2?' && cs.poll.open && cs.poll.opts.length === 2));
await classDb.vote(s1, CP, 'aaaaaaaaaaaaaaa1', cs!.poll!.id, 'b');
await classDb.vote(s2, CP, 'aaaaaaaaaaaaaaa2', cs!.poll!.id, 'b');
check('two votes counted', await until(() => cs !== null && pollCounts(cs).find((r) => r.key === 'b')?.count === 2));
await classDb.vote(s2, CP, 'aaaaaaaaaaaaaaa2', cs!.poll!.id, 'a');
check('changing a vote replaces it', await until(() => cs !== null && pollCounts(cs).map((r) => r.count).join() === '1,1'));
await classDb.closePoll(tdb, CP);
check('closed poll is seen closed', await until(() => cs?.poll?.open === false));
let closedVote = false;
await classDb.vote(s3, CP, 'aaaaaaaaaaaaaaa3', cs!.poll!.id, 'a').catch(() => (closedVote = true));
check('vote on a closed poll rejects', closedVote);
await classDb.clearPoll(tdb, CP);
check('clearing removes poll and votes', await until(() => cs?.poll === null && Object.keys(cs.votes).length === 0));
let badMin = '';
await classDb.startTimer(tdb, CP, 0).catch((e) => (badMin = e instanceof Error ? e.message : 'not an Error'));
check('invalid timer minutes reject', badMin !== '' && badMin !== 'not an Error');
await classDb.startTimer(tdb, CP, 5);
check('timer is seen', await until(() => cs?.timer?.ms === 300000));
await classDb.stopTimer(tdb, CP);
check('timer is removed', await until(() => cs?.timer === null));

await classDb.setQaOpen(tdb, CP, true);
check('Q&A open is seen', await until(() => cs?.qaOpen === true));
await classDb.askQuestion(s1, CP, 'aaaaaaaaaaaaaaa1', 'What is 2+2?');
check('question arrives', await until(() => cs?.questions.length === 1 && cs.questions[0].q === 'What is 2+2?'));
let secondAsk = false;
await classDb.askQuestion(s1, CP, 'aaaaaaaaaaaaaaa1', 'again').catch(() => (secondAsk = true));
check('second question within 30 s rejects', secondAsk);
await classDb.markQuestion(tdb, CP, cs!.questions[0].id, 'answered');
check('teacher marks a question answered', await until(() => cs?.questions[0]?.state === 'answered'));
await classDb.markQuestion(tdb, CP, cs!.questions[0].id, null);
check('teacher clears the mark', await until(() => cs?.questions[0]?.state === ''));

await classDb.setHandsOpen(tdb, CP, true);
await classDb.raiseHand(s3, CP, 'aaaaaaaaaaaaaaa3', 'Sam');
check('raised hand is seen', await until(() => cs?.hands.length === 1 && cs.hands[0].name === 'Sam'));
await classDb.lowerHand(s3, CP, 'aaaaaaaaaaaaaaa3');
check('lowered hand disappears', await until(() => cs?.hands.length === 0));
await classDb.raiseHand(s3, CP, 'aaaaaaaaaaaaaaa3', 'Sam');
check('hand raised again', await until(() => cs?.hands.length === 1));
goOffline(s3);
check('hand disappears when the student disconnects', await until(() => cs?.hands.length === 0));
await classDb.setHandsOpen(tdb, CP, false);
check('closing hands closes the list', await until(() => cs?.handsOpen === false && cs.hands.length === 0));
await classDb.clearHands(tdb, CP);

await setLocked(tdb, CP, false);
let unlockedVote = false;
await classDb.vote(s1, CP, 'aaaaaaaaaaaaaaa1', 'x', 'a').catch(() => (unlockedVote = true));
check('vote rejects once the page is unlocked', unlockedVote);
offClass();

for (const x of [a, b, c]) {
  x.provider.destroy();
  goOffline(x.db);
}
await Promise.all(apps.map((app) => deleteApp(app)));
await env.cleanup();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
