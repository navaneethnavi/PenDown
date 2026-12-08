# PenDown v2 Phase 4(c) (Weekly Cleanup Report) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** A weekly GitHub Action reports, as counts only, how many old random-named pages and how many already-snapshotted sync updates could be removed from the database; deletion exists in code but stays off.

**Architecture:** A small Node script (`scripts/cleanup/`) talks to the Realtime Database over REST with an OAuth token from the service account (`firebase-admin/app` `cert().getAccessToken()`). Pure decision logic (`plan.ts`) is separate from I/O (`db.ts`) and the walk over pages (`run.ts`), so all decisions are unit-tested with an in-memory database; one emulator test runs the real REST code. The workflow runs it with `DRY_RUN: 'true'`.

**Tech Stack:** Node 22 (`fetch`), TypeScript via `tsx`, Vitest, **new dev dependency `firebase-admin`** (only for the service-account token; never in the app bundle).

**Spec:** `docs/superpowers/specs/2026-11-28-pendown-v2-design.md` §5.8 ("Cleanup Action"). Master plan: `docs/superpowers/plans/2026-11-28-pendown-v2.md` ("Phases 2–4", item (c)).

**Resuming:** tick boxes here; every task ends in a commit on branch `cleanup` (from `master` 3130b05).

## Decisions (user's and builder's; listed for the user to check)

