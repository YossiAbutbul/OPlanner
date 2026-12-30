// Pure rules for connecting an app such as Claude to a planner: a small
// OAuth 2.1 authorization server (api/connected-apps.ts, api/oauth-token.ts).
//
// Security model:
//   1. Only the apps listed here can ask, each identified by the address of
//      its own published metadata and sent back only to its own address. So
//      nobody can register a look-alike, and nothing is fetched.
//   2. The student allows it on our own page, signed in. The app never sees
//      a password, and no secret passes through the student's hands.
//   3. Codes last a minute, work once and are tied to the app by PKCE.
//   4. One document per connection holds only hashes. Deleting it ends the
//      access at once, even for tokens that haven't expired.
import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

export const ISSUER = "https://oplanner-one.vercel.app";
// What the tokens are for. public/oauth/*.json say the same to the apps.
export const RESOURCE = `${ISSUER}/api/mcp`;
export const RESOURCE_METADATA = `${ISSUER}/.well-known/oauth-protected-resource/api/mcp`;
export const SCOPE = "planner:read";
// Adding tasks and marking them done. Never given because an app asks: only
// the student turns it on, at /connect or in Settings.
export const WRITE_SCOPE = "planner:write";
// Asking for it is allowed; a refresh token comes either way.
const SCOPES = [SCOPE, "offline_access"];

// ------------------------------------------------------------------- apps

interface App {
  id: string;
  name: string;
  clientId: string;
  redirect: string;
}

// From each app's own metadata, at its clientId.
const APPS: App[] = [
  {
    id: "claude",
    name: "Claude",
    clientId: "https://claude.ai/oauth/mcp-oauth-client-metadata",
    redirect: "https://claude.ai/api/mcp/auth_callback",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    clientId: "https://chatgpt.com/oauth/client.json",
    redirect: "https://chatgpt.com/connector_platform_oauth_redirect",
  },
];

export const appName = (id: unknown): string => APPS.find((a) => a.id === id)?.name ?? "App";

// ---------------------------------------------------------------- request

export interface AuthRequest {
  app: string;
  clientId: string;
  redirectUri: string;
  challenge: string;
  scope: string;
  state: string | null;
}

const isResource = (r: string | null): boolean => r === null || r.replace(/\/$/, "") === RESOURCE;

const grantedScope = (asked: string | null): string => {
  const list = (asked ?? "").split(" ").filter((s) => SCOPES.includes(s));
  return [...new Set([SCOPE, ...list])].join(" ");
};

// What an app is asking for. `error` alone means it can't be trusted to go
// back to; with `redirect`, the app gets told.
export const readAuthRequest = (
  query: string
): { ok: true; request: AuthRequest } | { ok: false; error: string; redirect?: string } => {
  const q = new URLSearchParams(query);
  // A repeated parameter could mean one thing here and another elsewhere.
  if (new Set(q.keys()).size !== [...q.keys()].length) return { ok: false, error: "This link isn't valid." };
  const app = APPS.find((a) => a.clientId === q.get("client_id"));
  if (!app) return { ok: false, error: "OPlanner doesn't know the app that sent you here." };
  const redirectUri = q.get("redirect_uri") ?? "";
  if (redirectUri !== app.redirect) return { ok: false, error: `This link didn't come from ${app.name}.` };

  const state = q.get("state");
  const back = (error: string) => ({
    ok: false as const,
    error: `${app.name} asked in a way OPlanner doesn't support.`,
    redirect: redirectWith({ redirectUri, state }, { error }),
  });
  if (q.get("response_type") !== "code") return back("unsupported_response_type");
  const challenge = q.get("code_challenge") ?? "";
  if (q.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(challenge)) return back("invalid_request");
  if (!isResource(q.get("resource"))) return back("invalid_target");
  return {
    ok: true,
    request: { app: app.id, clientId: app.clientId, redirectUri, challenge, scope: grantedScope(q.get("scope")), state },
  };
};

export const canWrite = (scope: unknown): boolean =>
  typeof scope === "string" && scope.split(" ").includes(WRITE_SCOPE);
export const withWrite = (scope: string, on: boolean): string =>
  [...scope.split(" ").filter((s) => s !== WRITE_SCOPE), ...(on ? [WRITE_SCOPE] : [])].join(" ");

export const redirectWith = (
  to: { redirectUri: string; state: string | null },
  params: Record<string, string>
): string => {
  const url = new URL(to.redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (to.state !== null) url.searchParams.set("state", to.state);
  url.searchParams.set("iss", ISSUER);
  return url.href;
};

// ----------------------------------------------------------------- tokens

export const CODE_TTL_MS = 60_000;
export const ACCESS_TTL_SEC = 60 * 60;
// A connection nobody used for this long is over.
export const IDLE_MS = 90 * 86_400_000;
// An app that lost the answer to a refresh may send the old token again.
export const RETRY_MS = 60_000;

export const newGrantId = (): string => randomBytes(16).toString("hex");
export const hash = (secret: string): string => createHash("sha256").update(secret).digest("hex");
const same = (a: string, b: string): boolean => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

// Made from the service account's private key, like the passkey challenges'.
export const tokenKey = (privateKey: unknown): Buffer => {
  if (typeof privateKey !== "string" || privateKey.length < 100) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT has no private key");
  }
  return Buffer.from(hkdfSync("sha256", privateKey, "", "oplanner oauth tokens v1", 32));
};
const mac = (key: Buffer, what: string): string => createHmac("sha256", key).update(what).digest("base64url");

