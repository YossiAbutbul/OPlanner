import {
  EmailAuthProvider,
  getRedirectResult,
  reauthenticateWithCredential,
  reauthenticateWithRedirect,
  signOut,
  updatePassword,
} from "firebase/auth";
import { auth, googleProvider } from "../firebase";
import { clearLocalKeys, clearOfflineCopy, flushWrites } from "./localData";

// Password accounts confirm with their password; others (Google) sign in
// again.
export const usesPassword = (): boolean =>
  !!auth.currentUser?.providerData.some((p) => p.providerId === "password");

// The server accepts a deletion only within 5 minutes of signing in; ask
// for a fresh sign-in a little before that so it can't lapse mid-request.
const FRESH_SIGN_IN_SEC = 4 * 60;

// Set before the Google sign-in redirect so the deletion the user already
// confirmed carries on when they come back. sessionStorage: this tab only.
const PENDING_KEY = "oplanner.pendingDelete";
// Same, for adding a passkey: settings reopen on Security.
const PENDING_PASSKEY_KEY = "oplanner.pendingPasskey";

const reauthError = (e: unknown): Error => {
  const code = (e as { code?: string })?.code ?? "";
  if (code === "auth/wrong-password" || code === "auth/invalid-credential") return new Error("That password is incorrect.");
  if (code === "auth/user-mismatch") return new Error("Sign in with the account you're deleting.");
  if (code === "auth/too-many-requests") return new Error("Too many attempts. Wait a moment and try again.");
  if (code === "auth/network-request-failed") return new Error("You're offline. Check your connection and try again.");
  return new Error("Couldn't confirm it's you. Try again.");
};

// Password accounts confirm it's them on the spot.
const confirmPassword = async (password: string | undefined): Promise<void> => {
  const user = auth.currentUser;
  try {
    if (!password || !user?.email) throw Object.assign(new Error(), { code: "auth/wrong-password" });
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  } catch (e) {
    throw reauthError(e);
  }
};

// Signs every other device out, too: Firebase ends their sessions.
export const changePassword = async (now: string, next: string): Promise<void> => {
  await confirmPassword(now);
  try {
    await updatePassword(auth.currentUser!, next);
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "auth/weak-password" || code === "auth/password-does-not-meet-requirements") {
      throw new Error("The new one is too easy to guess.", { cause: e });
    }
    throw new Error("Couldn't change it. Try again.", { cause: e });
  }
};

export const signedInRecently = async (): Promise<boolean> => {
  const user = auth.currentUser;
  if (!user) return false;
  const { authTime } = await user.getIdTokenResult(true);
  return Date.now() - Date.parse(authTime) < FRESH_SIGN_IN_SEC * 1000;
};

const callAccount = async (method: "POST" | "DELETE", failure: string): Promise<void> => {
  const token = await auth.currentUser?.getIdToken(true);
  let res: Response;
  try {
    res = await fetch("/api/account", { method, headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new Error("You're offline. Check your connection and try again.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    throw new Error(typeof body?.error === "string" ? body.error : failure);
  }
};

// Ends the session on every device, this one included. Changes still on
// their way to the server have to land first, or signing out loses them.
export const signOutEverywhere = async (): Promise<void> => {
  if (!(await flushWrites())) throw new Error("You're offline. Check your connection and try again.");
  await callAccount("POST", "Couldn't sign out your devices. Try again.");
  await signOut(auth);
};

// Server-side delete, then leave this browser clean.
const finishDeletion = async (): Promise<void> => {
  const user = auth.currentUser;
  if (!user) throw new Error("You're not signed in.");

  // Let queued offline writes land first, so none re-create data after the
  // server deletes it.
  await flushWrites();
  await callAccount("DELETE", "Couldn't delete your account. Try again.");

  // The account is gone; clear what this browser kept about it.
  clearLocalKeys(true);
  await signOut(auth).catch(() => {});
  await clearOfflineCopy();
};

// Deletes the account after a fresh sign-in. Resolves "deleted" when done,
// or "redirecting" when a Google account is sent to sign in again; the
// deletion then finishes in resumePendingDeletion when the page comes back.
// A redirect, not a popup: the sign-in popup can't be closed across the
// site's Cross-Origin-Opener-Policy and was left behind blank.
export const deleteAccount = async (password?: string): Promise<"deleted" | "redirecting"> => {
  const user = auth.currentUser;
  if (!user) throw new Error("You're not signed in.");

  if (usesPassword()) {
    await confirmPassword(password);
  } else if (!(await signedInRecently())) {
    sessionStorage.setItem(PENDING_KEY, user.uid);
    await reauthenticateWithRedirect(user, googleProvider);
    return "redirecting";
  }

  await finishDeletion();
  return "deleted";
};

const isPending = (key: string, uid: string): boolean => {
  try {
    return sessionStorage.getItem(key) === uid;
  } catch {
    return false;
  }
};

// True when this tab came back from the sign-in that a deletion asked for.
export const hasPendingDeletion = (uid: string): boolean => isPending(PENDING_KEY, uid);

// The server adds a passkey only just after a sign-in. Resolves "confirmed",
// or "redirecting" when a Google account is sent to sign in again.
export const confirmForPasskey = async (password?: string): Promise<"confirmed" | "redirecting"> => {
  const user = auth.currentUser;
  if (!user) throw new Error("You're not signed in.");
  if (await signedInRecently()) return "confirmed";
  if (usesPassword()) {
    await confirmPassword(password);
    // The new sign-in time is in the next token, not the one in hand.
    await user.getIdToken(true);
    return "confirmed";
  }
  sessionStorage.setItem(PENDING_PASSKEY_KEY, user.uid);
  await reauthenticateWithRedirect(user, googleProvider);
  return "redirecting";
};

// True once, when this tab came back from that sign-in.
export const takePendingPasskey = (uid: string): boolean => {
  if (!isPending(PENDING_PASSKEY_KEY, uid)) return false;
  sessionStorage.removeItem(PENDING_PASSKEY_KEY);
  return true;
};

// Finishes a deletion started before the Google sign-in redirect.
export const resumePendingDeletion = async (): Promise<void> => {
  sessionStorage.removeItem(PENDING_KEY);
  try {
    // Surfaces a failed or mismatched sign-in from the redirect.
    await getRedirectResult(auth);
  } catch (e) {
    throw reauthError(e);
  }
  if (!(await signedInRecently())) throw new Error("Couldn't confirm it's you. Try again.");
  await finishDeletion();
};