- **Whiteboard (4a) deferred** (user, 2026-12-08): screen share / excalidraw.com covers live drawing. Spec §5.8 and the master plan say so.
- **Teacher-owned pages are always kept** (user, 2026-12-08), like custom-named pages. Only random push-ID pages with no `meta/owner` can be candidates.
- **Activity time** of a page = newest of v2 `meta/lastEdit`, v2 `meta/created`, v1 newest `history/<rev>/t`, and the page ID's own push time (ignored if more than 10 min in the future). Stale = activity older than 30 days. A page present as v1 `/<id>` and v2 `/_v2/<id>` is one page; both are removed together.
- **Update pruning** (all v2 pages that are kept, custom-named included): remove `updates/<k>` only when `k < snapshot/upTo` (strictly; `upTo` itself stays because the snapshot rule needs it) **and** `k`'s push time is more than 24 h old (margin for slow clients). Pages without a snapshot are left alone.
- **Cheap reads:** key lists use REST `?shallow=true`; per page only `meta`, `snapshot/upTo`, shallow `updates`, shallow v1 `history` plus the one newest `history/<rev>/t` (newest found with `revisionFromId`, because Firepad IDs don't sort by key).
- **Mode:** only `DRY_RUN === 'false'` deletes; anything else (unset, `true`, typo) reports. At most `MAX_DELETES = 500` pages per run. Removals are batched multi-path `PATCH` with `null`s, 100 paths per request.
- **Token in a header** (`Authorization: Bearer`), never in a URL. Errors print only `database request failed (<status>)`, never a path.
- Workflow: Mondays 03:17 UTC + manual run; `npm ci --ignore-scripts` (no package install scripts in the job that holds the secret); no artifacts.

## Global Constraints

- Free only (GitHub Pages + Firebase Spark). Only new dependency: `firebase-admin` (devDependency).
- Logs print **counts only, never page IDs** (Action logs are public and page IDs work as links). No artifacts uploaded.
- Report-only by default (`DRY_RUN=true`); turning deletion on is a separate change the user approves.
- Custom-named pages are always kept; teacher-owned pages are always kept.
- No secrets in the repo; the service account JSON lives only in the GitHub Secret `FIREBASE_SERVICE_ACCOUNT`.
- Main JS chunk ≤ 256,000 bytes gzipped and unchanged (no app code changes); `npm test`, `npx tsc --noEmit`, `npm run build` pass. No database rule changes. Nothing is pushed or PR'd without the user's yes. No attribution lines in commits.

## Review Focus

1. **Page ID or path leaking into output** (including error messages) → only counts appear. Test: Task 1 `report contains no page ids`; Task 2 `failed request message has no path`.
2. **Typo'd or missing `DRY_RUN`** → report only, nothing deleted. Test: Task 3 `dryRunFromEnv only 'false' deletes`.
3. **Freshly created page with no edits yet** (no `lastEdit`, no history) → kept because of its push-ID time. Test: Task 1 `new page with only its id time is recent`.
4. **Crafted future-dated page ID** → its ID time is ignored, so it can still go stale. Test: Task 1 `future id time ignored`.
5. **Update equal to `upTo`, or a recent update older than `upTo`** → kept. Test: Task 1 `prune keeps upTo and recent keys`.

---

### Task 1: Decision logic (spec edits included)

**Files:**
- Create: `scripts/cleanup/plan.ts`, `tests/unit/cleanup.plan.test.ts`
- Modify: `tsconfig.json` (include `scripts/cleanup`), spec §5.8 + master plan (whiteboard deferred, owned pages kept), this plan

**Interfaces:**
- Produces (`scripts/cleanup/plan.ts`):
  - `STALE_MS = 30 * 86_400_000`, `PRUNE_MARGIN_MS = 86_400_000`, `FUTURE_SLACK_MS = 600_000`
  - `isRandomPageId(id: string): boolean` — `/^-[0-9A-Za-z_-]{19}$/`
  - `interface PageFacts { id: string; owner: string | null; lastEdit: number | null; created: number | null; newestHistoryT: number | null }`
  - `activityTime(f: PageFacts, now: number): number`
  - `decide(f: PageFacts, now: number): 'custom' | 'owned' | 'recent' | 'stale'` (custom checked first, then owned)
  - `newestRevision(keys: string[]): string | null` (uses `revisionFromId` from `src/migrate/firepadDoc.ts`)
  - `prunableUpdateKeys(keys: string[], upTo: string, now: number): string[]` (uses `pushIdTime` from `src/sync/pushId.ts`)
  - `interface Counts { v1Pages; v2Pages; keptCustom; keptOwned; keptRecent; stale; deleted; pagesWithPrunable; prunableUpdates; prunedUpdates }` (all `number`)
  - `emptyCounts(): Counts`; `formatReport(c: Counts, dryRun: boolean): string` (first line `PenDown cleanup — DRY RUN (nothing deleted)` or `PenDown cleanup — DELETE`, then one `label: n` line per count)

- [x] **Step 1: Failing tests** — random vs custom ids (`-` + 19 chars; `math`, `_v2`, 21-char); owned page → `'owned'` even if ancient; custom → `'custom'`; `new page with only its id time is recent` (id made from `now - 1 day`); old id + `lastEdit` 2 days ago → recent; old id + `newestHistoryT` 40 days ago → stale; `future id time ignored` (id dated `now + 1 year`, nothing else → stale); `newestRevision(['A9','B10','A0'])` → `'B10'`, `[]` → null; `prune keeps upTo and recent keys`; `report contains no page ids` (format counts from a run over ids, assert none of the ids appear).
- [x] **Step 2:** `npx vitest run tests/unit/cleanup.plan.test.ts` → FAIL (module missing).
- [x] **Step 3:** Implement `plan.ts`.
- [x] **Step 4:** Tests PASS; `npx tsc --noEmit` passes.
- [x] **Step 5:** Commit `phase4c: cleanup decision logic; plan; whiteboard deferred`.

### Task 2: Database access and the page walk

**Files:**
- Create: `scripts/cleanup/db.ts`, `scripts/cleanup/run.ts`, `tests/unit/cleanup.run.test.ts`

**Interfaces:**
- Produces (`db.ts`):
  - `interface CleanupDb { listKeys(path: string): Promise<string[]>; get(path: string): Promise<unknown>; remove(paths: string[]): Promise<void> }` (`''` = root; missing node → `[]` / `null`)
  - `memoryDb(data: Record<string, unknown>): CleanupDb & { data: Record<string, unknown>; removeCalls: number }`
  - `restDb(o: { baseUrl: string; ns?: string; token: () => Promise<string>; fetchFn?: typeof fetch }): CleanupDb`
- Produces (`run.ts`): `MAX_DELETES = 500`; `runCleanup(db: CleanupDb, o: { dryRun: boolean; now: number; maxDeletes?: number }): Promise<Counts>`

- [x] **Step 1: Failing tests** (memoryDb fixture: v1-only stale random page, v2-only stale random page, page in both, owned stale page, custom page with prunable updates, recent page): dry run → `removeCalls === 0`, counts right; delete → both `/<id>` and `/_v2/<id>` gone for the shared page, owned and custom untouched; `maxDeletes: 1` → `deleted === 1`; prune removes only the prunable `updates/<k>` of kept pages; `restDb` with a fake `fetchFn`: shallow URL `…/_v2.json?shallow=true` (with `&ns=` when set), `Authorization: Bearer <token>` header, no token in URL, remove → one `PATCH` to `/.json` with `{ path: null }`; `failed request message has no path` (fetch returns 401 → error message is exactly `database request failed (401)`).
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement `db.ts` and `run.ts` (skip root keys starting with `_`; stale pages are not also pruned).
- [x] **Step 4:** Tests PASS.
- [x] **Step 5:** Commit `phase4c: cleanup walk over pages, REST database access`.

### Task 3: Entry point and emulator test

**Files:**
- Create: `scripts/cleanup/main.ts`, `tests/cleanup.emulator.ts`, `tests/unit/cleanup.main.test.ts`
- Modify: `package.json` (`firebase-admin` dev dep; script `"test:cleanup": "firebase emulators:exec --only database --project pendown-navi \"npx tsx tests/cleanup.emulator.ts\""`)

**Interfaces:**
- Produces: `dryRunFromEnv(v: string | undefined): boolean` (true unless exactly `'false'`) — **built in `plan.ts`**, so `main.ts` has no exports and simply runs. `main.ts`: with `FIREBASE_DATABASE_EMULATOR_HOST` set → `restDb({ baseUrl: 'http://<host>', ns: 'pendown-navi', token: async () => 'owner' })`; else `cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)).getAccessToken()` against `https://pendown-navi.firebaseio.com`. Prints `formatReport`; on any error prints `Cleanup failed: <message>` (messages come from `restDb`, no paths) and exits 1.

- [x] **Step 1: Failing test** `dryRunFromEnv only 'false' deletes` (`undefined`, `'true'`, `'False'`, `'no'` → true; `'false'` → false).
- [x] **Step 2:** Run → FAIL. **Step 3:** Implement `main.ts`, install `firebase-admin -D`. **Step 4:** PASS.
- [x] **Step 5:** `tests/cleanup.emulator.ts`: seed with owner REST (same fixture shape as Task 2, real push-style keys), run dry (assert nothing changed, counts), run delete (assert stale gone, owned/custom/recent kept, only prunable updates gone), then run `main.ts` as a child process in both modes and assert stdout contains no seeded page id. `npm run test:cleanup` → all pass.
- [x] **Step 6:** Commit `phase4c: cleanup entry point and emulator test`.

### Task 4: Workflow and docs

**Files:**
- Create: `.github/workflows/cleanup.yml`
- Modify: `README.md` (section "Releasing Phase 4(c) — cleanup report (one-time steps, in this order)"), `SECURITY.md`

- [x] **Step 1:** Workflow `Cleanup report`: `schedule: cron '17 3 * * 1'`, `workflow_dispatch`, `permissions: contents: read`, `concurrency: cleanup`, Node 22, `npm ci --ignore-scripts`, step `npx tsx scripts/cleanup/main.ts` with `env: DRY_RUN: 'true'` and `FIREBASE_SERVICE_ACCOUNT: ${{ secrets.FIREBASE_SERVICE_ACCOUNT }}`; no artifacts.
- [x] **Step 2:** README steps: (1) Firebase console → Project settings → Service accounts → Generate new private key (keep private, never commit); (2) GitHub → Settings → Secrets and variables → Actions → New repository secret `FIREBASE_SERVICE_ACCOUNT` = whole JSON, then delete the local file; (3) after merge, Actions → Cleanup report → Run workflow, read the counts; (4) later, a separate PR flips `DRY_RUN` to `'false'`. SECURITY.md: the secret, counts-only logs, report-only default.
- [x] **Step 3:** Commit `phase4c: weekly cleanup report workflow, release notes`.

### Task 5: Verify

- [x] `npm test`, `npx tsc --noEmit`, `npm run build` pass; `gzip -c dist/assets/index-*.js | wc -c` unchanged (≤ 256,000); `grep -rl firebase-admin dist` finds nothing.
- [x] `npm run test:cleanup` and `npm run test:rules` pass (Java on PATH).
- [x] Tick this plan with results; commit `phase4c: plan ticked with check results`.

## Results (2026-12-08)

- `npm test`: 30 files, 303 tests pass (cleanup: 23). `npx tsc --noEmit` clean. `npm run build` OK; main chunk 208,732 bytes gzipped (unchanged; `firebase-admin` not bundled; the only `firebase-admin` text in `dist` is an existing error string inside the `firebase` SDK).
- `npm run test:cleanup` (emulator): 14 passed, 0 failed — dry run changes nothing; delete mode removes v1 + v2 stale pages, keeps owned/custom/recent, prunes only covered updates older than 24 h; `main.ts` in both modes prints counts only (no seeded page ID in stdout/stderr).
- Error output checked by hand: missing secret → `Cleanup failed: FIREBASE_SERVICE_ACCOUNT is not set`; broken or fake key JSON → `Cleanup failed: unexpected error (details hidden: logs are public)` (key text not printed); exit code 1.
- Deviations: `dryRunFromEnv` lives in `plan.ts`; the shared test fixture is in `tests/unit/cleanupIds.ts`; the emulator test starts `main.ts` with `node --import tsx` (no shell).
- Not verified: the workflow on GitHub (needs the secret and a merge). `npm ci --ignore-scripts` relies on esbuild's platform package without its postinstall step.
- `npm run test:rules`: 139 passed, 0 failed (no rule changes). Workflow YAML parses; `DRY_RUN` is `true`.
- No browser check: no app code changed.
