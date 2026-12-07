/**
 * Small part of sign-in that is always loaded. It must not import
 * firebase/auth: that stays in a separate download (./auth.ts), fetched only
 * when someone taps "Teacher sign-in" or was signed in before.
 */

export const SESSION_HINT_KEY = 'pendown.signedIn';

/** True if this browser was signed in last time (so sign-in should be restored at start). */
export function hadSession(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSessionHint(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(SESSION_HINT_KEY, '1');
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // storage blocked: sign-in is simply not restored automatically
  }
}

export function loadAuth(): Promise<typeof import('./auth')> {
  return import('./auth');
}
