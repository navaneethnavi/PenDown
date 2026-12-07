import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { hadSession, SESSION_HINT_KEY } from '../../src/auth/session';
import { signInErrorMessage } from '../../src/auth/auth';

afterEach(() => localStorage.clear());

describe('signInErrorMessage', () => {
  it('explains a blocked pop-up', () => {
    expect(signInErrorMessage('auth/popup-blocked')).toBe(
      'Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.',
    );
  });
  it('treats a closed pop-up as cancelled', () => {
    expect(signInErrorMessage('auth/popup-closed-by-user')).toBe('Sign-in was cancelled.');
    expect(signInErrorMessage('auth/cancelled-popup-request')).toBe('Sign-in was cancelled.');
  });
  it('explains an address that is not allowed yet', () => {
    expect(signInErrorMessage('auth/unauthorized-domain')).toBe(
      "Sign-in isn't set up for this address yet (Firebase → Authentication → Authorized domains).",
    );
  });
  it('explains no connection', () => {
    expect(signInErrorMessage('auth/network-request-failed')).toBe('No connection. Check the internet and try again.');
  });
  it('has a plain fallback', () => {
    expect(signInErrorMessage('auth/something-else')).toBe("Sign-in didn't work. Please try again.");
  });
});

describe('session hint', () => {
  it('is false when nobody signed in before', () => {
    expect(hadSession()).toBe(false);
  });
  it('is true after a sign-in left the hint', () => {
    localStorage.setItem(SESSION_HINT_KEY, '1');
    expect(hadSession()).toBe(true);
  });
  it('is false when storage is blocked', () => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new Error('blocked');
    };
    try {
      expect(hadSession()).toBe(false);
    } finally {
      Storage.prototype.getItem = orig;
    }
  });
  it('session.ts does not import firebase/auth (keeps it out of the main bundle)', () => {
    const src = readFileSync('src/auth/session.ts', 'utf8'); // tests run from the project folder
    expect(src).not.toMatch(/from ['"]firebase\/auth['"]/);
  });
});
