# PenDown

A live notepad for hosted sessions (classes, talks, meetings): the host types, the audience opens the page link and sees the text appear live.

Live site: https://navaneethnavi.github.io/PenDown/ — open it without `#…` to start a new page, or share `…/PenDown/#<page>`.
Add `?view` to a link (`…/#<page>?view`) to open it read-only.

*Wording:* the app says **Host** (the person who signs in and runs the page) and **Audience** (everyone following along).
Database names from earlier versions stay as they are (`/_config/teachers`, `class`, the `teacher` role in presence),
so no data or rules had to change.

Version 2 uses a Tiptap/ProseMirror editor (native text selection, works well on iPad) and Yjs for live sync,
stored in the same free Firebase Realtime Database as before. Old pages are converted automatically the first time
they are opened; the old data itself is never changed.

**Host features (Phase 2).** Everyday use needs no login. From the **⋯** menu anyone can **Share** (QR code first;
the links are under **Show links**, and an unlocked page says that anyone can still edit it, with **Lock page** for the host) and **Present** (big text, full screen). The host signs in with Google from the same menu to **claim** a page,
**lock** it (only the host can edit; the database enforces this) and turn on **Audience follows me** (the
audience's screens scroll with the host's). The audience never signs in.

**Install as an app (Phase 4).** PenDown can be installed from the browser (Chrome/Edge: the install icon in the
address bar; iPad/iPhone Safari: Share → Add to Home Screen). The app itself opens without a connection, but a page
still needs one: offline it says so and opens by itself when the connection is back. After a new deploy, open tabs
show "PenDown was updated — reload to get the new version." and the next load is the new version; nothing reloads
by itself. Nothing in the database or sign-in is cached by the app.

- Design: [`docs/superpowers/specs/2026-11-28-pendown-v2-design.md`](docs/superpowers/specs/2026-11-28-pendown-v2-design.md)
- Plans and progress: [Phase 1](docs/superpowers/plans/2026-11-28-pendown-v2.md),
  [Phase 2](docs/superpowers/plans/2026-12-07-pendown-v2-phase2.md),
  [Phase 3](docs/superpowers/plans/2026-12-07-pendown-v2-phase3.md),
  [Phase 4b — PWA](docs/superpowers/plans/2026-12-08-pendown-v2-phase4b.md)
- Security notes: [`SECURITY.md`](SECURITY.md)

## Working on it

Needs Node.js 22+. The database tests also need Java 11+ (on this PC:
`C:\Program Files\Eclipse Adoptium\jre-21.0.13.10002-hotspot\bin` must be on `PATH`).

