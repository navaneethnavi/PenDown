# PenDown v2 — Design

> **Wording change (2026-12-09):** the app now says **Host** for teacher and **Audience** for students, so it fits
> talks and meetings too. This design keeps its original words; database names (`/_config/teachers`, `class`,
> the `teacher` presence role) are unchanged.

Date: 2026-11-28 · Branch: `v2` · Status: draft for approval

## 1. Why

PenDown is a live notepad for teaching sessions. The teacher types; students open a shared link
(`https://navaneethnavi.github.io/PenDown/#<pageId>`) and watch the text appear live.

Today it runs on Firepad (no longer maintained) + CodeMirror 5 + Firebase JS SDK 5.5.4. CodeMirror 5
breaks text selection on iPad: a double-tap selects whole lines, and dragging the selection handles is
unreliable. The teacher uses an iPad, so this is the main pain.

v2 replaces the editor with one that uses the browser's own (native) text selection, keeps the app
fast and light, and adds classroom features in phases.

**Success looks like:** the teacher can select, copy and edit text on an iPad like in any normal app;
students' old links still open their pages; the site stays on the free Firebase Spark plan and free
GitHub Pages.

## 2. Goals, non-goals, anti-goals

**Goals**
- Native text selection on iPad/iPhone/Android/desktop.
- Live sync of the teacher's typing to many students.
- Every old `#pageId` link keeps working, with its old content.
- Small first download; heavy parts (login, whiteboard, PDF/markdown export, migration code) load
  only when used.
- Classroom features in 4 phases, each one mergeable to `master` on its own.

**Non-goals**
- Multi-teacher accounts now (only the owner signs in as teacher; see §5.2). The data stores an owner
  uid on every page so this can be added later.
- Real-time co-editing by many students at once as a main use case (it works on unlocked pages, but
  it is not optimised for it).
- Comments, version-history browsing UI, image uploads (Firebase Storage is not on Spark).

**Anti-goals (would make v2 a failure even if it works)**
- Any paid service, or anything that can push the project off the Spark plan.
- Breaking or losing old pages. The old Firepad data is never modified or deleted by v2 (except by the
  Phase 4 cleanup Action, and only after a report-only period).
- A heavy app that is slow to open on a phone or on poor classroom Wi-Fi.
- Code under a non-free licence (that is why tldraw is out).

## 3. Constraints and known facts

- **Firebase project** `pendown-navi`, Realtime Database `https://pendown-navi.firebaseio.com`, Spark plan:
  100 simultaneous connections, 1 GB stored, 10 GB/month downloaded.
- **Current rules** (`database.rules.json`, live): no root read/write; any page readable by name;
  Firepad `history` append-only; `checkpoint` and `users` writable; page names ≤ 64 chars; any other
  child of a page is rejected (`$other: .validate false`).
- **Existing data**: 254 pages (175 random push IDs, 79 custom names). Only the child keys `history`,
  `checkpoint`, `users` are used. No page name starts with `_`, so new data can live under
  reserved root keys starting with `_`.
- **Backup** of the full DB export + original code: `D:\Workspace\PenDownProject\PenDown-backup-2026-11-28`
  (outside the repo — never commit its contents; it contains real pages).
- **Firebase Storage**: treat as unavailable. Don't use it.
- **Sign-in**: `signInWithPopup` (not redirect) — redirect sign-in is unreliable in Safari/iPad.
- **Hosting**: GitHub Pages at `/PenDown/`. The live site is served from `master`. The repo is public.
- **No secrets in the repo.** The Firebase web `apiKey` is public by design. A service-account key is
  a secret and only ever goes into a GitHub Secret.
- **Tests**: rules tests run on the database emulator (`npm run test:rules`, needs Java 11+; Temurin 21
  JRE is installed at `C:\Program Files\Eclipse Adoptium\jre-21.0.13.10002-hotspot\bin`). The emulator
  only applies `firebase.json` rules to the default namespace; for `ns=pendown-navi`, the test loads the
  rules itself (the existing test does this via `initializeTestEnvironment`; the manual way is
  `PUT /.settings/rules.json?ns=pendown-navi` with `Authorization: Bearer owner`).

## 4. Approaches

The user picked **B** in the earlier conversation. The other two are summarised here for the record.