// Codes and refresh tokens name their connection, then carry a secret.
type Kind = "opc" | "opr";
export const makeCode = (grantId: string): string => `opc_${grantId}.${randomBytes(32).toString("base64url")}`;
export const grantOf = (kind: Kind, token: unknown): string | null =>
  (typeof token === "string" && new RegExp(`^${kind}_([0-9a-f]{32})\\.[\\w-]{43}$`).exec(token)?.[1]) || null;

export const firstRefresh = (grantId: string): string => `opr_${grantId}.${randomBytes(32).toString("base64url")}`;
// Always the same for the same token, so a retry gets the answer that was
// lost. Without the key, an old token says nothing about the next.
const nextRefresh = (key: Buffer, grantId: string, token: string): string =>
  `opr_${grantId}.${mac(key, `refresh:${token}`)}`;

// Signed rather than stored. The connection is still looked up on every use.
export const makeAccess = (key: Buffer, grantId: string, now: number): string => {
  const head = `${grantId}.${Math.floor(now / 1000) + ACCESS_TTL_SEC}`;
  return `opa_${head}.${mac(key, `access:${head}`)}`;
};
// The connection a request's `Authorization` belongs to.
export const readAccess = (key: Buffer, authorization: string | null, now: number): string | null => {
  const m = /^Bearer opa_(([0-9a-f]{32})\.(\d{10}))\.([\w-]{43})$/i.exec(authorization ?? "");
  if (!m || !same(m[4], mac(key, `access:${m[1]}`))) return null;
  return Number(m[3]) * 1000 > now ? m[2] : null;
};

// ------------------------------------------------------------ connections

export interface Grant {
  uid: string;
  app: string;
  clientId: string;
  scope: string;
  tz: string;
  createdAt: number;
  // Until the app has used its code, it isn't connected.
  active: boolean;
  codeHash: string;
  codeExpiresAt: number;
  redirectUri: string;
  challenge: string;
  refreshHash?: string;
  oldRefreshHash?: string;
  oldRefreshUntil?: number;
  refreshedAt?: number;
  lastUsedAt?: number;
}

export const newGrant = (uid: string, r: AuthRequest, tz: string, write: boolean, code: string, now: number): Grant => ({
  uid,
  app: r.app,
  clientId: r.clientId,
  scope: withWrite(r.scope, write),
  tz,
  createdAt: now,
  active: false,
  codeHash: hash(code),
  codeExpiresAt: now + CODE_TTL_MS,
  redirectUri: r.redirectUri,
  challenge: r.challenge,
});

// Refused. `end` when the token was used twice: someone else may have it,
// so the whole connection goes.
type Refusal = { ok: false; end: boolean };
type Exchange = { ok: true; refresh: string; update: Partial<Grant> } | Refusal;
const refuse = (end = false): Refusal => ({ ok: false, end });

export const spendCode = (
  g: Grant,
  p: { code: string; clientId: string | null; redirectUri: string | null; verifier: string | null; resource: string | null },
  refresh: string,
  now: number
): Exchange => {
  if (!same(g.codeHash, hash(p.code))) return refuse();
  if (g.active) return refuse(true);
  if (now >= g.codeExpiresAt || p.clientId !== g.clientId || p.redirectUri !== g.redirectUri) return refuse();
  if (!isResource(p.resource) || !/^[\w.~-]{43,128}$/.test(p.verifier ?? "")) return refuse();
  if (!same(createHash("sha256").update(p.verifier!).digest("base64url"), g.challenge)) return refuse();
  return { ok: true, refresh, update: { active: true, refreshHash: hash(refresh), refreshedAt: now } };
};

export const spendRefresh = (
  key: Buffer,
  grantId: string,
  g: Grant,
  p: { token: string; clientId: string | null; resource: string | null },
  now: number
): Exchange => {
  if (!g.active || (p.clientId !== null && p.clientId !== g.clientId) || !isResource(p.resource)) return refuse();
  const got = hash(p.token);
  const refresh = nextRefresh(key, grantId, p.token);
  if (same(g.refreshHash ?? "", got)) {
    if (now - Math.max(g.refreshedAt ?? 0, g.lastUsedAt ?? 0) > IDLE_MS) return refuse(true);
    return {
      ok: true,
      refresh,
      update: { refreshHash: hash(refresh), oldRefreshHash: got, oldRefreshUntil: now + RETRY_MS, refreshedAt: now },
    };
  }
  if (!same(g.oldRefreshHash ?? "", got)) return refuse();
  // A retry is answered again, as long as the new token is still the latest.
  return now < (g.oldRefreshUntil ?? 0) && g.refreshHash === hash(refresh) ? { ok: true, refresh, update: {} } : refuse(true);
};
