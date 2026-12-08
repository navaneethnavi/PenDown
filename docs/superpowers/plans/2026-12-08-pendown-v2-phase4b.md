# PenDown v2 Phase 4(b) (Installable PWA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PenDown can be installed as an app; the app shell opens without a network, and page data still needs a connection.

**Architecture:** `vite-plugin-pwa` (generateSW) writes the web app manifest and a Workbox service worker that precaches only the built files (HTML, JS, CSS, icons). It adds no runtime caching, so Firebase traffic (RTDB, auth, `googleapis.com`, `firebaseio.com`) is never touched. Navigations fall back to the precached `index.html`, so `/PenDown/#pageId` and `/PenDown/?view#pageId` open offline. Our own small `src/pwa.ts` registers the worker (lazy chunk, no `workbox-window`). A new deploy activates at once (`skipWaiting` + `clientsClaim`), and the open tab shows a plain "reload" notice in the `#status` toast. It never reloads by itself, so a lesson is never interrupted.

**Tech Stack:** Vite 6, TypeScript, Vitest + jsdom, **new dev dependency `vite-plugin-pwa`** (brings `workbox-build`).

**Spec:** `docs/superpowers/specs/2026-11-28-pendown-v2-design.md` §5.8 ("PWA install: `vite-plugin-pwa`, app shell cached; page data still needs a connection"). Master plan: `docs/superpowers/plans/2026-11-28-pendown-v2.md` ("Phases 2–4").

**Resuming:** tick boxes here; every task ends in a commit on branch `pwa` (from `master`).

## Decisions (builder's calls; listed for the user to check)

- **Update strategy: activate now, reload later.** The new worker takes over as soon as it is installed. A tab that was already open keeps running its loaded code and shows "PenDown was updated — reload to get the new version." (in `#status`, for 8 s). An open tab also checks for an update every hour. Auto-reloading was rejected because it could cut off a teacher mid-lesson. A "click to update" prompt (waiting worker) was rejected because it keeps old versions alive while any tab is open, which is the "stuck for days" problem.
- **Icons** are made from the hexagon "N" mark on the left of `public/logo.png` (200×60, so the mark is about 60 px; the 512 px icons are upscaled and a little soft). `public/icons/`: `icon-192.png`, `icon-512.png` (purpose `any`, transparent), `maskable-512.png` (mark at 60 % on `#15171a`), `apple-touch-icon.png` 180 px (opaque `#15171a`). Generated once by `scripts/make-icons.ps1` (Windows `System.Drawing`, no new package) and committed. A larger source logo would give sharper icons.
- **Theme colours:** `<meta name="theme-color">` per `prefers-color-scheme` (light `#ffffff`, dark `#15171a`, from `--bg` in `src/styles.css`). The manifest uses `#ffffff` for both `theme_color` and `background_color`. When the user picks light/dark with the toggle, `applyScheme` sets both metas to that scheme's colour.
- **Offline at load:** if `navigator.onLine` is false when a page is opened, the editor is not started. `#banner` says "You're offline. This page needs an internet connection — it will open by itself when you're back online.", and the `online` event reloads. Going offline *after* the page has opened keeps the existing "Offline — …" banner.
- Dev server (`npm run dev`) gets no service worker (`devOptions.enabled: false`).

## Global Constraints

- Free only (GitHub Pages + Firebase Spark). Only new dependency: `vite-plugin-pwa` (devDependency).
- No login for everyday use; students never sign in.
- No `innerHTML` with user or database data (all new text goes through `textContent`).
- Service worker: no `runtimeCaching`; precache globs only `html, js, css, png, svg, ico` (plus the manifest, added by the plugin); never routes cross-origin requests.
- `start_url`, `scope` and `id` are `/PenDown/`.
- Main JS chunk ≤ 256,000 bytes gzipped (`gzip -c dist/assets/index-*.js | wc -c`).
- `npm test`, `npx tsc --noEmit`, `npm run build` pass. Nothing is pushed or PR'd without the user's yes. No attribution lines in commits.

## Review Focus

1. **Link with `?view` or a hash opened offline** → app shell loads (navigation fallback), offline banner shows, no blank page. Test: Task 1 `navigateFallback is index.html with no denylist on the app's own paths`; browser check in Task 3.
2. **Firebase requests while a service worker controls the page** → go straight to the network (no cache). Test: Task 1 `no runtime caching` and `globPatterns cover only shell files`.
3. **First install vs. update** → first visit shows no "updated" notice; only a real controller change does. Test: Task 2 `no notice on first install`.
4. **Browser without service workers** (old Safari, private modes) → app works as before, no error. Test: Task 2 `does nothing without serviceWorker`.
5. **Back online after an offline load** → page reloads once and opens normally. Test: Task 2 `reloads on online`.

---

### Task 1: Plugin, manifest, icons, theme colours

**Files:**
- Create: `pwa.config.ts`, `public/icons/*.png`, `scripts/make-icons.ps1`, `tests/unit/pwa.config.test.ts`
- Modify: `vite.config.ts`, `tsconfig.json` (include `pwa.config.ts`), `index.html` (theme-color metas, apple-touch-icon), `src/ui/theme.ts`, `tests/unit/theme.test.ts`, `package.json`