| | Approach | Trade-off |
|---|---|---|
| A | Keep Firepad, patch or swap pieces around CodeMirror 5 | Smallest change, but Firepad only works with CodeMirror 5 / Ace, so the iPad selection problem stays. Firepad stays unmaintained. |
| **B (picked)** | **New editor: Tiptap (ProseMirror) + Yjs, synced through the existing Firebase Realtime Database; Vite build; GitHub Actions deploy** | ProseMirror uses a normal `contenteditable`, so selection is the browser's own. Yjs gives conflict-free sync and offline merge. Stays free on the same Firebase project. Costs a migration of old pages and a small custom Yjs↔Firebase connector. |
| C | Hosted collaboration service (Liveblocks, a hosted y-websocket, etc.) | Less code to write, but free tiers are limited or change, and it adds an outside dependency and account. Fails the "always free" goal. |

## 5. The design

### 5.1 Tech choices (builder's calls already made)

- **Vite + TypeScript, no UI framework** for the app shell. Tiptap works without React. React is only
  pulled in (lazily) by the Phase 4 whiteboard, because Excalidraw needs it.
- **Tiptap v2 open-source extensions only** (MIT). No Tiptap Pro / Cloud.
- **Yjs** (MIT) + `y-prosemirror` via Tiptap's `Collaboration` extension.
- **Firebase JS SDK v11 modular** (tree-shakable): `firebase/app` and `firebase/database` up front;
  `firebase/auth` lazy-loaded when the teacher taps "Sign in" (Phase 2) or when a stored session exists.
- **Own small Yjs provider for Realtime Database** (~200–300 lines, §5.3). Existing community
  providers target Firestore or are unmaintained.
- **Testing**: Vitest for pure logic (migration converter, markdown export, provider logic with a fake
  DB); the database emulator for rules and one real two-client sync test.
- **Deploy**: GitHub Actions builds with Vite and deploys to Pages. Vite `base: '/PenDown/'`.
  The user switches *Settings → Pages → Source* to "GitHub Actions" when Phase 1 is merged.
- Old `index.html`, `firepad.min.js`, `PenDown.css` are removed from the build in Phase 1 (they stay in
  git history and in the backup zip).

### 5.2 Teacher identity (decided: "only me")

- Only the owner's Google account is a teacher. Its uid is stored once at `/_config/teachers/<uid>: true`,
  set by hand in the Firebase console (the app never writes there; rules forbid it).
- Every v2 page stores `meta/owner` (a uid or absent). Adding more teachers later = adding more uids
  under `_config/teachers`; no data change.
- Students never sign in.

### 5.3 Data layout (all v2 data under `/_v2`)

```
/_config/teachers/<uid>: true              (console only; read by rules)
/_v2/<pageId>/
    updates/<pushId>: { u: "<base64 Yjs update>", t: <server timestamp> }   append-only
    snapshot:         { s: "<base64 merged Yjs state>", upTo: "<pushId>", t: <server ts> }
    meta:             { created: ts, lastEdit: ts, migratedFrom?: "firepad",
                        owner?: uid, locked?: bool }          (owner/locked: Phase 2)
    presence/<clientId>: { role: "teacher"|"editor"|"viewer", t: ts }   removed onDisconnect
    live:             { scroll?: {...}, present?: bool }      (Phase 2, teacher-only writes)
    class/...                                                 (Phase 3)
/<pageId>/history, checkpoint, users       (old Firepad data — read-only for v2, never written)
```

`pageId` rules stay as today: ≤ 64 chars; new random pages use a Firebase push ID (20 chars, starts
with `-`), exactly like old pages.

**The Yjs ↔ Firebase connector**
1. *Load*: read `snapshot`, apply it; then listen with `orderByKey().startAt(snapshot.upTo)` on
   `updates` (`startAt`, not `startAfter`: applying an update twice is harmless in Yjs).
2. *Local edits*: Yjs `update` events are merged (`Y.mergeUpdates`) and flushed at most every
   ~250 ms as one `push()` to `updates`. Also bump `meta/lastEdit` at most once a minute.
