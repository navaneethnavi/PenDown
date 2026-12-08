import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pwaOptions } from '../../pwa.config';

type Icon = { src: string; sizes: string; purpose?: string };
const manifest = pwaOptions.manifest as Record<string, unknown> & { icons: Icon[] };
const wb = pwaOptions.workbox!;

describe('PWA manifest', () => {
  it('names the app and keeps it under /PenDown/', () => {
    expect(manifest.name).toBe('PenDown');
    expect(manifest.short_name).toBe('PenDown');
    expect(manifest.start_url).toBe('/PenDown/');
    expect(manifest.scope).toBe('/PenDown/');
    expect(manifest.id).toBe('/PenDown/');
    expect(manifest.display).toBe('standalone');
  });

  it('uses the light page colour for theme and background', () => {
    expect(manifest.theme_color).toBe('#ffffff');
    expect(manifest.background_color).toBe('#ffffff');
  });

  it('has 192 and 512 icons, a maskable one, and every file exists', () => {
    const has = (size: string, purpose: string) =>
      manifest.icons.some((i) => i.sizes === size && (i.purpose ?? 'any') === purpose);
    expect(has('192x192', 'any')).toBe(true);
    expect(has('512x512', 'any')).toBe(true);
    expect(has('512x512', 'maskable')).toBe(true);
    for (const i of manifest.icons) expect(existsSync(`public/${i.src}`), i.src).toBe(true);
  });
});

describe('service worker', () => {
  it('is registered by our own code, not an injected script', () => {
    expect(pwaOptions.injectRegister).toBe(false);
    expect(pwaOptions.devOptions?.enabled ?? false).toBe(false);
  });

  it('no runtime caching (Firebase traffic always goes to the network)', () => {
    expect(wb.runtimeCaching).toBeUndefined();
    expect(JSON.stringify(pwaOptions)).not.toMatch(/firebase|googleapis/i);
  });

  it('globPatterns cover only shell files', () => {
    expect(wb.globPatterns).toEqual(['**/*.{html,js,css,png,svg,ico,webmanifest}']);
  });

  it('navigateFallback is index.html with no denylist on the app\'s own paths', () => {
    expect(wb.navigateFallback).toBe('index.html');
    expect(wb.navigateFallbackDenylist).toBeUndefined();
  });

  it('a new deploy takes over at once and old caches are removed', () => {
    expect(wb.skipWaiting).toBe(true);
    expect(wb.clientsClaim).toBe(true);
    expect(wb.cleanupOutdatedCaches).toBe(true);
  });
});
