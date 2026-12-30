// Passkeys: signing in with a fingerprint, face or device PIN (Vercel function).
//   GET    /api/passkeys                          → { passkeys: [...] }
//   DELETE /api/passkeys?id=...                   → { removed: true }
//   POST   /api/passkeys { action, response? }
//     "add-options"     signed in, recently       → WebAuthn options
//     "add"             signed in, recently       → { passkey }
//     "signin-options"  anyone                    → WebAuthn options
//     "signin"          anyone                    → { token } for signInWithCustomToken
//
// The fingerprint never leaves the device: it unlocks a private key there,
// and only the public key is kept, at passkeys/{sha256 of its id}. No
// Firestore rule matches that collection, so clients can't read or write it.
import { getAuth } from "firebase-admin/auth";
import type { DocumentData } from "firebase-admin/firestore";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { admin, authenticate, db, json } from "../server/firebaseAdmin.js";
import {
  MAX_PASSKEYS,
  CHALLENGE_TTL_MS,
  allowedOrigin,
  challengeKey,
  deviceName,
  makeChallenge,
  passkeyDocId,
  readChallenge,
  userHandle,
  type Purpose,
} from "../server/passkeys.js";
import { serviceAccount } from "../server/serviceAccount.js";
import { signedInRecently } from "../server/userData.js";

type Site = { origin: string; rpID: string };

const MAX_BODY = 20_000;
const SIGN_IN_FAILED = "Couldn't sign in with that passkey. Try again, or use another way to sign in.";

const passkeys = () => db().collection("passkeys");
const key = () => challengeKey(serviceAccount().private_key);

const listItem = (id: string, d: DocumentData) => ({
  id,
  name: String(d.name),
  createdAt: Number(d.createdAt),
  lastUsedAt: typeof d.lastUsedAt === "number" ? d.lastUsedAt : null,
});

