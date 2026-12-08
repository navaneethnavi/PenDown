# PenDown v2 Phase 3 (Classroom Extras) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a locked page the teacher can run a quick poll, take raised hands, collect questions and show a countdown timer; students take part without signing in.

**Architecture:** All class data lives under `/_v2/<page>/class`. The page owner (signed in, Phase 2) creates, opens and closes things; students write only their own entry, keyed by a random per-browser student id, and only while the page is locked and that feature is open. The database rules enforce this. The client reads the whole `class` subtree with one listener, turns it into a typed state with pure functions, and draws a small "class dock". The dock code and its database calls are a lazy chunk, loaded only on a locked, owned page.

**Tech Stack:** As Phase 2 (Vite, TypeScript, Vitest + jsdom, Tiptap 2, Yjs, Firebase JS SDK 11, database emulator). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-28-pendown-v2-design.md` §5.3, §5.6 (login split), §5.7 (Phase 3). Phase 2 plan: `docs/superpowers/plans/2026-12-07-pendown-v2-phase2.md`.

**Resuming:** tick boxes in this file as tasks finish; every task ends in a commit on branch `phase3` (from `master`). A new session reads this file plus `git log --oneline master..phase3`.

## Decisions (builder's calls; listed for the user to check)

- **Login split unchanged.** Students never sign in. Signing in (Phase 2) is needed only for the teacher, to run class tools. Class tools work only on a **locked** page that has an owner.
- **"One vote per browser"** needs an id that lasts across tabs and reloads, so students are keyed by a **student id** in `localStorage` (`pendown.sid`, 16 chars `[a-z0-9]`), not the per-tab presence `clientId` (sessionStorage). This is still honesty-based: a student who clears storage gets a new id.
- **Raised hands need a name** (otherwise the teacher's list is just anonymous dots). The student types it once when raising a hand (1–40 chars, saved in `localStorage` `pendown.name`). **Questions are anonymous.**
- **Visible to everyone:** the poll question and options; live result bars appear for a student after they vote, and for everyone once the poll is closed. Non-hidden questions are shown to all students (everything under a page is readable by anyone with the link anyway — `SECURITY.md` says so). "Hide" only hides in the app.
- **Hands and Q&A have an open/closed switch** like the poll, so the teacher decides when students may write. Closing hands also clears the list.
- **A new poll replaces the old one** and clears its votes in the same write.
- **Timer** is whole minutes, 1–180. It is stored as a server start time + duration; each client shows `start + ms − serverNow`, using Firebase's `.info/serverTimeOffset`. At zero it shows "Time's up" until the teacher stops it.
- **Large-class polling viewers** (Phase 2 `pollFallback`, off by default) have no live connection, so they don't get class tools. Documented as a known limit.

## Global Constraints

- Free only: Firebase Spark + GitHub Pages. No Firebase Storage. No new dependencies.
- No login for everyday use: creating, typing, copying, exporting, `?view`, Share/QR and presentation stay signed-out. Students never sign in.
- The teacher owns a page via `/_v2/<page>/meta/owner`; every teacher-only write in this phase is checked with `auth != null && auth.uid == root.child('_v2/' + $pageId + '/meta/owner').val()`.
- Every rules change is tested in `tests/rules.test.mjs` and run with `npm run test:rules` (all Phase 1 + Phase 2 cases keep passing). Old Firepad rules (`/$pageId/...`) are not changed.
- Rules stay deny-by-default. `/_v2` itself stays unreadable; `/_config` unchanged.
- Class code (`src/class/*` except `mode.ts`) is loaded with `import()`. Main JS chunk ≤ 256,000 bytes gzipped.
- No `innerHTML` with data from the database or from users; all names, questions, options via `textContent`.
- Server clock for every time field (`t`, `start`): rules require `== now`.
- Phase 1/2 behaviour must not regress: `npm test`, `npm run test:rules`, `npm run test:sync` keep passing.
- Emulator tests need Java on PATH: `export PATH="/c/Program Files/Eclipse Adoptium/jre-21.0.13.10002-hotspot/bin:$PATH"`. If Java fails with "insufficient memory", ask the user to close programs; do not change the tests.
- Nothing is pushed or PR'd without the user's yes. Commit after every task on `phase3`. No attribution lines in commits or PRs.

## Review Focus

1. **Teacher unlocks the page, or closes the poll / hands / Q&A, while a student is answering** → the write is refused, the student sees "The teacher has closed this — your answer was not sent.", the dock updates within a second, nothing hangs. Test: Task 1 `closed`/`unlocked` cases + Task 4 `refused write message`.
2. **Student's device clock is wrong, or they join late** → the timer shows the same remaining time as everyone else (server offset), and an ended timer shows `0:00` + "Time's up", never a negative number. Test: Task 2 `remainingMs` skew and past-end cases.
3. **Student opens a second tab or reloads** → still one vote (same student id), changing a vote replaces it, counts don't double; votes left from an earlier poll don't count. Test: Task 1 `change own vote`, Task 2 `studentId persists` and `stale votes ignored`.
4. **Question spam** → a second question from the same student within 30 s, or several questions packed into one write, is refused; the Ask button shows "Wait N s" instead of failing silently. Test: Task 1 rate-limit cases + Task 4 `ask cooldown`.
5. **Odd or hostile text** (HTML/script, 300 chars, only spaces, emoji) in a question, name or poll option → shown as plain text, trimmed, empty refused before sending, over-length refused by client and rules. Test: Task 1 length cases, Task 2 `checkQuestion`/`checkPollDraft`, Task 4 `renders markup as text`.

---

## Data layout (Phase 3)

```
/_v2/<pageId>/class/
    poll:   { id: <push id>, q: string 1..200, opts: { a: str, b: str, c?..f?: str (1..80) }, open: bool, t: now }
    votes/<sid>:  { p: <poll id>, o: "a".."f" }                         student, while poll open
    hands:  { open: bool, list/<sid>: { n: string 1..40, t: now } }      student, while hands open
    qa:     { open: bool,
              last/<sid>: { t: now, q: <question id> },                  rate-limit marker
              items/<push id>: { q: string 1..280, by: <sid>, t: now, state?: "answered"|"hidden" } }
    timer:  { start: now, ms: 60000..10800000 }
```
`<sid>` matches `/^[a-z0-9]{16}$/`.

## File map (Phase 3)

| File | Responsibility |
|---|---|
| `database.rules.json`, `tests/rules.test.mjs` | `class` rules |
| `SECURITY.md` | "Classroom tools" section |
| `src/class/mode.ts` | tiny, main bundle: when the dock exists and in which mode |
| `src/class/model.ts` | pure: parse class data, counts, input checks, timer maths |
| `src/class/studentId.ts` | per-browser student id + saved name |
| `src/class/classDb.ts` | read/write `class` in the database |
| `src/class/studentView.ts` | student + projector ("display") dock |
| `src/class/teacherView.ts` | teacher dock: poll builder, hands, questions, timer |
| `src/class/classUi.ts` | lazy entry: mounts the dock, wires views to `classDb`, 1 s timer tick |
| `src/ui/teacher.ts` | menu item **Class tools…** |
| `src/main.ts`, `src/styles.css`, `src/print.css` | wiring, dock styles, dock never prints |

---

### Task 1: Rules for class tools

**Files:** Modify `database.rules.json`, `tests/rules.test.mjs`, `SECURITY.md`.

Rules, under `_v2/$pageId` (inline the expressions; RTDB rules have no functions):
- `OWNER_AUTH` = `auth != null && auth.uid == root.child('_v2/' + $pageId + '/meta/owner').val()`
- `LOCKED` = `root.child('_v2/' + $pageId + '/meta/locked').val() == true`
- `C` = `'_v2/' + $pageId + '/class/'`; `SID` = `$sid.matches(/^[a-z0-9]{16}$/)`; `PUSHID` = `/^-[0-9A-Za-z_-]{19}$/`
- `class`: `.write: OWNER_AUTH` (owner may change or clear anything below; validation still applies). `$other` invalid.
- `class/poll`: `.validate` has `id, q, opts, open, t`. `id` string matching `PUSHID`; `q` string, length 1..200; `opts` `.validate: newData.hasChildren(['a','b'])`, `opts/$o`: `$o.matches(/^[a-f]$/) && newData.isString() && length 1..80`; `open`: boolean and `(newData.val() == false || LOCKED)`; `t == now`; `$other` invalid.
- `class/votes/$sid`: `.write: SID && LOCKED && root.child(C + 'poll/open').val() == true`. `.validate`: has `p, o`; `p == root.child(C + 'poll/id').val()`; `root.child(C + 'poll/opts/' + newData.child('o').val()).exists()`. `o` matches `/^[a-f]$/`. `$other` invalid. (Removing your own vote is allowed while open.)
- `class/hands/open`: boolean and `(newData.val() == false || LOCKED)`. `class/hands/list/$sid`: `.write: SID && LOCKED && root.child(C + 'hands/open').val() == true`; `.validate` has `n, t`; `n` string 1..40; `t == now`; `$other` invalid.
- `class/qa/open`: as `hands/open`.
- `class/qa/last/$sid`: `.write: SID && LOCKED && root.child(C + 'qa/open').val() == true`; `.validate`: has `t, q`; `t == now`; `!data.exists() || now - data.child('t').val() >= 30000`; `q` string matching `PUSHID`.
- `class/qa/items/$qid`: `.write: !data.exists() && $qid.matches(PUSHID) && LOCKED && root.child(C + 'qa/open').val() == true`. `.validate`: has `q, by, t` and `(data.exists() || (!newData.child('state').exists() && newData.parent().parent().child('last/' + newData.child('by').val() + '/q').val() == $qid && newData.parent().parent().child('last/' + newData.child('by').val() + '/t').val() == now))`. `q` string 1..280; `by` string matching `/^[a-z0-9]{16}$/`; `t == now`; `state` `'answered'` or `'hidden'` (owner only: student writes are create-only and may not include it); `$other` invalid. The `last/<sid>/q == $qid` link means one question per write, so several questions can't be packed into one update.
- `class/timer`: `.validate` has `start, ms` and `LOCKED`; `start == now`; `ms` number, `>= 60000 && <= 10800000`; `$other` invalid.
- Add `class` next to `live`/`presence` so the page-level `$other: false` doesn't reject it.

- [x] **Step 1: Write failing tests** in `tests/rules.test.mjs`, section `-- p3: class tools --`, reusing `teacher`, `student`, `db`. Seed with rules disabled: `_v2/class-test/meta = {owner:'teacherUid', locked:true}`, `_v2/class-open/meta = {owner:'teacherUid', locked:false}`. Student ids `S1 = 'aaaaaaaaaaaaaaaa'`, `S2 = 'bbbbbbbbbbbbbbbb'`. Poll id from `push(ref(teacher, '_v2/x')).key`.
  PASS: teacher starts a poll (`update(class, {poll:{id,q:'2+2?',opts:{a:'3',b:'4'},open:true,t:now}, votes:null})`); visitor votes `S1 → {p:id,o:'b'}`; `change own vote` (`S1 → 'a'`); teacher closes the poll (`poll/open: false`); teacher opens hands; visitor raises hand `S1 {n:'Asha',t:now}`; visitor lowers own hand; teacher clears hands (`hands/list` remove); teacher opens Q&A; visitor asks (`update(qa, {['items/'+k]:{q:'Why?',by:S1,t:now}, ['last/'+S1]:{t:now,q:k}})`); teacher marks it `answered`; teacher hides it; teacher starts a 5-minute timer `{start:now, ms:300000}`; teacher stops it; anyone reads `class`; `asks again after 30 s` (seed `qa/last/S2 = {t: Date.now() - 31000, q: <any push id>}` with rules disabled, then S2 asks).
  FAIL: student (signed in) starts a poll; visitor closes the poll; vote while poll closed; vote for option `c` when the poll has only `a,b`; vote with an old poll id; vote with a 5-char sid; vote on `class-open` (unlocked); teacher opens a poll on `class-open`; poll with one option; poll question 201 chars; option 81 chars; raise hand while hands closed; hand name 41 chars; hand with fake time; ask while Q&A closed; second ask by S1 within 30 s; two questions in one update (both `by:S1`, `last` points at one); question without `last`; question 281 chars; student asks with `state:'answered'`; student marks someone's question answered; student deletes a question; student edits a question; timer 0 minutes; timer 181 minutes; timer with fake start; visitor starts a timer; junk under `class`.
- [x] **Step 2:** `npm run test:rules` → new cases FAIL, all Phase 1/2 cases still PASS.
- [x] **Step 3:** Edit `database.rules.json`.
- [x] **Step 4:** `npm run test:rules` → `0 failed`. If the `$qid` `.validate` isn't evaluated when the owner writes only `items/<id>/state`, the `data.exists() ||` branch still makes it pass; the tests pin both.
- [x] **Step 5:** `SECURITY.md` section "Classroom tools (Phase 3)": only the owner opens/closes things; students write only while the page is locked and the tool is open; student ids are honesty-based (clearing storage gives a new id); questions and names are readable by anyone with the page link; one question per 30 s per student id. Commit `phase3: rules for poll, hands, questions and timer`.

### Task 2: Class model, student id and dock mode (pure)

**Files:** Create `src/class/mode.ts`, `src/class/model.ts`, `src/class/studentId.ts`, `tests/unit/classModel.test.ts`.

**Produces:**
```ts
// model.ts
export type OptKey = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';
export interface PollState { id: string; q: string; opts: { key: OptKey; text: string }[]; open: boolean }
export interface Hand { sid: string; name: string; t: number }
export interface Question { id: string; q: string; by: string; t: number; state: '' | 'answered' | 'hidden' }
export interface TimerState { start: number; ms: number }
export interface ClassState {
  poll: PollState | null; votes: Record<string, OptKey>;   // sid -> option, only votes for poll.id
  handsOpen: boolean; hands: Hand[];                       // arrival order
  qaOpen: boolean; questions: Question[];                  // arrival order
  timer: TimerState | null;
}
export const EMPTY_CLASS: ClassState;
export function parseClass(raw: unknown): ClassState;
export function pollCounts(s: ClassState): { key: OptKey; text: string; count: number }[];
export function isActive(s: ClassState): boolean;          // poll || timer || handsOpen || qaOpen
export function checkPollDraft(q: string, opts: string[]): { ok: true; q: string; opts: string[] } | { ok: false; error: string };
export function checkQuestion(text: string): { ok: true; q: string } | { ok: false; error: string };
export function checkName(text: string): { ok: true; name: string } | { ok: false; error: string };
export function remainingMs(t: TimerState, serverNow: number): number;   // max(0, start + ms - serverNow)
export function formatClock(ms: number): string;           // ceil to seconds; "4:05", "0:00", "1:00:00"
// mode.ts (main bundle; imports types only)
export type ClassMode = 'off' | 'student' | 'display' | 'teacher';
export function classMode(access: Access, meta: PageMeta, polling: boolean): ClassMode;
// studentId.ts
export function studentId(storage?: Storage): string;     // localStorage 'pendown.sid', /^[a-z0-9]{16}$/
export function savedName(storage?: Storage): string;      // localStorage 'pendown.name', '' if none
export function saveName(name: string, storage?: Storage): void;
```
`parseClass` is tolerant: drops entries of the wrong shape, option keys outside `a..f`, votes whose `p` isn't the current poll id or whose option doesn't exist, and hands/questions without `t`; sorts hands and questions by `t`, then key. `opts` keep `a..f` order. Checks trim; poll needs 2–6 non-empty options (empty option rows are dropped first), question 1–200 chars, options 1–80; question 1–280; name 1–40. Error texts: "Write a question.", "Add at least two options.", "Up to six options.", "Too long (max N characters).", "Type your name.".
`classMode`, first match wins: `polling` → `off`; `access.isOwner && access.editable` → `teacher`; `!meta.locked || meta.owner === null` → `off`; `access.isOwner` → `display` (the teacher's own `?view` / projector tab); otherwise `student`.
`studentId` / names: storage blocked (throws) → a fresh id per load, `savedName` returns `''`.

- [x] **Step 1: Write failing tests** (`classModel.test.ts`): `parseClass(null)` equals `EMPTY_CLASS`; full sample parses; `stale votes ignored` (vote with old `p`, vote for missing option); bad option key `z` dropped; hands and questions in arrival order with equal-`t` tie broken by key; `pollCounts` counts per sid (two sids on `b` → 2, `a` → 0, order a..f); `checkPollDraft` trims, drops empty rows, refuses 1 option / 7 options / 201-char question; `checkQuestion` refuses `'   '` and 281 chars, keeps `<img src=x onerror=alert(1)>` unchanged (escaping is the view's job); `checkName` 41 chars refused; `remainingMs` with server ahead of the device by 90 s (skew) gives the same value as the server's own clock; past the end → 0; `formatClock(0) === '0:00'`, `formatClock(1) === '0:01'`, `formatClock(245000) === '4:05'`, `formatClock(3600000) === '1:00:00'`; `classMode` for each row of the table above (owner editable on an unlocked page → `teacher`; student on unlocked → `off`; owner `?view` on locked → `display`; student on locked → `student`; polling → `off`); `studentId persists` (same fake storage → same id, matches the regex); blocked storage → valid id.
- [x] **Step 2–4:** FAIL → implement → PASS (`npx vitest run tests/unit/classModel.test.ts`).
- [x] **Step 5:** Commit `phase3: class data model`.

### Task 3: Class database calls

**Files:** Create `src/class/classDb.ts`; extend `tests/sync.emulator.ts`.

**Consumes:** `parseClass`, `ClassState`, `OptKey`, `checkPollDraft` (Task 2).
**Produces:**
```ts
export function watchClass(db: Database, pageId: string, cb: (s: ClassState) => void): () => void;
export function watchServerOffset(db: Database, cb: (offsetMs: number) => void): () => void;   // '.info/serverTimeOffset'
export function startPoll(db: Database, pageId: string, q: string, opts: string[]): Promise<void>;
export function closePoll(db: Database, pageId: string): Promise<void>;
export function clearPoll(db: Database, pageId: string): Promise<void>;
export function vote(db: Database, pageId: string, sid: string, pollId: string, o: OptKey): Promise<void>;
export function setHandsOpen(db: Database, pageId: string, open: boolean): Promise<void>;
export function raiseHand(db: Database, pageId: string, sid: string, name: string): Promise<void>;
export function lowerHand(db: Database, pageId: string, sid: string): Promise<void>;
export function clearHands(db: Database, pageId: string): Promise<void>;
export function setQaOpen(db: Database, pageId: string, open: boolean): Promise<void>;
export function askQuestion(db: Database, pageId: string, sid: string, text: string): Promise<void>;
export function markQuestion(db: Database, pageId: string, qid: string, state: 'answered' | 'hidden' | null): Promise<void>;
export function startTimer(db: Database, pageId: string, minutes: number): Promise<void>;
export function stopTimer(db: Database, pageId: string): Promise<void>;
```
`startPoll`: one `update` on `class` with the new `poll` (id = `push(ref(db, '_v2')).key`, options keyed `a..` in order, `open: true`, `t: serverTimestamp()`) and `votes: null`; rejects with the `checkPollDraft` error if the draft is invalid. `clearPoll`: `poll: null, votes: null`. `setHandsOpen(false)`: `{open:false, list:null}` in one update. `raiseHand`: register `onDisconnect(ref).remove()` first, then `set` (`t: serverTimestamp()`); `lowerHand`: `remove` then cancel the onDisconnect. `askQuestion`: one `update` on `class/qa` writing `items/<pushKey>` and `last/<sid> = {t, q: pushKey}`. `startTimer`: `minutes` must be an integer 1..180 (else reject), writes `{start: serverTimestamp(), ms: minutes * 60000}`. `stopTimer` / `clearHands` / `markQuestion(null)`: remove.

- [x] **Step 1: Write the failing emulator test** (`tests/sync.emulator.ts`, section "class tools"): seed `_config/teachers/teacherUid` with rules disabled; teacher context claims + locks a fresh page; `startPoll(teacherDb, page, '2+2?', ['3','4'])`; two unauthenticated browsers `vote` (`'b'` and `'b'`), a third `watchClass` sees `pollCounts` `b: 2` within 3 s; `askQuestion` from one browser succeeds and the same sid's second ask within 30 s rejects; `raiseHand` then that browser `goOffline` → the watcher's `hands` becomes empty (onDisconnect); `setLocked(false)` → `vote` rejects.
- [x] **Step 2:** `npm run test:sync` → FAIL (module missing).
- [x] **Step 3:** Implement `classDb.ts`.
- [x] **Step 4:** `npm run test:sync` → all PASS (Phase 1/2 cases too).
- [x] **Step 5:** Commit `phase3: class database calls`.

### Task 4: Student dock (and projector display)

**Files:** Create `src/class/studentView.ts`, `tests/unit/studentView.test.ts`; modify `src/styles.css`.

**Consumes:** Task 2 types, `checkQuestion`, `checkName`, `pollCounts`, `remainingMs`, `formatClock`.
**Produces:**
```ts
export interface ClassView { update(s: ClassState, pageLocked: boolean): void; tick(serverNow: number): void; destroy(): void }
export interface StudentActions { vote(o: OptKey): Promise<void>; raiseHand(name: string): Promise<void>; lowerHand(): Promise<void>; ask(text: string): Promise<void> }
export interface StudentCtx { sid: string; display: boolean; savedName(): string; saveName(n: string): void; announce(msg: string): void; now(): number }
export function buildStudentView(host: HTMLElement, actions: StudentActions, ctx: StudentCtx): ClassView;
export function refusedMessage(action: 'vote' | 'hand' | 'ask'): string;
export const ASK_COOLDOWN_MS = 30000;
```
Sections, each shown only when active, in this order: **Timer** (`m:ss`, "Time's up" + class `done` at 0), **Poll** (question; one button per option with `aria-pressed` for this sid's vote; bars + counts shown after this sid voted or when the poll is closed; "Poll closed" note), **Hand** (when hands open: "Raise hand" / "Lower hand" toggle, `aria-pressed`; first raise with no saved name shows a name field + Raise; `checkName` error shown inline), **Questions** (when Q&A open: textarea `maxlength=280` + Ask, `checkQuestion` error inline; list of non-hidden questions, own ones marked "You", answered ones marked "Answered"). The dock (`host`) is hidden when nothing is active. `display: true` (projector) draws the same but without any buttons or inputs, bars always visible. All text via `textContent`.
Refused writes: `vote`/`hand` → "The teacher has closed this — your answer was not sent."; `ask` → "Your question was not sent. Please wait a little and try again." After a successful ask, the Ask button is disabled for `ASK_COOLDOWN_MS` and reads "Wait N s" (counts down from `ctx.now()` in `tick`).

- [x] **Step 1: Write failing tests** (jsdom, fake actions): empty state → host hidden; open poll → option buttons, no bars; after voting `b` (state updated with `votes[sid]='b'`) → `b` has `aria-pressed="true"` and bars show; closed poll → bars, buttons disabled; `display` mode has no `button`/`textarea` elements; hand: no saved name → name field appears, empty name shows "Type your name.", `Asha` calls `raiseHand('Asha')` and `saveName`; `refused write message` (vote action rejects → `announce` gets the closed text); `ask cooldown` (successful ask → button disabled with "Wait 30 s", `tick` at +29.5 s → "Wait 1 s", at +30 s enabled); `renders markup as text` (question `<img src=x onerror=alert(1)>` → no `img` element, text present); hidden questions not shown; timer `tick` shows `4:05` then `0:00` + "Time's up".
- [x] **Step 2–4:** FAIL → implement → PASS.
- [x] **Step 5:** Dock styles: fixed bottom-right card (bottom sheet under 600 px wide), safe-area aware, ≥ 44 px tap targets, collapsible header "Class", stays visible in presentation mode with larger timer. Commit `phase3: student class dock`.

### Task 5: Teacher dock and menu item

**Files:** Create `src/class/teacherView.ts`, `tests/unit/teacherView.test.ts`; modify `src/ui/teacher.ts` (+ `tests/unit/teacher.test.ts`), `src/styles.css`.

**Consumes:** `ClassView` (Task 4), Task 2 model functions.
**Produces:**
```ts
export interface TeacherActions {
  startPoll(q: string, opts: string[]): Promise<void>; closePoll(): Promise<void>; clearPoll(): Promise<void>;
  setHandsOpen(v: boolean): Promise<void>; clearHands(): Promise<void>;
  setQaOpen(v: boolean): Promise<void>; markQuestion(id: string, state: 'answered' | 'hidden' | null): Promise<void>;
  startTimer(minutes: number): Promise<void>; stopTimer(): Promise<void>;
  lock(): Promise<void>; hide(): void;
}
export function buildTeacherView(host: HTMLElement, actions: TeacherActions, ctx: { announce(msg: string): void }): ClassView;
// teacher.ts: TeacherMenuActions gains
classTools(): void;
```
Teacher dock: when `pageLocked` is false, only the note "Lock the page to use class tools — students can answer only on a locked page." + **Lock page** + **Hide**. When locked: **Poll** — no poll: question field + option fields (starts with 2, **+ option** up to 6, **−** down to 2) + **Start poll** (`checkPollDraft` error inline); open: live bars with counts and total + **Close poll**; closed: bars + **New poll** (back to the form, prefilled empty) + **Remove poll** (`clearPoll`). **Hands** — **Hands on/off** toggle (`aria-pressed`); numbered list of names in arrival order; **Clear hands**. **Questions** — **Questions on/off** toggle; list in arrival order, each with **Answered** (toggle) and **Hide**; hidden ones under a collapsed `<details>` "Hidden (n)" with **Unhide** (`markQuestion(id, null)`). **Timer** — number input (min 1, max 180, step 1, default 5) + **Start**; running: big `m:ss` + **Stop**. **Hide** button collapses the dock. Any rejected action → `announce('Could not save — check the connection')`.
Menu: owner sees **Class tools…** (between **Students follow me** and **Sign out**) → `actions.classTools()`.

- [x] **Step 1: Write failing tests:** unlocked → lock note and **Lock page** only; poll form starts with 2 option fields, **+ option** stops at 6; **Start poll** with one filled option shows "Add at least two options." and doesn't call `startPoll`; valid form calls `startPoll('2+2?', ['3','4'])`; open poll shows counts `b: 2` and total `2` from state; hands list order follows state, `Hands on` `aria-pressed` follows `handsOpen`; question **Hide** calls `markQuestion(id,'hidden')`, hidden section count; timer **Start** with `0` or `181` doesn't call `startTimer`, `5` calls `startTimer(5)`; names with markup render as text. `teacher.test.ts`: owner menu has **Class tools…**; non-owner doesn't.
- [x] **Step 2–4:** FAIL → implement → PASS.
- [x] **Step 5:** Commit `phase3: teacher class dock`.

### Task 6: Wiring, lazy chunk, manual check

**Files:** Create `src/class/classUi.ts`; modify `src/main.ts`, `index.html` (add `<aside id="class-dock" class="class-dock no-print" hidden></aside>`), `src/print.css`.

**Consumes:** everything above; `Access`, `PageMeta`, `header.announce`, `setLocked` from Phase 2.
**Produces:**
```ts
// classUi.ts (lazy chunk)
export interface ClassUi { setMode(mode: ClassMode, pageLocked: boolean): void; showTeacher(): void; stop(): void }
export function startClassUi(db: Database, pageId: string, host: HTMLElement, opts: { announce(msg: string): void; lock(): Promise<void> }): ClassUi;
```
`startClassUi`: one `watchClass` + `watchServerOffset`; builds the view for the current mode (`student`/`display` → `buildStudentView` with `display` flag, `teacher` → `buildTeacherView`), rebuilds on mode change, `off` destroys the view and hides the host. Teacher dock is visible when `showTeacher()` was called or `isActive(state)`; its **Hide** hides it until the next `showTeacher()`. A 1 s `setInterval` calls `view.tick(Date.now() + offset)` only while a timer is running or an ask cooldown is active. `stop()` removes listeners and the interval.
`main.ts`: in `refresh()`, `const mode = classMode(access, meta, polling)`; if `mode !== 'off'` and not loaded, `import('./class/classUi')` once and start it; always `classUi?.setMode(mode, meta.locked)`. Menu action `classTools` → load if needed, then `showTeacher()`.

- [x] **Step 1:** Implement `classUi.ts` and the wiring.
- [x] **Step 2:** `npm test`, `npx tsc --noEmit` → PASS.
- [x] **Step 3:** `npm run build`; main chunk gzip ≤ 256,000 bytes; `grep -l askQuestion dist/assets/*.js` names a non-index chunk; `grep -c askQuestion dist/assets/index-*.js` → 0.
- [ ] **Step 4: Manual check with emulators** (as Phase 2 Task 4: `npm run emulator` in the background, load rules into `ns=pendown-navi`, seed `_config/teachers/<uid>`, `npm run dev:emu`). Tabs: teacher (signed in, owner), student A, student B (phone width), teacher `?view`. Unlocked page: students see no dock; teacher's **Class tools…** shows the lock note. Lock → start a 3-option poll → A and B vote, teacher bars update live; A changes vote, counts don't double; reload A → still one vote; close poll → students see bars, buttons disabled. Hands on → A raises with a name, B raises; teacher list in order; close A's tab → A's hand disappears. Q&A on → A asks, second ask within 30 s shows "Wait N s"; teacher hides it → gone for students. Timer 1 min → all tabs show the same time (±1 s), "Time's up" at 0. Unlock while B is mid-vote → B's dock disappears, refused vote shows the closed message. `?view` tab shows timer and poll bars, no buttons. Stop the emulators afterwards (ports 9000, 9099, 4400, 4500 free). (not run by the agents — the dev-server preview could not be started; see README 'Releasing Phase 3')
- [x] **Step 5:** Commit `phase3: class tools wiring`.

### Task 7: Release prep

**Files:** Modify `README.md` (Phase 3 section + release checklist), `SECURITY.md` (check Task 1 text still matches), this plan (ticks), spec §5.7 (add "Implementation plan: `docs/superpowers/plans/2026-12-07-pendown-v2-phase3.md`" and the decisions above).

- [x] **Step 1:** Run everything: `npm test`, `npm run test:rules`, `npm run test:sync`, `npx tsc --noEmit`, `npm run build` → all pass; main chunk ≤ 256,000 bytes gzipped; class code only in a lazy chunk.
- [x] **Step 2:** README "Releasing Phase 3" — user steps in order: (1) `npm run test:rules` → "0 failed", publish `database.rules.json` in the console (rules first: they only add the `class` node, the live site keeps working); (2) merge the PR, wait for the deploy; (3) on the live site: sign in, open a page you own, **Lock**, ⋯ → **Class tools…**, run a 1-minute timer and a test poll with a phone as student. No new console settings. Known limit: large-class polling viewers (if `pollFallback` is on) don't see class tools. Rollback: revert the merge; rules can stay.
- [x] **Step 3:** Final whole-branch review (fresh reviewer, most capable model); fix Critical/Important with a failing test first, as in Phases 1–2.
- [x] **Step 4:** Commit `phase3: release notes`. **Stop and ask the user** before pushing `phase3` or opening the PR.
