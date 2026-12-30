// Apps that can use the caller's planner through api/mcp.ts (Vercel
// function). Rules in server/oauth.ts.
//   GET    /api/connected-apps          → { apps: [{ id, app, createdAt, lastUsedAt, write }], changes: [{ id, app, at, kind, names, course }] }
//   PATCH  /api/connected-apps { id, write }   → { write }    may it change the planner
//   PATCH  /api/connected-apps { undo }        → { undone }   takes one change back
//   DELETE /api/connected-apps?id=...   → { removed: true }
//   POST   /api/connected-apps { query, decision, tz?, write? }   the page an app sends people to
//     "ask"     → { name }          who is asking
//     "allow"   → { redirect }      back to the app, with a code
//     "deny"    → { redirect }
//
// A connection is one document, at appGrants/{random id}. No Firestore rule
// matches that collection, so clients can't read or write it.
import type { DocumentData } from "firebase-admin/firestore";
import { authenticate, db, json } from "../server/firebaseAdmin.js";
import { isTimeZone } from "../server/mcp.js";
import { appName, canWrite, makeCode, newGrant, newGrantId, readAuthRequest, redirectWith, withWrite } from "../server/oauth.js";
import { REMINDERS } from "../server/planner.js";
import { recentChanges, undoChange, type Change } from "../server/writes.js";

const MAX_APPS = 10;
const MAX_BODY = 10_000;

const grants = () => db().collection("appGrants");
const mine = (uid: string) => grants().where("uid", "==", uid).get();

const view = (id: string, d: DocumentData) => ({
  id,
  app: String(d.app),
  createdAt: Number(d.createdAt),
  lastUsedAt: typeof d.lastUsedAt === "number" ? d.lastUsedAt : null,
  write: canWrite(d.scope),
});
const changeView = ({ id, app, at, kind, items }: Change) => {
  const courses = [...new Set(items.map((i) => i.ref.split("/")[2]))];
  return {
    id,
    app,
    at,
    kind,
    names: items.map((i) => i.name),
    course: courses.length === 1 && courses[0] !== REMINDERS ? courses[0] : null,
  };
};

const failed = (err: unknown) => {
  console.error("Connected apps: failed", err instanceof Error ? err.name : "unknown");
  return json(500, { error: "Something went wrong. Try again." });
};

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  try {
    const now = Date.now();
    const [{ docs }, log] = await Promise.all([mine(auth.user.uid), db().doc(`appChanges/${auth.user.uid}`).get()]);
    const apps = docs.filter((d) => d.get("active") === true).map((d) => view(d.id, d.data()));
    return json(200, {
      apps: apps.sort((a, b) => a.createdAt - b.createdAt),
      changes: recentChanges(log.data(), now).reverse().map(changeView),
    });
  } catch (err) {
    return failed(err);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const { uid } = auth.user;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json(400, { error: "Bad request." });
    const body = JSON.parse(text) as { id?: unknown; write?: unknown; undo?: unknown } | null;

    if (typeof body?.undo === "string") {
      const result = await undoChange(db(), uid, body.undo, Date.now());
      return "error" in result ? json(409, result) : json(200, result);
    }

    const { id, write } = body ?? {};
    if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id) || typeof write !== "boolean") return json(400, { error: "Bad request." });
    const ref = grants().doc(id);
    const found = await db().runTransaction(async (tx) => {
      const grant = (await tx.get(ref)).data();
      if (!grant || grant.uid !== uid || grant.active !== true) return false;
      tx.update(ref, { scope: withWrite(String(grant.scope), write) });
      return true;
    });
    return found ? json(200, { write }) : json(404, { error: "That app is already disconnected." });
  } catch (err) {
    return err instanceof SyntaxError ? json(400, { error: "Bad request." }) : failed(err);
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
    const body = JSON.parse(text) as { query?: unknown; decision?: unknown; tz?: unknown; write?: unknown } | null;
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
    await grants().doc(id).create(newGrant(uid, r, body.tz, body.write === true, code, now));
    return json(200, { redirect: redirectWith(r, { code }) });
  } catch (err) {
    return err instanceof SyntaxError ? json(400, { error: "Bad request." }) : failed(err);
  }
}