const parseBody = async (request: Request): Promise<Record<string, unknown> | null> => {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const body: unknown = JSON.parse(text);
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

// Accepts only a challenge we made for this purpose, and keeps its expiry.
const challengeCheck = (purpose: Purpose) => {
  const seen = { expiresAt: 0 };
  return {
    seen,
    expectedChallenge: (challenge: string) => {
      const expiresAt = readChallenge(key(), purpose, challenge, Date.now());
      seen.expiresAt = expiresAt ?? 0;
      return expiresAt !== null;
    },
  };
};

const addOptions = async (uid: string, email: string | undefined, site: Site) => {
  const existing = await passkeys().where("uid", "==", uid).get();
  if (existing.size >= MAX_PASSKEYS) {
    return json(409, { error: `You can have up to ${MAX_PASSKEYS} passkeys. Remove one first.` });
  }
  return json(
    200,
    await generateRegistrationOptions({
      rpName: "OPlanner",
      rpID: site.rpID,
      userID: userHandle(uid),
      userName: email ?? "OPlanner account",
      challenge: makeChallenge(key(), `register:${uid}`, Date.now()),
      timeout: CHALLENGE_TTL_MS,
      excludeCredentials: existing.docs.map((d) => ({
        id: String(d.get("credentialId")),
        transports: d.get("transports") as string[],
      })),
      // Resident: the device can offer it without an email typed first.
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    })
  );
};

const add = async (uid: string, response: unknown, site: Site, userAgent: string | null) => {
  let info;
  try {
    const result = await verifyRegistrationResponse({
      response: response as Parameters<typeof verifyRegistrationResponse>[0]["response"],
      expectedChallenge: challengeCheck(`register:${uid}`).expectedChallenge,
      expectedOrigin: site.origin,
      expectedRPID: site.rpID,
      requireUserVerification: true,
    });
    info = result.registrationInfo;
  } catch {
    info = undefined;
  }
  if (!info) return json(400, { error: "Couldn't add that passkey. Try again." });

  const { credential } = info;
  const id = passkeyDocId(credential.id);
  const entry = {
    uid,
    credentialId: credential.id,
    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
    counter: credential.counter,
    transports: credential.transports ?? [],
    name: deviceName(userAgent),
    createdAt: Date.now(),
    lastUsedAt: null,
    lastChallenge: 0,
  };
  // create, not set: an id that's already taken is never handed over.
  await passkeys().doc(id).create(entry);
  return json(200, { passkey: listItem(id, entry) });
};

const signInOptions = async (site: Site) =>
  json(
    200,
    await generateAuthenticationOptions({
      rpID: site.rpID,
      challenge: makeChallenge(key(), "signin", Date.now()),
      timeout: CHALLENGE_TTL_MS,
      userVerification: "required",
    })
  );

const signIn = async (response: unknown, site: Site) => {
  const answer = response as Parameters<typeof verifyAuthenticationResponse>[0]["response"];
  const refused = json(401, { error: SIGN_IN_FAILED });
  if (typeof answer?.id !== "string" || typeof answer.response?.clientDataJSON !== "string") return refused;

  // Check the challenge before any database read, so junk costs nothing.
  const check = challengeCheck("signin");
  try {
    const client = JSON.parse(Buffer.from(answer.response.clientDataJSON, "base64url").toString("utf8")) as {
      challenge?: unknown;
    };
    if (typeof client.challenge !== "string" || !check.expectedChallenge(client.challenge)) return refused;
  } catch {
    return refused;
  }

  const ref = passkeys().doc(passkeyDocId(answer.id));
  const saved = (await ref.get()).data();
  if (!saved || saved.credentialId !== answer.id) return refused;

  let newCounter: number;
  try {
    const result = await verifyAuthenticationResponse({
      response: answer,
      expectedChallenge: check.expectedChallenge,
      expectedOrigin: site.origin,
      expectedRPID: site.rpID,
      requireUserVerification: true,
      credential: {
        id: String(saved.credentialId),
        publicKey: new Uint8Array(Buffer.from(String(saved.publicKey), "base64url")),
        counter: Number(saved.counter),
      },
    });
    if (!result.verified) return refused;
    newCounter = result.authenticationInfo.newCounter;
  } catch {
    return refused;
  }

  // Each answer works once: the next one must carry a newer challenge.
  const fresh = await db().runTransaction(async (tx) => {
    const now = (await tx.get(ref)).data();
    if (!now || check.seen.expiresAt <= Number(now.lastChallenge)) return false;
    tx.update(ref, { counter: newCounter, lastChallenge: check.seen.expiresAt, lastUsedAt: Date.now() });
    return true;
  });
  if (!fresh) return refused;

  // A custom token for a deleted account would create it again, empty.
  const uid = String(saved.uid);
  admin();
  const user = await getAuth()
    .getUser(uid)
    .catch((err: { code?: string }) => {
      if (err?.code === "auth/user-not-found") return null;
      throw err;
    });
  if (!user) await ref.delete();
  if (!user || user.disabled) return refused;
  return json(200, { token: await getAuth().createCustomToken(uid) });
};

const failed = (err: unknown) => {
  console.error("Passkeys: failed", err instanceof Error ? err.name : "unknown");
  return json(500, { error: "Something went wrong. Try again." });
};

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  try {
    const snap = await passkeys().where("uid", "==", auth.user.uid).get();
    const list = snap.docs.map((d) => listItem(d.id, d.data())).sort((a, b) => a.createdAt - b.createdAt);
    return json(200, { passkeys: list });
  } catch (err) {
    return failed(err);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f]{64}$/.test(id)) return json(400, { error: "Unknown passkey." });
  try {
    const ref = passkeys().doc(id);
    // Someone else's passkey reads the same as one that isn't there.
    if ((await ref.get()).get("uid") !== auth.user.uid) return json(404, { error: "That passkey is already gone." });
    await ref.delete();
    return json(200, { removed: true });
  } catch (err) {
    return failed(err);
  }
}

export async function POST(request: Request): Promise<Response> {
  const site = allowedOrigin(request.headers.get("origin"), process.env);
  if (!site) return json(403, { error: "Passkeys don't work on this address." });
  const body = await parseBody(request);
  if (!body) return json(400, { error: "Bad request." });

  try {
    if (body.action === "signin-options") return await signInOptions(site);
    if (body.action === "signin") return await signIn(body.response, site);
    if (body.action !== "add-options" && body.action !== "add") return json(400, { error: "Bad request." });

    const auth = await authenticate(request);
    if (auth instanceof Response) return auth;
    // A passkey is a lasting way in, so a leaked session alone can't add one.
    if (!signedInRecently(auth.user.auth_time, Date.now())) {
      return json(401, { error: "Confirm it's you first.", reauth: true });
    }
    return body.action === "add"
      ? await add(auth.user.uid, body.response, site, request.headers.get("user-agent"))
      : await addOptions(auth.user.uid, auth.user.email, site);
  } catch (err) {
    return failed(err);
  }
}