3. *Heal after offline*: on every reconnect after being offline, the client re-reads the snapshot and
   writes `Y.encodeStateAsUpdate(doc, stateVectorOf(snapshot))` as one new update if it is not empty.
   This covers edits made offline whose push keys sort before a newer snapshot. (The state vector of the
   updates the client has *received* can't be used: Firebase echoes a client's own offline writes back
   to it at once, so they would look already sent.)
4. *Compaction*: when a client sees > 200 updates after the snapshot and it is the teacher or the
   only editor present, it writes a new snapshot = full doc state with `upTo` = the last update key it
   has applied. Rules require `upTo` to be greater than the stored `upTo` (no going backwards). Old
   updates are not deleted by the app (append-only stays a vandalism guard); the Phase 4 cleanup
   Action prunes updates older than the snapshot. Storage estimate: a heavy page ~1–2 MB of updates
   per term; fine within 1 GB.
5. *Size guard*: rules reject an update string > 200 KB and a snapshot > 2 MB.

**Presence / live viewer count**: each open tab writes `presence/<clientId>` with
`onDisconnect().remove()`. Count = number of children. Shown as "👁 12" in the header.

### 5.4 Migrating old Firepad pages

On opening `#id`:
1. If `/_v2/id/snapshot` or any `/_v2/id/updates` exist → open v2 page.
2. Else if `/id/history` or `/id/checkpoint` exist → migrate (lazy-loaded module):
   - Take a lock: transaction on `/_v2/id/meta/migratedFrom` from empty to `"firepad-pending:<clientId>"`.
     Losers wait for the snapshot to appear and then open normally.
   - Rebuild the Firepad document: start from `checkpoint` (`o` = a text operation), replay every
     `history` entry after `checkpoint.id` in key order. Firepad operations are retain (number), insert
     (string or `{text, attributes}`), delete (negative number). The builder ports Firepad's
     `TextOperation.apply` with attributes from the original `firepad.min.js` (in git history and the backup zip).
   - Convert the rich text to Tiptap JSON: Firepad uses one special "line sentinel" character
     per line carrying line attributes (list type, indent, align, checkbox) and inline attributes
     (bold `b`, italic `i`, underline `u`, strike `s`, font `f`, size `fs`, color `c`, background `bc`).
     Mapping: b/i/u/s → marks; `c`/`bc` → Color / Highlight; `fs` → a FontSize text-style mark;
     `f` monospace fonts → inline code, others dropped; ordered/unordered lists → lists; checkbox
     entity → task item; images → a link with the URL (no image embedding). Anything unknown → plain text.
   - Write the result as the first snapshot, set `meta.migratedFrom = "firepad"`, release the lock.
   - Old data is not touched, so a bad migration can be redone by deleting `/_v2/id` (console or admin script).
3. Else → a new empty page. With no `#` in the URL, create a push ID and put it in the URL (as today).

The page ID is the part of the hash before any `?` (so `#abc?view` → `abc`); old links have no `?`.
Known gap: a v1 tab left open from before the switch could still write to the old `history` after the
page was migrated; those edits would not appear in v2. Acceptable (rare); mentioned in the release note.

Tests: Vitest fixtures with **synthetic** Firepad histories covering each attribute. A local-only
script (`scripts/migrate-check.mjs`, not run in CI) converts every page of the backup export and
reports failures without writing anywhere, so the real data can be checked without committing it.

### 5.5 Phase 1 — New editor (mergeable)

- Tiptap with: headings, bold/italic/underline/strike, bullet/ordered/task lists, blockquote, inline
  code, code block, link, color, highlight, font size, horizontal rule, undo/redo (Yjs undo).
- **Code / command blocks**: monospace, horizontal scroll (no wrap), a **Copy** button top-right
  (NodeView). A block whose language is `shell`/`bash` shows a `$` prompt in the gutter that is not
  copied. No syntax highlighting in Phase 1 (keeps the bundle small).
- **Copy all**: header button copies the page as plain text.
- **Export** menu: `.txt`, `.md` (small serializer from Tiptap JSON; lazy), **PDF** via `window.print()`
  with a print stylesheet (hides UI, prints only the page).
- **Dark mode**: follows the system setting, with a toggle saved in `localStorage`.
- **Layout**: one column, max ~860 px wide on desktop; on phone/iPad a compact toolbar that scrolls
  sideways; toolbar stays visible above the iPad keyboard (sticky to the visual viewport).
  Large tap targets (≥ 44 px).
