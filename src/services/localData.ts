import { clearIndexedDbPersistence, terminate, waitForPendingWrites } from "firebase/firestore";
import { db } from "../firebase";
import { SELECTION_KEY_PREFIXES } from "../hooks/useSelection";

// What this browser keeps about the signed-in account: Firestore's offline
// copy (courses, tasks, notes) and the app's own localStorage keys.

// Per-account keys that survive sign-out: the onboarding flag, and the last
// opened year and semester, so the planner reopens where it was.
const KEEP_ON_SIGN_OUT = ["oplanner.bootstrapped.", ...SELECTION_KEY_PREFIXES];

export const clearLocalKeys = (everything = false): void => {
  Object.keys(localStorage)
    .filter((k) => k.startsWith("oplanner."))
    .filter((k) => everything || !KEEP_ON_SIGN_OUT.some((prefix) => k.startsWith(prefix)))
    .forEach((k) => localStorage.removeItem(k));
};

// True once every change made here has reached the server; false if that
// takes too long (offline). Clearing before that would lose them.
export const flushWrites = async (): Promise<boolean> => {
  try {
    return await Promise.race([
      waitForPendingWrites(db).then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5000)),
    ]);
  } catch {
    return false;
  }
};

// Deletes the offline copy. Firestore can't be used again until the page
// reloads. Fails quietly while another tab still has it open; clearUnused
// finishes the job the next time the app opens signed out.
export const clearOfflineCopy = async (): Promise<void> => {
  await terminate(db).catch(() => {});
  await clearIndexedDbPersistence(db).catch(() => {});
};

// Opened signed out: nothing here should remember an account. Safe before
// Firestore is first used, and it stays usable afterwards.
export const clearUnused = async (): Promise<void> => {
  await clearIndexedDbPersistence(db).catch(() => {});
};

// ------------------------------------------------------------ idle sign-out
// A device nobody has opened OPlanner on for this long signs itself out.
export const IDLE_LIMIT_MS = 90 * 86400000;
const LAST_ACTIVE_KEY = "oplanner.lastActive";

// Records that the app is in use, and says whether it had been left idle
// for too long before now.
export const touchActivity = (now = Date.now()): { idle: boolean } => {
  try {
    const last = Number(localStorage.getItem(LAST_ACTIVE_KEY));
    if (last > 0 && now - last > IDLE_LIMIT_MS) return { idle: true };
    localStorage.setItem(LAST_ACTIVE_KEY, String(now));
  } catch {
    /* storage blocked: never counts as idle */
  }
  return { idle: false };
};

// The mark is still there: a session ended while the app was closed, e.g.
// signed out from another device.
export const wasSignedIn = (): boolean => {
  try {
    return localStorage.getItem(LAST_ACTIVE_KEY) !== null;
  } catch {
    return false;
  }
};
