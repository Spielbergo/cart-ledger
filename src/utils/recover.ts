const KEY = 'cartledger.lastRecovery';

/** The browser's local database failed, as opposed to a permissions or network problem. */
export const isStorageError = (message: string): boolean => /indexeddb/i.test(message);

/** True at most once a minute, so a lasting fault cannot cause a reload loop. */
export function claimAutoReload(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}
