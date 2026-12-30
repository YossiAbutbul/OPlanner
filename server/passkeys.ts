// Pure rules for passkeys (api/passkeys.ts): challenges, which site a request
// may come from, and what a passkey is called.
import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

export const MAX_PASSKEYS = 10;
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

const PRODUCTION_ORIGIN = "https://oplanner-one.vercel.app";

// "signin", or "register:<uid>" so a challenge made for one account can't
// add a passkey to another.
export type Purpose = "signin" | `register:${string}`;

// ------------------------------------------------------------- challenges
// Signed rather than stored, so asking to sign in writes nothing: anyone can
// ask, and every ask would otherwise cost a database write.
// Layout: 16 random bytes, the expiry (8 bytes, ms), then an HMAC of both
// plus the purpose.
const NONCE = 16;
const HEAD = NONCE + 8;
const LENGTH = HEAD + 32;

// The signing key comes from the service account's private key, so there's
// no extra secret to set up or rotate.
export const challengeKey = (privateKey: unknown): Buffer => {
  if (typeof privateKey !== "string" || privateKey.length < 100) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT has no private key");
  }
  return Buffer.from(hkdfSync("sha256", privateKey, "", "oplanner passkey challenge v1", 32));
};

const sign = (key: Buffer, head: Uint8Array, purpose: Purpose) =>
  createHmac("sha256", key).update(head).update(purpose).digest();

export const makeChallenge = (key: Buffer, purpose: Purpose, now: number): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(LENGTH);
  out.set(randomBytes(NONCE));
  new DataView(out.buffer).setBigUint64(NONCE, BigInt(now + CHALLENGE_TTL_MS));
  out.set(sign(key, out.subarray(0, HEAD), purpose), HEAD);
  return out;
};

// When the challenge runs out, or null if it isn't ours, was made for
// something else, or has already run out.
export const readChallenge = (key: Buffer, purpose: Purpose, challenge: string, now: number): number | null => {
  const bytes = Buffer.from(challenge, "base64url");
  if (bytes.length !== LENGTH) return null;
  if (!timingSafeEqual(bytes.subarray(HEAD), sign(key, bytes.subarray(0, HEAD), purpose))) return null;
  const expiresAt = Number(bytes.readBigUInt64BE(NONCE));
  return expiresAt > now ? expiresAt : null;
};

// ----------------------------------------------------------------- origin
// The site this request came from, if it's one of ours. A passkey belongs to
// one host, so the host is also its "relying party".
export const allowedOrigin = (
  origin: string | null,
  env: Record<string, string | undefined>
): { origin: string; rpID: string } | null => {
  if (!origin) return null;
  const hosts = [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_BRANCH_URL, env.VERCEL_URL];
  const known = new Set([PRODUCTION_ORIGIN, ...hosts.filter(Boolean).map((h) => `https://${h}`)]);
  const local = env.VERCEL_ENV !== "production" && env.VERCEL_ENV !== "preview" && /^http:\/\/localhost(:\d+)?$/.test(origin);
  if (!known.has(origin) && !local) return null;
  return { origin, rpID: new URL(origin).hostname };
};

// ---------------------------------------------------------------- records
// Ids can be long and are chosen by the device; hash them for the doc id.
export const passkeyDocId = (credentialId: string): string => createHash("sha256").update(credentialId).digest("hex");

// The account handle stored with the passkey. Hashed so it's always 32 bytes.
export const userHandle = (uid: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(createHash("sha256").update(uid).digest());

const DEVICES: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/CrOS/, "Chromebook"],
  [/Macintosh|Mac OS X/, "Mac"],
  [/Linux/, "Linux"],
];

// What the list calls it: the kind of device it was added from.
export const deviceName = (userAgent: string | null): string =>
  DEVICES.find(([re]) => re.test(userAgent ?? ""))?.[1] ?? "Passkey";
