# PenDown security notes

## Database rules (`database.rules.json`)

- **Nobody can list or read the whole database.** A page can only be read by someone who knows its name (the part after `#`).
- **Anyone with a page link can still edit that page** (same as before), but:
  - past edits (`history`) can only be **added**, never overwritten or deleted, so a vandal can't erase a page's history;
  - a whole page, or the whole database, **cannot be deleted** from the app;
  - only the data Firepad uses (`history`, `checkpoint`, `users`) can be written, so no junk data;
  - page names are limited to 64 characters.

### PenDown v2 data (`/_v2`, `/_config`)

- v2 pages live under `/_v2/<pageId>`. As before, a page can be read only by someone who knows its name;
  `/_v2` itself can't be read, so nobody can list the pages.
- Edits (`updates`) can only be **added**, never changed or deleted. The compacted copy (`snapshot`) can
  only move forward, never back to an older state, and can't be deleted.
- Edit times and "who is here" entries must use the server's clock, so they can't be faked.
- `/_config` (for example the list of host accounts, from Phase 2) can only be changed in the
  Firebase console. The app can't read it or write it.
- Page names starting with `_` are reserved for the app. Old-style pages can't be created with them.
- Old Firepad pages (`/<pageId>/history` …) keep the same rules as before, so the old site keeps
  working while v2 is being rolled out.

### Deploying the rules

1. Open the Firebase console → project **pendown-navi** → **Realtime Database** → **Rules** tab.
2. Replace the rules with the contents of `database.rules.json`.
3. Click **Publish**.
4. Check: open `https://pendown-navi.firebaseio.com/.json?shallow=true` in a private window. It should say **Permission denied**.

### Testing the rules locally

Needs Node.js and Java 11+.

```
npm install
npm run test:rules
```

## The v2 editor

Firepad and CodeMirror were removed in v2 (they stay in git history). The new editor is built so that page
content, which anyone with an unlocked link can change, is never turned into running code or raw styling:

- **No raw HTML from the database.** Page content is a Yjs document that ProseMirror turns into elements through
  a fixed schema. Old Firepad pages are converted to that schema too (no `innerHTML`).
- **Links:** only `http:`, `https:` and `mailto:` links are kept, when typing, pasting, converting old pages
  and exporting Markdown.
- **Colours, sizes, highlight:** checked against a strict pattern before they become CSS (`src/editor/styleAttrs.ts`),
  so a crafted value such as `red;position:fixed` is dropped instead of restyling the page for everyone.
- **Code block language names** are limited to letters, digits and `+#-`.
- Old images become a link (`[image] https://…`), not an embedded image, and only for `http(s)` addresses.

## Host sign-in and locked pages (Phase 2)

- **Who is a host** is decided only by `/_config/teachers/<uid>: true`, which can be set only in the Firebase
  console. Signing in with any other Google account gives no extra rights. A host can read their own entry (so the
  app can say "you're set up"), but nobody can list the hosts.
- **Claiming a page** (`meta/owner`) is allowed only for a host, and only if the page has no owner yet. The owner can
  give it up again, but not while it is locked.
- **A locked page** (`meta/locked`, only the owner can switch it) refuses new edits, snapshots and "last edited"
  updates from everyone except the owner. That is checked by the database, not just hidden in the app, so a `?view`
  link and a locked page are different things: only the lock protects the text.
- **Follow mode** (`live`) can only be written by the page owner, so audience members cannot move each other's screens.
  The scroll position is checked to be a small number pair, with the server's time.
- In the "who's here" list, only the page owner can appear as `teacher` (the stored name for the host role).
- `/_config/public` is the one readable part of `/_config`; it holds only non-secret switches (poll fallback).

## Live tools (Phase 3)

- Only the page owner can start, close or clear a poll, open, close or clear hands and Q&A, mark questions answered or
  hidden, or run the timer (opening a tool needs a locked page). The database checks this, not just the app. The
  audience entries listed below are the only other writes under `class`.
- The audience (anyone with the link, signed in or not) can write only while the page is **locked** and the tool is **open**:
  a vote per audience id (which they can change), raising and lowering their own hand, and new questions. If the
  host unlocks the page or closes the tool, the write is refused.
- Audience ids (16 letters/digits, kept in the browser) are honesty-based: the database cannot tell browsers apart. A
  audience member who clears browser storage, or who writes under another id, gets a new id and can vote again or ask more.
  For the same reason **any audience member can change or remove another audience id's vote or raised hand** while the tool is
  open (they would have to read that id from the page data first). This is meant for a class or meeting, not for exams or
  secret ballots.
- Everything under `class` (questions, raised-hand names, votes) is readable by anyone who has the page link. The app
  shows no name next to a question or vote, but they are **not anonymous**: the same per-browser audience id keys the
  raised hand (`hands/list/<id>`, which stores the typed name), the vote (`votes/<id>`), the question limit marker
  (`qa/last/<id>`) and the `by` field of each question, so anyone reading the raw page data can link a question or a
  vote to a raised-hand name.
- Each audience id can ask one question per 30 seconds, and one question per write. An audience member cannot delete their own
  "last asked" marker (only the owner can), so the 30-second limit cannot be reset by that id. Only the owner can mark a
  question answered or hidden; nobody else can edit or delete a question.
- Lengths are limited (question 280, name 40, poll question 200, option 80, timer 1 minute to 3 hours) and every time
  uses the server clock.

## Cleanup report (Phase 4c, twice a year)

- `.github/workflows/cleanup.yml` uses one secret, `FIREBASE_SERVICE_ACCOUNT` (a Firebase service account key with full
  database access). It is used only in that workflow's last step; package install scripts are switched off
  (`npm ci --ignore-scripts`) and the job can only read the repository.
- The workflow **deletes** (`DRY_RUN: 'false'`; it started report-only, and any value other than exactly `'false'`
  only reports). It deletes
  only random-named pages with no host owner and no activity for 30 days (at most 500 per run), and sync updates
  already inside a page's snapshot and older than a day.
- The log shows **counts only**. Page IDs, paths and error details from libraries are never printed (Action logs are
  public and a page ID works as a link). Nothing is uploaded as an artifact.

## Known limits

- Anyone who has (or guesses) the link of an **unlocked** page can still **edit** it, or add text that removes all
  content. Undo can bring recent text back. Short custom names like `#a` or `#python` are easy to guess, so use the
  random IDs for anything private, and lock pages you teach from. `?view` links only hide the editing tools; they are
  not a lock.
- Anyone with a page link can still **read** it, locked or not (the audience needs to).
- The `apiKey` in `src/firebase.ts` is public by design. It is not a secret.
- The deploy workflow uses no secrets; only the cleanup report uses one (see above).