- **Live viewer count** in the header (§5.3).
- New page template: an empty H1 placeholder "Title" (the old red "Quick H@cKs" template is dropped).
- **Rules**: add the `/_v2` and `/_config` sections; keep the old Firepad rules unchanged (v1 data is
  still readable for migration). Extend `tests/rules.test.mjs`.
- **Deploy**: Vite build + Pages workflow. Before merging, the user publishes the new rules in the
  console (rules first, then merge — the old site keeps working under the new rules).
- **Budget**: initial JS ≤ 250 KB gzipped; first paint of the page text ≤ 2 s on a mid phone on 4G.

### 5.6 Phase 2 — Teacher login and class control (mergeable)

- **Sign in with Google** (popup). The user enables the Google provider and adds
  `navaneethnavi.github.io` to Authorized domains in the console, and copies their uid into
  `/_config/teachers`.
- **Claim / lock**: the teacher can claim a page (sets `meta/owner` = their uid; allowed only if no
  owner yet and the signer is in `_config/teachers`) and lock it (`meta/locked = true`). When locked,
  rules allow writes to `updates`, `snapshot`, `live`, `meta` only for the owner. Presence stays open.
- **Read-only student link**: `#<pageId>?view` (or the same link on a locked page) opens the page
  with the editor in read-only mode. Note for the user: on an *unlocked* page this is only a UI setting;
  the real protection is the lock.
- **QR share**: a share panel with the student link and a QR code (small QR library, lazy-loaded).
- **Presentation mode**: big font, hidden toolbar, full screen (Fullscreen API where available).
- **Follow mode**: the teacher's client writes `live/scroll` (top visible block index + offset fraction,
  throttled to ~4/s). Students with "Follow teacher" on (default on in view mode) scroll to it.
  Any manual scroll by the student pauses following and shows a "Follow teacher" button to resume.
- **Optional poll fallback for viewers** (off by default): when the page is locked and presence count
  is ≥ 80, new *viewers* skip the live connection and poll the REST API
  (`GET /_v2/<id>/updates.json?orderBy="$key"&startAt="<last>"`) every 3 s. They don't count toward the
  100-connection limit and don't write presence (viewer count shows "80+"). Switch:
  `/_config/public/pollFallback` (`/_config/public` is the only readable part of `/_config`).

**Login split (confirmed with the user, 2026-12-07):** normal use needs no login — creating pages,
typing, copying, exporting, `?view` links, Share/QR and presentation mode all work signed out, and
students never sign in. Sign-in is needed only to claim a page, lock/unlock it, and run follow mode
(only the owner may move students' screens). A teacher may read their own `/_config/teachers/<uid>`
entry so the app can tell them whether they are set up. Presence `role: 'teacher'` is allowed only for
the page owner. Implementation plan: `docs/superpowers/plans/2026-12-07-pendown-v2-phase2.md`.

### 5.7 Phase 3 — Classroom extras (mergeable)

All under `/_v2/<id>/class/`, created and closed only by the owner on a locked page; students write
only their own entry, keyed by a random per-browser **student id** (`localStorage` `pendown.sid`, 16 chars
`[a-z0-9]`; not the per-tab presence clientId). No login, so it is honesty-based: one vote per browser, and a
student who clears storage gets a new id. Implementation plan: `docs/superpowers/plans/2026-12-07-pendown-v2-phase3.md`.
Decisions: raised hands need a name (1–40 chars, saved in `localStorage` `pendown.name`); no name is shown in the
app next to a question, but each question is tagged with the student's per-browser id, which anyone reading the raw
page data can link to a raised-hand name (votes likewise; any student can also change or remove another id's vote or
hand — rules cannot tell browsers apart);
poll question and options are visible to everyone, result bars after voting and for all once closed; hands and Q&A
have an open/closed switch (closing hands clears the list); a new poll replaces the old one and clears its votes;
students cannot delete their own `qa/last/<sid>` marker, so the 30 s limit cannot be reset by them; large-class
polling viewers (`pollFallback`) get no class tools (known limit).
- **Quick poll**: teacher sets a question + 2–6 options; students tap one; live bar counts; teacher closes it.
- **Raise hand**: student toggles a hand; teacher sees a list in arrival order and can clear it.
- **Q&A box**: students submit short questions (≤ 280 chars, rate-limited by rules to one per 30 s
  per student id); teacher marks answered/hides.
- **Countdown timer**: teacher starts N minutes; everyone sees the same countdown (whole minutes, 1–180) from a server start time + duration,
  corrected with Firebase's server time offset; at zero it shows "Time's up".

### 5.8 Phase 4 — The rest (mergeable, each item separately)

- **Whiteboard — deferred 2026-12-08** (screen share or excalidraw.com already shows live drawing; revisit if students follow on their own devices without a call). Original idea: Excalidraw (MIT), lazy-loaded with React only when the teacher opens it. Only the
  teacher draws. The teacher's client writes a throttled scene export as an SVG string (and the scene
  JSON so the teacher can continue later) to a **separate free Firebase project** (the user creates
  it, e.g. `pendown-board`), so drawing traffic doesn't use the main project's limits. Students see
  just the image (no Excalidraw download). Rules on that project mirror the lock rules (teacher uid only).
