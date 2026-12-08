/** Opening a page with no connection: say so plainly instead of showing a blank editor. */

export const OFFLINE_MSG =
  "You're offline. This page needs an internet connection — it will open by itself when you're back online.";

export interface OfflineEnv {
  online: boolean;
  show: (msg: string) => void;
  onOnline: (fn: () => void) => void;
  reload: () => void;
}

/** Returns true when the page must wait for a connection (it reloads once one comes back). */
export function holdIfOffline(env: OfflineEnv): boolean {
  if (env.online) return false;
  env.show(OFFLINE_MSG);
  env.onOnline(() => env.reload());
  return true;
}
