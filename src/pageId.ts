/** Longest page name the database rules accept. */
export const MAX_PAGE_ID = 64;

export interface ParsedHash {
  pageId: string | null;
  view: boolean;
}

/**
 * Reads the page name from the URL hash, the same way the old app did: it
 * removed every '#' and used the rest as typed in the address (so %-encoding
 * stays, which is how old pages were stored). Slashes at either end are dropped,
 * as Firebase did for the old app. Anything after '?' is options; only `view`
 * is used. Names with characters Firebase forbids are returned as-is, so the
 * app can show "This link is not valid".
 */
export function parseHash(hash: string): ParsedHash {
  const raw = hash.replace(/#/g, '');
  const q = raw.indexOf('?');
  const idPart = q === -1 ? raw : raw.slice(0, q);
  const options = q === -1 ? [] : raw.slice(q + 1).split('&');

  const pageId = idPart.replace(/^\/+|\/+$/g, '');

  if (!pageId || pageId.length > MAX_PAGE_ID) {
    return { pageId: null, view: false };
  }
  return { pageId, view: options.includes('view') };
}

/** True for a Firebase push ID (the random page names the app creates). */
export function isRandomId(id: string): boolean {
  return /^-[A-Za-z0-9_-]{19}$/.test(id);
}
