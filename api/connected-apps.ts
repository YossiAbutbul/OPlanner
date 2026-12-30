// Apps that can read the caller's planner through api/mcp.ts (Vercel
// function). Rules in server/oauth.ts.
//   GET    /api/connected-apps          → { apps: [{ id, app, createdAt, lastUsedAt }] }
//   DELETE /api/connected-apps?id=...   → { removed: true }
//   POST   /api/connected-apps { query, decision, tz? }   the page an app sends people to
//     "ask"     → { name }          who is asking
//     "allow"   → { redirect }      back to the app, with a code
//     "deny"    → { redirect }
//
// A connection is one document, at appGrants/{random id}. No Firestore rule
// matches that collection, so clients can't read or write it.
import type { DocumentData } from "firebase-admin/firestore";
import { authenticate, db, json } from "../server/firebaseAdmin.js";
import { isTimeZone } from "../server/mcp.js";
import { appName, makeCode, newGrant, newGrantId, readAuthRequest, redirectWith } from "../server/oauth.js";

const MAX_APPS = 10;
const MAX_BODY = 10_000;

const grants = () => db().collection("appGrants");
const mine = (uid: string) => grants().where("uid", "==", uid).get();

const view = (id: string, d: DocumentData) => ({
  id,
  app: String(d.app),
  createdAt: Number(d.createdAt),
  lastUsedAt: typeof d.lastUsedAt === "number" ? d.lastUsedAt : null,
});

const failed = (err: unknown) => {
  console.error("Connected apps: failed", err instanceof Error ? err.name : "unknown");
  return json(500, { error: "Something went wrong. Try again." });
};

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  try {
    const { docs } = await mine(auth.user.uid);
    const apps = docs.filter((d) => d.get("active") === true).map((d) => view(d.id, d.data()));
    return json(200, { apps: apps.sort((a, b) => a.createdAt - b.createdAt) });
  } catch (err) {
    return failed(err);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f]{32}$/.test(id)) return json(400, { error: "Unknown app." });
  try {
    const ref = grants().doc(id);
    // Someone else's connection reads the same as one that isn't there.
    if ((await ref.get()).get("uid") !== auth.user.uid) return json(404, { error: "That app is already disconnected." });
    await ref.delete();
    return json(200, { removed: true });
  } catch (err) {
    return failed(err);
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const { uid } = auth.user;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json(400, { error: "Bad request." });
    const body = JSON.parse(text) as { query?: unknown; decision?: unknown; tz?: unknown } | null;
    if (typeof body?.query !== "string") return json(400, { error: "Bad request." });

    const asked = readAuthRequest(body.query);
    if (asked.ok === false) return json(400, { error: asked.error, ...(asked.redirect ? { redirect: asked.redirect } : {}) });
    const { request: r } = asked;

    if (body.decision === "ask") return json(200, { name: appName(r.app) });
    if (body.decision === "deny") return json(200, { redirect: redirectWith(r, { error: "access_denied" }) });
    if (body.decision !== "allow" || !isTimeZone(body.tz)) return json(400, { error: "Bad request." });

    const now = Date.now();
    const { docs } = await mine(uid);
    // Clear what was allowed but never picked up.
    const stale = docs.filter((d) => d.get("active") !== true && Number(d.get("codeExpiresAt")) < now);
    await Promise.all(stale.map((d) => d.ref.delete()));
    if (docs.length - stale.length >= MAX_APPS) {
      return json(409, { error: `You can connect up to ${MAX_APPS} apps. Remove one in Settings first.` });
    }
    const id = newGrantId();
    const code = makeCode(id);
    await grants().doc(id).create(newGrant(uid, r, body.tz, code, now));
    return json(200, { redirect: redirectWith(r, { code }) });
  } catch (err) {
    return err instanceof SyntaxError ? json(400, { error: "Bad request." }) : failed(err);
  }
}
