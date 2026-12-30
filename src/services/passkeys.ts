import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { signInWithCustomToken } from "firebase/auth";
import { auth } from "../firebase";

// Signing in with a fingerprint, face or device PIN. The device does the
// check; the server (api/passkeys.ts) only ever sees a public key.

export interface Passkey {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

type AddOptions = Parameters<typeof startRegistration>[0]["optionsJSON"];
type SignInOptions = Parameters<typeof startAuthentication>[0]["optionsJSON"];

export const passkeysSupported = (): boolean => browserSupportsWebAuthn();

const call = async <T>(method: string, body?: object, query = ""): Promise<T> => {
  const token = await auth.currentUser?.getIdToken();
  let res: Response;
  try {
    res = await fetch(`/api/passkeys${query}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("You're offline. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: unknown }) | null;
  if (!res.ok || !data) {
    throw new Error(typeof data?.error === "string" ? data.error : "Something went wrong. Try again.");
  }
  return data;
};

// The system's sheet was closed or timed out: nothing went wrong.
const dismissed = (e: unknown): boolean => {
  const name = (e as { name?: string })?.name;
  return name === "NotAllowedError" || name === "AbortError";
};

export const listPasskeys = async (): Promise<Passkey[]> =>
  (await call<{ passkeys: Passkey[] }>("GET")).passkeys;

export const removePasskey = async (id: string): Promise<void> => {
  await call("DELETE", undefined, `?id=${id}`);
};

// Null when the person backs out. Needs a recent sign-in (services/account).
export const addPasskey = async (): Promise<Passkey | null> => {
  const optionsJSON = await call<AddOptions>("POST", { action: "add-options" });
  let response;
  try {
    response = await startRegistration({ optionsJSON });
  } catch (e) {
    if (dismissed(e)) return null;
    if ((e as { name?: string })?.name === "InvalidStateError") {
      throw new Error("This device already has a passkey for your account.", { cause: e });
    }
    throw new Error("This device couldn't make a passkey.", { cause: e });
  }
  return (await call<{ passkey: Passkey }>("POST", { action: "add", response })).passkey;
};

// False when the person backs out.
export const signInWithPasskey = async (): Promise<boolean> => {
  const optionsJSON = await call<SignInOptions>("POST", { action: "signin-options" });
  let response;
  try {
    response = await startAuthentication({ optionsJSON });
  } catch (e) {
    if (dismissed(e)) return false;
    throw new Error("This device couldn't use a passkey. Try another way to sign in.", { cause: e });
  }
  const { token } = await call<{ token: string }>("POST", { action: "signin", response });
  await signInWithCustomToken(auth, token);
  return true;
};
