# PenDown v2 Phase 2 (Teacher Login) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the teacher sign in with Google to claim and lock pages, share a QR/read-only link, present full-screen, and lead students' scrolling — while everyday use stays login-free.

**Architecture:** Sign-in (`firebase/auth`, popup) is a lazy chunk loaded only when someone taps "Teacher sign-in" or a previous sign-in exists. Ownership and locking live in `/_v2/<page>/meta` and are enforced by the database rules; the client only mirrors them (editable or read-only). Follow mode writes the teacher's scroll position to `/_v2/<page>/live`; students' tabs scroll to it.

**Tech Stack:** As Phase 1 (Vite, TypeScript, Vitest, Tiptap 2, Yjs, Firebase JS SDK 11) plus `firebase/auth` and `qrcode-generator` (MIT).

**Spec:** `docs/superpowers/specs/2026-11-28-pendown-v2-design.md` §5.2, §5.3, §5.6 (Phase 2). Phase 1 plan and its "Ruling" history: `docs/superpowers/plans/2026-11-28-pendown-v2.md`.

**Resuming:** tick boxes in this file as tasks finish; every task ends in a commit on branch `phase2`. A new session reads this file plus `git log --oneline master..phase2`.

## Decisions confirmed with the user (2026-12-07)

- **Only the owner's Google account is a teacher** (`/_config/teachers/<uid>: true`, set by hand in the console).
- **No login for normal use.** Creating pages, typing, copying, exporting, `?view` links, **Share/QR** and **presentation mode** work without sign-in. Students never sign in.
- **Login needed only for:** claiming a page, locking/unlocking it, and **follow mode** (only the page owner may move students' screens).
- An unlocked page stays editable by anyone with the link (unchanged).

## Global Constraints

- Free only: Firebase Spark + GitHub Pages. No Firebase Storage. MIT/Apache/BSD dependencies only.
- `signInWithPopup` only, never redirect (Safari/iPad).
- `firebase/auth` and the QR library must not be in the main bundle: load with `import()`. Main JS chunk ≤ 256,000 bytes gzipped (Phase 1 ended at ~201,600).
- Rules stay deny-by-default; the old Firepad rules (`/$pageId/...`) are not changed.
- All v2 data under `/_v2/<pageId>`; config under `/_config`. `/_config` stays unreadable except a teacher reading their own entry.
- No `innerHTML` with data from the database or from users.
- Phase 1 behaviour must not regress: unit, rules and emulator suites from Phase 1 keep passing.
- Emulator tests need Java on PATH: `export PATH="/c/Program Files/Eclipse Adoptium/jre-21.0.13.10002-hotspot/bin:$PATH"`. If Java fails with "insufficient memory", the PC is out of memory: ask the user to close programs; do not change the tests.
- Nothing is pushed or PR'd without the user's yes. Commit after every task on `phase2`. No attribution lines in commits or PRs.

## Review Focus

1. **Teacher locks the page while a student is typing** → the student's editor turns read-only within a second, their refused edit shows the "page is locked" message (not the "too large" one), nothing hangs. Test: Task 2 `access` cases + Task 4 `locked mid-edit message`.
2. **A signed-in student (any Google account that is not in `/_config/teachers`)** → cannot claim, lock, write `live`, or claim `role: 'teacher'`. Test: Task 1 rules cases.
3. **Teacher opens their locked page signed out (other device, new browser)** → read-only with a "Sign in to edit" hint; after signing in it becomes editable without a reload. Test: Task 2 `owner signed out` case + Task 4 manual check.
4. **Student joins late / has a different screen size** → follow mode lands on the same paragraph as the teacher (block index + fraction, not pixels); content shorter than the target clamps to the end. Test: Task 7 `scrollTargetFor` cases.
5. **Sign-in popup blocked or closed (Safari/iPad)** → a plain message ("Allow pop-ups for this site, then try again" / "Sign-in was cancelled"), no stuck state. Test: Task 3 `signInErrorMessage` cases.

---

## File map (Phase 2)

| File | Responsibility |
|---|---|
| `database.rules.json`, `tests/rules.test.mjs` | owner / locked / live / teacher entry / presence role rules |
| `firebase.json` | add auth emulator (port 9099) |
| `src/firebase.ts` | also export `app` |
| `src/page/access.ts` | pure: who may do what on this page |
| `src/page/meta.ts` | watch/claim/lock page meta in the database |
| `src/auth/session.ts` | tiny, in main bundle: session hint + lazy loader |
| `src/auth/auth.ts` | lazy chunk: Google popup sign-in, sign-out, user watch, teacher check |
| `src/ui/teacher.ts` | header "More" menu: Share, Present, Teacher sign-in / owner controls |
| `src/ui/share.ts` | share `<dialog>`: student link, edit link, copy buttons, QR (lazy) |
| `src/ui/present.ts` | presentation mode |
| `src/follow.ts` | follow mode: pure position maths + DOM glue |
| `src/sync/pollStore.ts` | optional read-only REST polling store for viewers |
| `src/main.ts` | wiring |

---

### Task 1: Rules for ownership, locking, live, teacher entry, presence role

**Files:** Modify `database.rules.json`, `tests/rules.test.mjs`, `firebase.json` (add `"auth": { "port": 9099 }` under `emulators`).

Rules to add/change (under `_v2/$pageId` unless stated):
- Helpers used below (write them inline; RTDB rules have no functions):
  - `OWNER` = `root.child('_v2/' + $pageId + '/meta/owner').val()`
  - `LOCKED` = `root.child('_v2/' + $pageId + '/meta/locked').val() == true`
  - `CAN_EDIT` = `(!LOCKED || (auth != null && auth.uid == OWNER))`
- `updates/$k` `.write`, `snapshot` `.write`, `meta/lastEdit` `.write`: add `&& CAN_EDIT`.
- `meta/owner`: `.write`: `auth != null && !data.exists() && newData.val() == auth.uid && root.child('_config/teachers/' + auth.uid).val() == true`, **or** the owner removing it while not locked: `auth != null && data.val() == auth.uid && !newData.exists() && !LOCKED`. `.validate`: `newData.isString() && newData.val().length <= 128`.
- `meta/locked`: `.write`: `auth != null && auth.uid == OWNER`. `.validate`: `newData.isBoolean()`.
- `live`: `.read` inherited; `.write`: `auth != null && auth.uid == OWNER`. Children: `follow` (boolean), `scroll` { `i`: number 0..100000, `f`: number 0..1, `t`: `== now` }, `$other` invalid.
- `presence/$cid/role`: `'teacher'` only if `auth != null && auth.uid == OWNER`; `editor`/`viewer` as before.
- `_config/teachers/$uid`: `.read`: `auth != null && auth.uid == $uid` (a teacher can check their own entry; still no listing, no writes).
- `_config/public`: `.read: true` (holds `pollFallback`, Task 8). Writes stay console-only.

- [x] **Step 1: Write failing tests** in `tests/rules.test.mjs` using `env.authenticatedContext('teacherUid')`, `env.authenticatedContext('studentUid')` and the existing unauthenticated `db`; seed `_config/teachers/teacherUid = true` with rules disabled. PASS cases: teacher claims an unowned page; teacher locks/unlocks own page; teacher writes `live/scroll {i:3,f:0.5,t:now}` and `live/follow: true`; teacher pushes an update to a locked page; teacher reads own `_config/teachers/teacherUid`; anyone reads `_config/public`; anyone joins presence as `viewer` on a locked page; owner unclaims an unlocked page. FAIL cases: student claims; teacher claims an already-owned page; student locks; unauthenticated pushes an update / writes snapshot / bumps `lastEdit` on a locked page; student writes `live`; student sets presence `role: 'teacher'`; teacher reads another uid's teacher entry; anyone reads `/_config`; owner unclaims while locked; `live/scroll` with `f: 2`.
- [x] **Step 2:** `npm run test:rules` → new cases FAIL, the 51 Phase 1 cases still PASS.
- [x] **Step 3:** Edit `database.rules.json`.
- [x] **Step 4:** `npm run test:rules` → all PASS.
- [x] **Step 5:** Add a "Teacher sign-in and locked pages" section to `SECURITY.md`. Commit `phase2: rules for page owner, lock and follow mode`.

### Task 2: Page access logic and page meta

**Files:** Create `src/page/access.ts`, `src/page/meta.ts`, `tests/unit/access.test.ts`; extend `tests/sync.emulator.ts`.

**Produces:**
```ts
// access.ts (pure)
export interface PageMeta { owner: string | null; locked: boolean }
export interface Access {
  editable: boolean;          // editor may type
  isOwner: boolean;           // signed in as this page's owner
  role: 'teacher' | 'editor' | 'viewer';   // presence role
  hint: '' | 'locked' | 'locked-sign-in' | 'view-link';  // banner to show
}
export function accessFor(meta: PageMeta, uid: string | null, viewLink: boolean): Access;
// meta.ts
export function watchMeta(db: Database, pageId: string, cb: (m: PageMeta) => void): () => void;
export function claimPage(db: Database, pageId: string, uid: string): Promise<void>;
export function setLocked(db: Database, pageId: string, locked: boolean): Promise<void>;
```
Rules for `accessFor`, first match wins:
1. Signed in as the owner (`uid === meta.owner`) → `isOwner: true`, role `teacher`, `editable: !viewLink` (the teacher's own `?view` tab stays read-only), hint `''`.
2. Locked → `editable: false`, role `viewer`, hint `locked-sign-in` when signed out (`uid === null`), `locked` when signed in as someone else.
3. `?view` → `editable: false`, role `viewer`, hint `view-link`.
4. Otherwise → `editable: true`, role `editor`, hint `''`.

- [x] **Step 1: Write failing tests** (`access.test.ts`): `unlocked page, anyone edits`; `view link is read-only`; `locked page, student read-only` (hint `locked-sign-in` when signed out, `locked` when signed in as someone else); `owner edits own locked page`; `owner signed out sees locked-sign-in`; `owner's own ?view tab is read-only but keeps role teacher`; `signed-in non-owner on unlocked page is editor`.
- [x] **Step 2–4:** FAIL → implement `access.ts` → PASS.
- [x] **Step 5:** Emulator test (`tests/sync.emulator.ts`): with `env.authenticatedContext('teacherUid').database()` call `claimPage` then `setLocked(true)`; a `watchMeta` listener on an unauthenticated db sees `{owner:'teacherUid', locked:true}`; an unauthenticated `pushUpdate` to that page rejects. Seed the teacher entry with rules disabled. `npm run test:sync` → PASS.
- [x] **Step 6:** Commit `phase2: page access rules in the client`.

### Task 3: Lazy Google sign-in

**Files:** Create `src/auth/session.ts`, `src/auth/auth.ts`, `tests/unit/auth.test.ts`; modify `src/firebase.ts` (export `app`).

**Produces:**
```ts
// session.ts (main bundle; must not import firebase/auth)
export const SESSION_HINT_KEY = 'pendown.signedIn';
export function hadSession(): boolean;                 // localStorage hint, try/catch
export function loadAuth(): Promise<typeof import('./auth')>;   // import('./auth')
// auth.ts (lazy chunk)
export interface TeacherUser { uid: string; name: string; isTeacher: boolean }
export function watchUser(cb: (u: TeacherUser | null) => void): () => void;   // sets/clears the hint
export function signIn(): Promise<void>;     // signInWithPopup(GoogleAuthProvider), prompt: 'select_account'
export function signOut(): Promise<void>;
export function signInErrorMessage(code: string): string;
```
`isTeacher` = `get(ref(db, '_config/teachers/' + uid))` is `true` (allowed by Task 1). Auth emulator when `VITE_DB_EMULATOR === '1'`: `connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })`. Messages for `signInErrorMessage`: `auth/popup-blocked` → "Your browser blocked the sign-in window. Allow pop-ups for this site, then try again."; `auth/popup-closed-by-user` and `auth/cancelled-popup-request` → "Sign-in was cancelled."; `auth/unauthorized-domain` → "Sign-in isn't set up for this address yet (Firebase → Authentication → Authorized domains)."; `auth/network-request-failed` → "No connection. Check the internet and try again."; anything else → "Sign-in didn't work. Please try again.".

- [x] **Step 1: Write failing tests:** the five `signInErrorMessage` cases; `hadSession` true/false and storage-blocked → false; `session.ts does not import firebase/auth` (read the file text, assert it has no `firebase/auth`).
- [x] **Step 2–4:** FAIL → implement → PASS.
- [x] **Step 5:** `npm run build`; check `firebase/auth` code is in a separate chunk (the main chunk's gzip size is still ≤ 256,000 bytes; `grep -l signInWithPopup dist/assets/*.js` names a non-index chunk).
- [x] **Step 6:** Commit `phase2: lazy Google sign-in`.

### Task 4: Teacher menu, claim/lock, live read-only switching

**Files:** Create `src/ui/teacher.ts`, `tests/unit/teacher.test.ts`; modify `src/ui/header.ts` (add a `More` `<details>` menu slot), `src/main.ts`, `src/presence.ts` (role can change: `setRole(role)`), `src/styles.css`.

**Produces:**
```ts
export interface TeacherMenuState { user: TeacherUser | null; meta: PageMeta; access: Access }
export interface TeacherMenuActions {
  share(): void; present(): void; signIn(): Promise<void>; signOut(): Promise<void>;
  claim(): Promise<void>; setLocked(v: boolean): Promise<void>; setFollow(v: boolean): Promise<void>;
}
export function buildTeacherMenu(host: HTMLElement, actions: TeacherMenuActions): { update(s: TeacherMenuState): void };
// presence.ts addition
setRole(role: Role): void;   // on Presence
```
Menu items by state: always **Share…**, **Present**. Signed out: **Teacher sign-in**. Signed in, not a teacher: "Signed in as <name> — not a teacher account" + **Copy my ID** (copies uid for the console setup) + **Sign out**. Teacher, page unowned: **Claim this page**. Owner: **Lock page** / **Unlock page** (toggle, `aria-pressed`), **Students follow me** (toggle), **Sign out**. Teacher, page owned by another uid: "Owned by another teacher".
`main.ts`: if `hadSession()` load auth at start; `watchMeta` + `watchUser` → recompute `accessFor` → `editor.setEditable(access.editable)`, toolbar hidden when not editable, `presence.setRole(access.role)`, banner text from `access.hint` ("This page is locked by the teacher — view only." / "…Teacher? Sign in from the ⋯ menu to edit." / no banner for `view-link`). `canCompact` = `access.isOwner || (access.editable && presence.state().known && presence.state().editors <= 1)`. Provider `onError` while `!access.editable` or `meta.locked` → "This page was just locked by the teacher. Your last change was not saved." (no reload advice).

- [ ] **Step 1: Write failing tests** (`teacher.test.ts`, jsdom): menu shows `Teacher sign-in` when signed out; `Copy my ID` for a non-teacher; `Claim this page` for a teacher on an unowned page; `Lock page` toggle has `aria-pressed="false"` then `true` after `update` with `locked:true`; `locked mid-edit message` — a helper `editErrorMessage(access, meta)` returns the "just locked" text when not editable and the Phase 1 "too large" text otherwise (export it from `teacher.ts`).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Manual check with emulators:** `firebase emulators:start --only database,auth --project pendown-navi` (background); load rules into `ns=pendown-navi` (as in Phase 1 README); seed `_config/teachers/<uid>` after the first emulator sign-in (copy the uid with **Copy my ID**); `npm run dev:emu`. In two browser-pane tabs: teacher signs in (emulator popup), claims, locks → student tab turns read-only within ~1 s with the banner; student typing during the lock gets the "just locked" message; unlock → editable again; teacher signs out → own page read-only with sign-in hint. Stop the emulator processes afterwards (check ports 9000, 9099, 4400, 4500 are free).
- [ ] **Step 6:** Commit `phase2: teacher menu, claim and lock`.

### Task 5: Share dialog with QR code

**Files:** Create `src/ui/share.ts`, `tests/unit/share.test.ts`; add dependency `qrcode-generator`; modify `src/styles.css`.

**Produces:**
```ts
export function shareLinks(location: { origin: string; pathname: string }, pageId: string): { view: string; edit: string };
export function openShareDialog(links: { view: string; edit: string }, locked: boolean): void;
```
`view` = `origin + pathname + '#' + pageId + '?view'`; `edit` = same without `?view`. Dialog: a native `<dialog>` (`showModal()`), heading "Share this page", the student (view) link with **Copy**, the edit link with **Copy** and the note "Anyone with this link can edit" (or "Page is locked: only you can edit" when `locked`), and a QR code of the **view** link drawn as an `<img>` from `qrcode-generator` (`typeNumber 0`, error level `M`, `createDataURL(6, 8)`), loaded with `import()`. Close button and Esc close it. Text set with `textContent`.

- [ ] **Step 1: Write failing tests:** `shareLinks` for a random id and for `python-class`; links keep the `/PenDown/` path; `openShareDialog` puts the view link text in the dialog and an `img[src^="data:image/gif"]` after the QR import resolves; the locked note text switches.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `phase2: share dialog with QR code`.

### Task 6: Presentation mode

**Files:** Create `src/ui/present.ts`, `tests/unit/present.test.ts`; modify `src/styles.css`, `src/print.css` (presentation styles never print).

**Produces:** `export function enterPresentation(): void; export function exitPresentation(): void; export function isPresenting(): boolean;`
Behaviour: adds `presenting` class on `<body>`; CSS: editor font-size `clamp(1.4rem, 2.6vw, 2.4rem)`, max-width `min(1200px, 94vw)`, header/toolbar/banners hidden, a small fixed **Exit** button (top-right, safe-area aware). Requests `document.documentElement.requestFullscreen()` when available (ignore rejection: iPad Safari may refuse). Esc key and leaving fullscreen exit presentation. Typing still works for editors (keyboard shortcuts), the toolbar is hidden.

- [ ] **Step 1: Write failing tests:** enter adds the class and an Exit button; Esc exits; exit removes both; `requestFullscreen` missing → still enters.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `phase2: presentation mode`.

### Task 7: Follow mode

**Files:** Create `src/follow.ts`, `tests/unit/follow.test.ts`; modify `src/main.ts`, `src/styles.css`.

**Produces:**
```ts
export interface ScrollPos { i: number; f: number }     // top visible block index, fraction (0..1) into it
export function positionFor(blockTops: number[], blockHeights: number[], scrollTop: number): ScrollPos;
export function scrollTargetFor(pos: ScrollPos, blockTops: number[], blockHeights: number[], maxScroll: number): number;
export function startLeading(db: Database, pageId: string, editorEl: HTMLElement): () => void;  // owner: writes live/scroll, ≤ 4 per second
export function startFollowing(db: Database, pageId: string, editorEl: HTMLElement, ui: { showResume(v: boolean): void }): () => void;
```
Blocks = direct children of `.pd-editor`. Leading: on `scroll`, throttle 250 ms, write `{i, f, t: serverTimestamp()}` only if changed. Following: listen to `live/follow` and `live/scroll`; when follow is on and the user hasn't paused, `window.scrollTo({ top: target, behavior: 'smooth' })`. A user action (`wheel`, `touchmove`, `keydown` of PageUp/PageDown/Home/End/arrows/space) pauses following and shows a "Follow teacher" button; tapping it resumes and jumps to the latest position. Programmatic scrolls never pause. The owner's own tabs never follow. Toggle **Students follow me** (Task 4) writes `live/follow`.

- [ ] **Step 1: Write failing tests:** `positionFor` top of page → `{i:0,f:0}`; middle of block 3 → `{i:3,f:0.5}`; `scrollTargetFor` maps back for the same layout; **different layout** (student blocks taller) lands on the same block at the same fraction; index past the last block → `maxScroll`; result clamped to `[0, maxScroll]`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Manual check** (emulators as in Task 4): teacher toggles follow, scrolls; a `?view` tab (and a phone-width tab) follows to the same paragraph; student scroll-wheel pauses and shows **Follow teacher**; tapping it resumes.
- [ ] **Step 6:** Commit `phase2: follow mode`.

### Task 8: Poll fallback for big classes (optional, off by default)

**Files:** Create `src/sync/pollStore.ts`, `tests/unit/pollStore.test.ts`; modify `src/main.ts`.

**Produces:** `export function pollStore(dbUrl: string, pageId: string, fetchFn?: typeof fetch, everyMs?: number): PageStore;` — read-only: `getSnapshot` = `GET {dbUrl}/_v2/{id}/snapshot.json`; `onUpdates` polls `GET {dbUrl}/_v2/{id}/updates.json?orderBy="$key"&startAt="<last>"` every `everyMs` (default 3000), skips keys already seen; `pushUpdate`/`writeSnapshot`/`touchLastEdit` reject ("read-only"); `onConnected` reports true after a successful poll, false after a failed one. All URL parts encoded with `encodeURIComponent`.
`main.ts`: only for viewers (`!access.editable`) on a **locked** page, read `_config/public/pollFallback` (`{ enabled: boolean, threshold: number }`, default off); if enabled and the presence count is ≥ `threshold` (default 80) at load, use `pollStore` instead of `rtdbStore`, skip presence, show the count as `80+`.

- [ ] **Step 1: Write failing tests** with a fake `fetch`: snapshot read; first poll returns two updates, second poll returns the last one again plus one new → callback gets exactly the new one; URL contains `orderBy=%22%24key%22` and the encoded `startAt`; writes reject; failed fetch → `onConnected(false)`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `phase2: optional polling for large classes`.

### Task 9: Release prep

**Files:** Modify `README.md` (Phase 2 release checklist), `SECURITY.md`, this plan (ticks).

- [ ] **Step 1:** Run everything: `npm test`, `npm run test:rules`, `npm run test:sync`, `npx tsc --noEmit`, `npm run build` → all pass; main chunk gzip ≤ 256,000 bytes; `firebase/auth` and QR code only in lazy chunks.
- [ ] **Step 2:** README "Releasing Phase 2" — user steps in order: (1) `npm run test:rules` → "0 failed", publish `database.rules.json`; (2) Firebase console → Authentication → Sign-in method → enable **Google**; (3) Authentication → Settings → Authorized domains → add `navaneethnavi.github.io`; (4) merge the PR, wait for the deploy; (5) on the live site sign in from ⋯ → **Copy my ID**; (6) Realtime Database → Data → add `_config` → `teachers` → `<your ID>: true`; (7) reload, **Claim this page**, **Lock**, check a student tab. Rollback: revert the merge; rules can stay (they only add checks).
- [ ] **Step 3:** Final whole-branch review (fresh reviewer, most capable model), fix Critical/Important with a failing test first, as in Phase 1.
- [ ] **Step 4:** Commit `phase2: release notes`. **Stop and ask the user** before pushing `phase2` or opening the PR.