**Interfaces:**
- Produces: `export const pwaOptions: Partial<VitePWAOptions>` in `pwa.config.ts`; `export const THEME_COLORS: Record<Scheme, string>` in `src/ui/theme.ts`.

- [x] **Step 1: Failing tests** in `tests/unit/pwa.config.test.ts`: manifest name `PenDown`, `start_url`/`scope`/`id` `/PenDown/`, `display: 'standalone'`, icons include 192 and 512 `any` and a 512 `maskable`, every icon `src` exists under `public/`; `injectRegister === false`; `workbox.runtimeCaching` undefined; `globPatterns` only shell extensions (no `webmanifest`: the plugin adds it), `includeManifestIcons: false`; `navigateFallback === 'index.html'`; `skipWaiting` and `clientsClaim` true. In `theme.test.ts`: after `applyScheme` with a stored `dark`, every `meta[name=theme-color]` content is `#15171a`; with no override they keep their media defaults.
- [x] **Step 2:** Run `npx vitest run tests/unit/pwa.config.test.ts tests/unit/theme.test.ts` → FAIL.
- [x] **Step 3:** `npm i -D vite-plugin-pwa`; write `pwa.config.ts`, add `VitePWA(pwaOptions)` to `vite.config.ts`; run `scripts/make-icons.ps1`; add metas; set theme-color in `applyScheme`.
- [x] **Step 4:** Tests PASS; `npm run build` produces `dist/manifest.webmanifest` and `dist/sw.js`.
- [x] **Step 5:** Commit `phase4b: PWA manifest, icons and shell-only service worker`.

### Task 2: Registration, update notice, offline message

**Files:**
- Create: `src/pwa.ts`, `src/offline.ts`, `tests/unit/pwa.test.ts`, `tests/unit/offline.test.ts`
- Modify: `src/main.ts`, `src/ui/header.ts` (`announce(msg, ms?)`)

**Interfaces:**
- `registerServiceWorker(env: { sw?: ServiceWorkerContainer; base: string; announce: (msg: string) => void; every?: (fn: () => void, ms: number) => void }): Promise<void>` — registers `${base}sw.js` with scope `base`; on `controllerchange` (only if a controller existed at start) announces `UPDATED_MSG`; calls `registration.update()` every 3,600,000 ms.
- `holdIfOffline(env: { online: boolean; show: (msg: string) => void; onOnline: (fn: () => void) => void; reload: () => void }): boolean` — when offline shows `OFFLINE_MSG`, reloads on `online`, returns true.
- `UPDATED_MSG = 'PenDown was updated — reload to get the new version.'`; `OFFLINE_MSG` as in Decisions.

- [x] **Step 1: Failing tests:** `does nothing without serviceWorker`; `registers sw.js under base with scope base`; `no notice on first install`; `announces once on update`; `checks for updates hourly`; `holdIfOffline` online → false and no message; offline → true, message shown, `reloads on online`.
- [x] **Step 2:** Run → FAIL.
- [x] **Step 3:** Implement; in `main.ts` call `holdIfOffline` at the start of `start()` (message in `#banner`, hide `#loading`), and after the header exists `import('./pwa')` and register in production builds only (`import.meta.env.PROD`).
- [x] **Step 4:** `npm test`, `npx tsc --noEmit`, `npm run build`, gzip size check → pass.
- [x] **Step 5:** Commit `phase4b: register the service worker, update notice, offline message`.

### Task 3: Browser check and README

- [x] `npm run build && npm run preview`; at `http://localhost:4173/PenDown/`: manifest parsed with no errors, service worker activated, install offered; offline + reload on `/PenDown/#<throwaway id>` → shell + offline banner; back online → page opens. Never type into a page (live database).
- [x] README: a short "Install as an app" note and the update behaviour.
- [x] Commit `phase4b: README notes`.

## Results (2026-12-08)

- `npm test` 280 passed; `npx tsc --noEmit` clean; `npm run build` ok; main chunk 208,732 bytes gzipped; precache 15 entries (no Firebase or googleapis in `sw.js`).
- Browser pane, `npm run preview` on port 4174, throwaway page `#pwa-check-throwaway` (nothing typed):
  - manifest linked once and parsed (name, 3 icons); service worker `/PenDown/sw.js` activated with scope `/PenDown/` and controlling the page; precache filled.
  - preview server stopped → reload of `/PenDown/?view#pwa-check-throwaway` opened the app shell from the cache.
  - `navigator.onLine` forced false (main-world script) → banner shows the offline message, no editor; an `online` event reloads and the page opens.
  - changed `sw.js` + `registration.update()` → toast "PenDown was updated — reload to get the new version.", no reload, editor kept.
  - **Not seen:** the browser's install prompt. The desktop app's browser pane blocks `window.open`, and `beforeinstallprompt` fires before a tool can listen. Chrome's install criteria (name, 192 + 512 icons, `start_url`, `display: standalone`, a controlling worker with a fetch handler) are met. Check the install icon in Chrome on the live site after merge.
