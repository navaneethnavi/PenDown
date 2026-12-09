import type { VitePWAOptions } from 'vite-plugin-pwa';

/**
 * Installable app (spec §5.8): the service worker precaches only the built app shell.
 * No runtime caching, so database, sign-in and other cross-origin requests always go
 * to the network. Registration lives in src/pwa.ts.
 */
export const pwaOptions: Partial<VitePWAOptions> = {
  injectRegister: false,
  registerType: 'autoUpdate',
  devOptions: { enabled: false },
  includeManifestIcons: false, // the glob below already has them (no duplicate precache entries)
  manifest: {
    id: '/PenDown/',
    name: 'PenDown',
    short_name: 'PenDown',
    description: 'A live notepad for hosting sessions — your audience follows along.',
    start_url: '/PenDown/',
    scope: '/PenDown/',
    display: 'standalone',
    theme_color: '#ffffff',
    background_color: '#ffffff',
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{html,js,css,png,svg,ico}'],
    // Any link into the app (#pageId, ?view#pageId) opens the cached shell when offline.
    navigateFallback: 'index.html',
    // A new deploy takes over at once; open tabs get a "reload" notice (src/pwa.ts).
    skipWaiting: true,
    clientsClaim: true,
    cleanupOutdatedCaches: true,
  },
};
