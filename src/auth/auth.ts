/**
 * Google sign-in for the teacher (lazy-loaded; see session.ts).
 * Uses a pop-up window, not a redirect: redirects are unreliable in Safari/iPad.
 */
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as fbSignOut,
  type Auth,
} from 'firebase/auth';
import { get, ref } from 'firebase/database';
import { app, db } from '../firebase';
import { setSessionHint } from './session';

export interface TeacherUser {
  uid: string;
  name: string;
  /** Listed in /_config/teachers (set in the Firebase console). */
  isTeacher: boolean;
}

let auth: Auth | null = null;

function theAuth(): Auth {
  if (!auth) {
    auth = getAuth(app);
    if (import.meta.env.VITE_DB_EMULATOR === '1') {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    }
  }
  return auth;
}

/**
 * Reads the teacher entry, retrying a few times: right after sign-in the
 * database connection may not have the new sign-in yet, so the first read
 * can be refused even for a real teacher. A missing entry is simply "no".
 */
export async function checkTeacher(read: () => Promise<unknown>, tries = 4, delayMs = 500): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    try {
      return (await read()) === true;
    } catch {
      if (i < tries - 1) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  return false;
}

function isTeacher(uid: string): Promise<boolean> {
  return checkTeacher(async () => (await get(ref(db, `_config/teachers/${uid}`))).val());
}

/** Calls cb with the signed-in user (or null) now and on every change. */
export function watchUser(cb: (u: TeacherUser | null) => void): () => void {
  let latest = 0;
  return onAuthStateChanged(theAuth(), async (u) => {
    const mine = ++latest;
    setSessionHint(u !== null);
    if (!u) return cb(null);
    const teacher = await isTeacher(u.uid);
    if (mine !== latest) return; // signed out (or in again) while checking: a newer answer wins
    cb({ uid: u.uid, name: u.displayName || u.email || 'Google account', isTeacher: teacher });
  });
}

export async function signIn(): Promise<void> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(theAuth(), provider);
}

export async function signOut(): Promise<void> {
  await fbSignOut(theAuth());
  setSessionHint(false);
}

/** A plain-language message for a failed sign-in (Firebase error code in, sentence out). */
export function signInErrorMessage(code: string): string {
  switch (code) {
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Tap Teacher sign-in again; if it is still blocked, allow pop-ups for this site.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled.';
    case 'auth/unauthorized-domain':
      return "Sign-in isn't set up for this address yet (Firebase → Authentication → Authorized domains).";
    case 'auth/network-request-failed':
      return 'No connection. Check the internet and try again.';
    default:
      return "Sign-in didn't work. Please try again.";
  }
}
