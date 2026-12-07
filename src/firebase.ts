import { initializeApp } from 'firebase/app';
import { connectDatabaseEmulator, getDatabase, push, ref } from 'firebase/database';

// Public web config (not a secret; access is controlled by database.rules.json).
export const app = initializeApp({
  apiKey: 'AIzaSyCCNIvVBOSAJp5X6MD9hWykPZEzo2Ts_WU',
  authDomain: 'pendown-navi.firebaseapp.com',
  databaseURL: 'https://pendown-navi.firebaseio.com',
  projectId: 'pendown-navi',
});

export const db = getDatabase(app);

if (import.meta.env.VITE_DB_EMULATOR === '1') {
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
}

/** A new random page name (a Firebase push ID). Nothing is written. */
export function newPageId(): string {
  return push(ref(db, '_v2')).key as string;
}
