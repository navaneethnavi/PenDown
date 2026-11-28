# PenDown security notes

## Database rules (`database.rules.json`)

- **Nobody can list or read the whole database.** A page can only be read by someone who knows its name (the part after `#`).
- **Anyone with a page link can still edit that page** (same as before), but:
  - past edits (`history`) can only be **added**, never overwritten or deleted, so a vandal can't erase a page's history;
  - a whole page, or the whole database, **cannot be deleted** from the app;
  - only the data Firepad uses (`history`, `checkpoint`, `users`) can be written, so no junk data;
  - page names are limited to 64 characters.

### PenDown v2 data (`/_v2`, `/_config`)

- v2 pages live under `/_v2/<pageId>`. As before, a page can be read only by someone who knows its name;
  `/_v2` itself can't be read, so nobody can list the pages.
- Edits (`updates`) can only be **added**, never changed or deleted. The compacted copy (`snapshot`) can
  only move forward, never back to an older state, and can't be deleted.
- Edit times and "who is here" entries must use the server's clock, so they can't be faked.
- `/_config` (for example the list of teacher accounts, from Phase 2) can only be changed in the
  Firebase console. The app can't read it or write it.
- Page names starting with `_` are reserved for the app. Old-style pages can't be created with them.
- Old Firepad pages (`/<pageId>/history` …) keep the same rules as before, so the old site keeps
  working while v2 is being rolled out.

### Deploying the rules

1. Open the Firebase console → project **pendown-navi** → **Realtime Database** → **Rules** tab.
2. Replace the rules with the contents of `database.rules.json`.
3. Click **Publish**.
4. Check: open `https://pendown-navi.firebaseio.com/.json?shallow=true` in a private window. It should say **Permission denied**.

### Testing the rules locally

Needs Node.js and Java 11+.

```
npm install
npm run test:rules
```

## Firepad patches (`firepad.min.js`)

Firepad is no longer maintained, so two fixes were made directly in `firepad.min.js` (search for `SECURITY (PenDown)`):

1. **Image XSS.** Image attributes are now HTML-escaped. Before, an image URL like `x" onerror="...` ran JavaScript for every viewer.
2. **CSS injection.** Font, color and size values are only turned into CSS if they look like plain values.

## Known limits (not fixed by these rules)

- Anyone who has (or guesses) a page link can still **edit** it, or add text that removes all content. Undo/history can bring it back. Short custom names like `#a` or `#python` are easy to guess, so use the random IDs for anything private.
- For a real fix (teacher login, read-only links for students), see the "Option B" plan.
- The `apiKey` in `index.html` is public by design. It is not a secret.