- **PWA install**: `vite-plugin-pwa`, app shell cached; page data still needs a connection.
- **Cleanup Action** (every 6 months since 2026-12-09, at first weekly; GitHub Actions): Node + `firebase-admin`, service account JSON in a
  GitHub Secret. Targets only random push-ID pages (20 chars, start with `-`) with no teacher owner and no edit in 30 days
  (v2: `meta.lastEdit`; v1: newest `history/*/t`). Custom-named and teacher-owned pages are always kept. Also prunes v2
  `updates` older than the snapshot. **Report-only mode by default** (`DRY_RUN=true`); it prints only
  counts, **never page IDs** (Action logs are public and page IDs work as links). It never uploads
  backups or data as artifacts. Turning deletion on is a separate change the user approves.

## 6. Security summary

- Rules stay deny-by-default; `/_config` is console-only; old Firepad data stays readable but
  write-limited as today.
- `/_v2` itself must not be readable (that would list every page); only `/_v2/<pageId>` is. A rules
  test checks this.
- Locked pages: only the owner uid can change content.
- No HTML from the database is ever injected as HTML: content goes through ProseMirror's schema, and
  migration builds Tiptap JSON (no `innerHTML`). Link marks allow only `http`, `https`, `mailto`.
- No secrets in the repo; service account only in a GitHub Secret; no page IDs in public logs.
- Unlocked pages remain editable by anyone with the link (same as today), documented in `SECURITY.md`.

## 7. Console steps the user must do (outside the code)

| When | Step |
|---|---|
| Before merging Phase 1 | Publish the new `database.rules.json`; switch Pages source to GitHub Actions |
| Phase 2 | Enable Google sign-in; add `navaneethnavi.github.io` to Authorized domains; add own uid to `/_config/teachers` |
| Phase 4 whiteboard | (deferred) Create the second free Firebase project and paste its web config |
| Phase 4 cleanup | Create a service account key and save it as a GitHub Secret; later approve turning off report-only mode |

## 8. Left to the builder

- Exact toolbar layout and icons; colours and fonts (keep it plain and readable; monospace for code).
- Markdown serializer details for marks without a Markdown form (color, size → dropped).
- Exact throttle numbers (flush 250 ms, compaction at 200 updates, follow 4/s) can be tuned.
- How the clientId is generated (random, kept in `sessionStorage`).
- Whether RTDB rules can compare push-ID strings for the `upTo` check — verify in the emulator; if
  not, compare the snapshot's server timestamp instead.
- Whether a named root rule (`_v2`, `_config`) cleanly overrides the `$pageId` wildcard — verify in the
  emulator test before relying on it.

## 9. Builder-check calls (made by Claude, for the user to check)

- TypeScript and no UI framework (lighter, easier for later sessions to follow).
- Own Yjs↔Firebase connector instead of a community package.
- No syntax highlighting in Phase 1.
- Old red "Quick H@cKs" starting template dropped.
- Images from old pages become links, not embedded images.
- Poll fallback placed in Phase 2 and off by default.
- Cleanup Action logs counts only, never page IDs.
