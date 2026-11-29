# PenDown

A live notepad for teaching sessions: the teacher types, students open the page link and see the text appear live.

Live site: https://navaneethnavi.github.io/PenDown/ — open it without `#…` to start a new page, or share `…/PenDown/#<page>`.
Add `?view` to a link (`…/#<page>?view`) to open it read-only.

Version 2 uses a Tiptap/ProseMirror editor (native text selection, works well on iPad) and Yjs for live sync,
stored in the same free Firebase Realtime Database as before. Old pages are converted automatically the first time
they are opened; the old data itself is never changed.

- Design: [`docs/superpowers/specs/2026-11-28-pendown-v2-design.md`](docs/superpowers/specs/2026-11-28-pendown-v2-design.md)
- Plan and progress: [`docs/superpowers/plans/2026-11-28-pendown-v2.md`](docs/superpowers/plans/2026-11-28-pendown-v2.md)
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
| `npm run emulator` | start a local test database (port 9000) |
| `npm run dev:emu` | run the app against that local database (http://localhost:5173/PenDown/) |
| `npm run dev` | run the app against the **real** database — careful |
| `npm run build` | production build into `dist/` |

`npx tsx scripts/migrate-check.ts <export.json>` converts every page of a database export (for example the backup)
without writing anything, and prints counts only. Never commit the backup or any export: it holds real pages.

GitHub Actions runs `npm test` and the build on every push to `master`, then publishes `dist/` to GitHub Pages.
The emulator tests are not run there (they need Java); run them locally before merging.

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