| Command | What it does |
|---|---|
| `npm install` | install everything |
| `npm test` | unit tests (fast, no Java) |
| `npm run test:rules` | database rules tests on the local emulator |
| `npm run test:sync` | live-sync and migration tests on the local emulator |
| `npm run emulator` | start a local test database (port 9000) and test sign-in (port 9099) |
| `npm run dev:emu` | run the app against them (http://localhost:5173/PenDown/) |
| `npm run dev` | run the app against the **real** database — careful |
| `npm run build` | production build into `dist/` (with the service worker and app manifest) |
| `npm run preview` | serve `dist/` at http://localhost:4173/PenDown/ — uses the **real** database |

`npx tsx scripts/migrate-check.ts <export.json>` converts every page of a database export (for example the backup)
without writing anything, and prints counts only. Never commit the backup or any export: it holds real pages.

GitHub Actions runs `npm test` and the build on every push to `master`, then publishes `dist/` to GitHub Pages.
The emulator tests are not run there (they need Java); run them locally before merging.

App icons (`public/icons/`) are made from the mark in `public/logo.png` by `scripts/make-icons.ps1` (Windows).
The service worker exists only in production builds; `npm run dev` has none.

## Releasing Phase 1 (one-time steps, in this order)

1. **Test, then publish the new database rules.** Run `npm run test:rules` (needs Java) and check it ends with
   "0 failed". Then: Firebase console → project `pendown-navi` → Realtime Database → Rules →
   paste `database.rules.json` → Publish. The old site keeps working under these rules.
2. **Check the old site still works:** open one or two old page links on https://navaneethnavi.github.io/PenDown/.
3. **Merge the Phase 1 pull request** into `master`.
4. **Switch GitHub Pages to Actions:** GitHub → repository → Settings → Pages → Source: **GitHub Actions**.
   Then check the "Deploy to GitHub Pages" run under the Actions tab turns green.
5. **Check:** open 2–3 old links (a random one and a renamed one like `#python-class`). Each should show its old
   text; the first open converts it.

**Rollback**, if something is wrong: revert the merge commit on `master`, and set Settings → Pages → Source back to
"Deploy from a branch: `master`, `/ (root)`". Old pages were never modified, so the old site works again as before;
anything typed in v2 meanwhile stays in the database under `/_v2` (not shown by the old site).

Known gap: someone who still has an old-site tab open after the switch could type into the old page; that text would
not show up in v2.

## Releasing Phase 2 — host sign-in (one-time steps, in this order)

1. **Test, then publish the new database rules.** Run `npm run test:rules` (needs Java) and check it ends with
   "0 failed". Then Firebase console → `pendown-navi` → Realtime Database → Rules → paste `database.rules.json` →
   **Publish**. Everything keeps working as before: the new rules only add owner/lock checks.
2. **Turn on Google sign-in:** Firebase console → Authentication → (Get started, if asked) → Sign-in method →
   **Google** → Enable → choose your support e-mail → Save.
3. **Allow the site's address:** Authentication → Settings → Authorized domains → **Add domain** →
   `navaneethnavi.github.io`.
4. **Merge the Phase 2 pull request** and wait for the "Deploy to GitHub Pages" run to turn green.
5. **Find your account ID:** on the live site open any page → **⋯** → **Host sign-in** → sign in with your Google
   account (allow the pop-up if the browser asks). The menu says "not a host account" → tap **Copy my ID**.
6. **Make yourself a host:** Firebase console → Realtime Database → **Data** → hover the top line → **+** →
   name `_config`, then inside it `teachers`, then inside that your copied ID with the value `true`
   (the path is `/_config/teachers/<your ID> = true`).
7. **Check:** reload the page → **⋯** shows **Claim this page**. Claim it, tap **Lock page**, then open the same page
   in a private window (signed out): it must be read-only with the "locked by the host" note. Try **Audience
   follows me** with a phone on the `?view` link.

**Optional — large-class mode** (only if a class may exceed about 80 people at once): in Data, add
`/_config/public/pollFallback` with `enabled: true` and `threshold: 80`. Viewers of a locked page that already has
80+ people then check for updates every 3 seconds instead of holding a live connection (the free plan allows 100).
Set `enabled: false` (or delete it) to turn it off.

**Rollback:** revert the merge on `master`. The new rules can stay: they only add checks for owners and locks.
Pages you claimed stay claimed; to free one, delete its `meta/owner` (and `meta/locked`) in the Data tab.

## Releasing Phase 3 — live tools (one-time steps, in this order)

1. **Test, then publish the new database rules.** Run `npm run test:rules` (needs Java) and check it ends with
   "0 failed". Then Firebase console → `pendown-navi` → Realtime Database → Rules → paste `database.rules.json` →
   **Publish**. Rules go first: they only add the `class` node, so the live site keeps working.
2. **Merge the Phase 3 pull request** and wait for the "Deploy to GitHub Pages" run to turn green.
3. **Try it on the live site before relying on it in class.** Sign in, open a page you own, **Lock** it, then
   **⋯ → Live tools…**. With a phone as an audience member (open the page link on the phone, not signed in): run a 1-minute
   timer and a test poll, raise a hand with a name, ask a question (a second one within 30 s should say "Wait N s"),
   then unlock the page and check the audience member's tools disappear. The browser check with emulators was not run
   automatically, so this is the first real end-to-end test.

No new console settings are needed.

**Known limits:**
- Large-audience polling viewers (only if `pollFallback` is on) have no live connection and do not see live tools.
- Audience ids are per browser and honesty-based (see `SECURITY.md`): an audience member can change or remove another
  audience member's vote or raised hand.
- Questions and votes show no name in the app but are **not anonymous**: anyone with the page link can read the raw
  page data, where the same per-browser audience id links a question or vote to that browser's raised-hand name.

**Rollback:** revert the merge on `master`. The new rules can stay: they only add the `class` node.

## Releasing Phase 4(c) — cleanup report (one-time steps, in this order)

A GitHub Action (**Cleanup report**, twice a year on 1 January and 1 July at 03:17 UTC, or by hand from the Actions tab) counts random-named pages
unused for 30+ days and sync updates already folded into a page's snapshot. Since the deletion PR it **deletes** them (`DRY_RUN: 'false'`; it
was report-only at first) and prints **counts only, never page IDs**. Custom-named pages and pages a host has claimed are never counted for
deletion. No database rules change.

1. **Make a service account key.** Firebase console → `pendown-navi` → ⚙ Project settings → **Service accounts** →
   **Generate new private key** → Generate. A `.json` file downloads. Keep it private and never put it in the repo.
2. **Save it as a GitHub secret.** GitHub → this repository → Settings → Secrets and variables → **Actions** →
   **New repository secret**. Name `FIREBASE_SERVICE_ACCOUNT`, value: the whole contents of the `.json` file. Save,
   then delete the downloaded file from your computer.
3. **Merge the Phase 4(c) pull request.**
4. **Run it once by hand.** Actions → **Cleanup report** → **Run workflow**. The log should start with
   `PenDown cleanup — DRY RUN (nothing deleted)` followed by counts. `Cleanup failed: database request failed (401)`
   means the secret is missing or wrong; `FIREBASE_SERVICE_ACCOUNT is not set` means step 2 was skipped.
5. **Turning deletion on** (done in its own pull request): **first export a backup** — Firebase console →
   Realtime Database → Data → ⋮ → **Export JSON**; keep the file private and out of the repo, since deleted pages
   cannot be brought back. Then merge the pull request that changes `DRY_RUN` to `'false'` in
   `.github/workflows/cleanup.yml`. The next run (scheduled, or Run workflow) deletes; its log starts with
   `PenDown cleanup — DELETE`. At most 500 pages are deleted per run. To go back to report-only, set `DRY_RUN` to
   `'true'`.

GitHub switches off scheduled workflows in a repository with no commits for 60 days. If that happens, the Actions tab shows a
banner on **Cleanup report**: click **Enable workflow**, or just use **Run workflow** when you want a cleanup.

Try it locally against the emulator (needs Java): `npm run test:cleanup`.

**Rollback:** delete `.github/workflows/cleanup.yml` (or disable the workflow in the Actions tab), and delete the
secret and the service account key (Project settings → Service accounts → Manage service account permissions).

*Phase 4(a), the whiteboard, is deferred (2026-12-08): screen share or excalidraw.com already shows live drawing.*
