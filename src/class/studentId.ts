const ID_KEY = 'pendown.sid';
const NAME_KEY = 'pendown.name';
const ID_RE = /^[a-z0-9]{16}$/;
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

function fresh(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let id = '';
  for (const b of bytes) id += ALPHABET[b % ALPHABET.length];
  return id;
}

function defaultStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** Anonymous per-browser student id. Blocked storage gives a fresh id each call. */
export function studentId(storage?: Storage): string {
  try {
    const st = storage ?? defaultStorage();
    if (st) {
      const saved = st.getItem(ID_KEY);
      if (saved && ID_RE.test(saved)) return saved;
      const id = fresh();
      st.setItem(ID_KEY, id);
      return id;
    }
  } catch {
    /* storage blocked */
  }
  return fresh();
}

export function savedName(storage?: Storage): string {
  try {
    const st = storage ?? defaultStorage();
    return st?.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string, storage?: Storage): void {
  try {
    const st = storage ?? defaultStorage();
    st?.setItem(NAME_KEY, name);
  } catch {
    /* storage blocked */
  }
}
