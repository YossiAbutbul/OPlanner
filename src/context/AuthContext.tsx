import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  User,
} from "firebase/auth";
import { auth, googleProvider } from "../firebase";
import { clearLocalKeys, clearOfflineCopy, clearUnused, flushWrites, touchActivity, wasSignedIn } from "../services/localData";
import { signInWithPasskey } from "../services/passkeys";

// Firebase Auth SDK persists the session in IndexedDB (browserLocalPersistence)
// by default. Don't duplicate user PII into localStorage — it widens the XSS
// blast radius without adding capability.

interface AuthContextValue {
  user: User | null;
  // Kept beside the user, which stays the same object when it's renamed.
  name: string | null;
  rename: (name: string) => Promise<void>;
  loading: boolean;
  signIn: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string, displayName?: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signInPasskey: () => Promise<void>;
  // Throws UnsyncedChangesError instead of losing changes made offline,
  // unless told to discard them.
  logout: (discardUnsynced?: boolean) => Promise<void>;
}

export class UnsyncedChangesError extends Error {
  constructor() {
    super("Some changes haven't been saved to your account yet.");
  }
}

const mapAuthError = (e: unknown): string => {
  const code = (e as { code?: string })?.code ?? "";
  switch (code) {
    case "auth/invalid-email":
      return "That email address looks invalid.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/user-not-found":
    case "auth/invalid-credential":
    case "auth/wrong-password":
      return "Email or password is incorrect.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in.";
    case "auth/weak-password":
      return "Password is too weak. Use at least 6 characters.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error. Check your connection and retry.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
    case "auth/user-cancelled":
      return "Sign-in was cancelled.";
    case "auth/popup-blocked":
      return "Popup was blocked by the browser.";
    default:
      return e instanceof Error && e.message ? e.message : "Something went wrong.";
  }
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [loading, setLoading] = useState(auth.currentUser === null);

  const [name, setName] = useState<string | null>(auth.currentUser?.displayName ?? null);

  const hadUser = useRef(false);

  // Offline with unsaved changes, stay signed in rather than lose them; the
  // next opening tries again.
  const signOutIdle = useCallback(async () => {
    if (await flushWrites()) {
      await signOut(auth);
      return;
    }
    setUser(auth.currentUser);
    setLoading(false);
  }, []);

  // Clear any user PII left in localStorage by older builds.
  useEffect(() => {
    try { localStorage.removeItem("oplanner.user"); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    getRedirectResult(auth).catch((e) => console.error("Redirect sign-in error:", e));
    const unsub = onAuthStateChanged(auth, (u) => {
      if (u) {
        hadUser.current = true;
        if (touchActivity().idle) {
          void signOutIdle();
          return;
        }
        setUser(u);
        setName(u.displayName);
        setLoading(false);
        return;
      }
      // Signed out here, in another tab, or from another device: take this
      // account's data off the device and start from a clean page.
      if (hadUser.current || wasSignedIn()) clearLocalKeys();
      if (hadUser.current) {
        setLoading(true);
        void clearOfflineCopy().finally(() => window.location.replace(import.meta.env.BASE_URL));
        return;
      }
      void clearUnused();
      setUser(null);
      setLoading(false);
    });
    return unsub;
  }, [signOutIdle]);

  // A tab or installed app left open in the background doesn't reload, so
  // check again when someone comes back to it.
  useEffect(() => {
    if (!user) return;
    const onVisible = () => {
      if (document.visibilityState === "visible" && touchActivity().idle) void signOutIdle();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [user, signOutIdle]);

  const signIn = useCallback(async () => {
    // Localhost can't use redirect (the auth session would land on
    // firebaseapp.com origin which our local dev page can't read), so
    // fall back to popup. Deployed hosts use redirect via the vercel
    // rewrite that proxies /__/auth/* to firebase.
    const isLocalhost =
      typeof window !== "undefined" &&
      (window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1");
    try {
      if (isLocalhost) {
        await signInWithPopup(auth, googleProvider);
      } else {
        await signInWithRedirect(auth, googleProvider);
      }
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code;
      if (
        code === "auth/popup-closed-by-user" ||
        code === "auth/cancelled-popup-request" ||
        code === "auth/user-cancelled"
      ) {
        return;
      }
      throw new Error(mapAuthError(e), { cause: e });
    }
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) {
      throw new Error(mapAuthError(e), { cause: e });
    }
  }, []);

  const signUpEmail = useCallback(async (email: string, password: string, displayName?: string) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName && displayName.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
        setName(displayName.trim());
      }
    } catch (e) {
      throw new Error(mapAuthError(e), { cause: e });
    }
  }, []);

  const rename = useCallback(async (next: string) => {
    if (!auth.currentUser) return;
    try {
      await updateProfile(auth.currentUser, { displayName: next });
    } catch (e) {
      throw new Error(mapAuthError(e), { cause: e });
    }
    setName(next);
  }, []);

  const signInPasskey = useCallback(async () => {
    try {
      await signInWithPasskey();
    } catch (e) {
      throw new Error(mapAuthError(e), { cause: e });
    }
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (e) {
      throw new Error(mapAuthError(e), { cause: e });
    }
  }, []);

  const logout = useCallback(async (discardUnsynced = false) => {
    // Signing out deletes this device's copy, so changes that haven't
    // reached the server would be lost: stop and let the person decide.
    if (!(await flushWrites()) && !discardUnsynced) throw new UnsyncedChangesError();
    await signOut(auth);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, name, rename, loading, signIn, signInEmail, signUpEmail, resetPassword, signInPasskey, logout }),
    [user, name, rename, loading, signIn, signInEmail, signUpEmail, resetPassword, signInPasskey, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};
