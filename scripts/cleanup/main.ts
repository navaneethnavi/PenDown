/// <reference types="node" />
/**
 * Weekly cleanup report (spec §5.8), run by .github/workflows/cleanup.yml.
 *   DRY_RUN                       only 'false' deletes; anything else reports
 *   FIREBASE_SERVICE_ACCOUNT      service account JSON (GitHub Secret)
 *   FIREBASE_DATABASE_EMULATOR_HOST  e.g. 127.0.0.1:9000 → local emulator, no secret needed
 * Prints counts only. Error output never includes paths, page IDs or the key.
 */
import { cert } from 'firebase-admin/app';
import { restDb, type CleanupDb } from './db';
import { dryRunFromEnv, formatReport } from './plan';
import { runCleanup } from './run';

const PROJECT = 'pendown-navi';

function liveToken(json: string): () => Promise<string> {
  const credential = cert(JSON.parse(json));
  let token = '';
  let expires = 0;
  return async () => {
    if (Date.now() > expires - 300_000) {
      const t = await credential.getAccessToken();
      token = t.access_token;
      expires = Date.now() + t.expires_in * 1000;
    }
    return token;
  };
}

function openDb(): CleanupDb {
  const emu = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
  if (emu) return restDb({ baseUrl: `http://${emu}`, ns: PROJECT, token: async () => 'owner' });
  const json = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!json) throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  return restDb({ baseUrl: `https://${PROJECT}.firebaseio.com`, token: liveToken(json) });
}

/** Only messages this script wrote itself are shown; others could quote the key or a path. */
function safeMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  if (/^database request failed \((\d+|network)\)$/.test(m) || m === 'FIREBASE_SERVICE_ACCOUNT is not set') return m;
  return 'unexpected error (details hidden: logs are public)';
}

try {
  const dryRun = dryRunFromEnv(process.env.DRY_RUN);
  const counts = await runCleanup(openDb(), { dryRun, now: Date.now() });
  console.log(formatReport(counts, dryRun));
} catch (e) {
  console.error(`Cleanup failed: ${safeMessage(e)}`);
  process.exitCode = 1;
}
