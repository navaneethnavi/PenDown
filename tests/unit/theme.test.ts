import { beforeEach, describe, expect, it } from 'vitest';
import { applyScheme, renderedScheme, toggleScheme } from '../../src/ui/theme';

let systemDark = false;
const meta = () => document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')!.content;

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = '<meta name="color-scheme" content="light dark">';
  systemDark = false;
  window.matchMedia = ((q: string) => ({ matches: q.includes('dark') && systemDark, media: q })) as unknown as typeof window.matchMedia;
});

describe('color scheme toggle', () => {
  it('follows the system by default', () => {
    applyScheme();
    expect(meta()).toBe('light dark');
    expect(renderedScheme()).toBe('light');
  });

  it('switches to the opposite of what is shown and remembers it', () => {
    expect(toggleScheme()).toBe('dark');
    expect(meta()).toBe('dark');
    expect(localStorage.getItem('pendown.color-scheme')).toBe('dark');
  });

  it('switching back to the system choice forgets the override', () => {
    toggleScheme();
    expect(toggleScheme()).toBe('light');
    expect(meta()).toBe('light dark');
    expect(localStorage.getItem('pendown.color-scheme')).toBeNull();
  });

  it('keeps a stored choice even when the system later matches it', () => {
    toggleScheme(); // dark stored while system is light
    systemDark = true;
    applyScheme();
    expect(meta()).toBe('dark');
    expect(localStorage.getItem('pendown.color-scheme')).toBe('dark');
  });

  it('works when storage is blocked', () => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('blocked');
    };
    try {
      expect(toggleScheme()).toBe('dark');
      expect(meta()).toBe('dark');
    } finally {
      Storage.prototype.setItem = orig;
      toggleScheme(); // back to the system choice, so the in-memory fallback doesn't leak into later tests
    }
  });
});

describe('theme-color for the installed app', () => {
  const colors = () => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => m.content);
  beforeEach(() => {
    document.head.innerHTML =
      '<meta name="color-scheme" content="light dark">' +
      '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">' +
      '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#15171a">';
  });

  it('keeps the per-scheme defaults with no override', () => {
    applyScheme();
    expect(colors()).toEqual(['#ffffff', '#15171a']);
  });

  it('uses the chosen scheme colour for both when overridden, and restores defaults after', () => {
    toggleScheme(); // dark (system light)
    expect(colors()).toEqual(['#15171a', '#15171a']);
    toggleScheme(); // back to system
    expect(colors()).toEqual(['#ffffff', '#15171a']);
  });
});
