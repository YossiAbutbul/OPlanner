// MCP server: lets Claude and other apps read a planner (Vercel function).
//   POST /api/mcp   Streamable HTTP, one stateless exchange per request
//
// `Authorization: Bearer opa_...` comes from api/oauth-token.ts, after the
// student allowed the app. The rules are in server/mcp.ts, the tools in
// server/mcpServer.ts. Changes, for apps allowed to, are in server/writes.ts.
import { createMcpHandler } from "@modelcontextprotocol/server";
import { getAuth } from "firebase-admin/auth";
import { admin, db, json } from "../server/firebaseAdmin.js";
import { localNow, takeCall } from "../server/mcp.js";
import { makeServer } from "../server/mcpServer.js";
import { RESOURCE_METADATA, SCOPE, canWrite, readAccess, tokenKey } from "../server/oauth.js";
import { planner } from "../server/planner.js";
import { serviceAccount } from "../server/serviceAccount.js";
import { writer } from "../server/writes.js";

const MAX_BODY = 100_000;

type Caller = { uid: string; tz: string; grant: string; write: boolean };

// Whose planner this is, counting the call against the app's day.
const caller = async (request: Request): Promise<Caller | Response> => {
  const header = request.headers.get("authorization");
  // The metadata tells the app where to send the student to allow it.
  const unknown = () =>
    json(
      401,
      { error: "Connect this app to OPlanner first." },
      {
        "WWW-Authenticate": `Bearer resource_metadata="${RESOURCE_METADATA}", scope="${SCOPE}"${header ? ', error="invalid_token"' : ""}`,
      }
    );
  const now = Date.now();
  const id = readAccess(tokenKey(serviceAccount().private_key), header, now);
  if (!id) return unknown();

  const ref = db().collection("appGrants").doc(id);
  const found = await db().runTransaction(async (tx) => {
    const grant = (await tx.get(ref)).data();
    if (!grant) return null;
    const used = takeCall(grant, now);
    if (used) tx.update(ref, { ...used, lastUsedAt: now });
    return { uid: String(grant.uid), tz: String(grant.tz), grant: id, write: canWrite(grant.scope), allowed: !!used };
  });
  if (!found) return unknown();
  if (!found.allowed) return json(429, { error: "Too many requests today. Try again tomorrow." });

  // A connection outlives sessions, so check the account is still there.
  admin();
  const user = await getAuth()
    .getUser(found.uid)
    .catch((err: { code?: string }) => {
      if (err?.code === "auth/user-not-found") return null;
      throw err;
    });
  return !user || user.disabled ? unknown() : found;
};

export async function POST(request: Request): Promise<Response> {
  try {
    const who = await caller(request);
    if (who instanceof Response) return who;
    const at = Date.now();
    const now = localNow(new Date(at), who.tz);
    const data = planner(db(), who.uid, now.date);
    const changes = who.write ? writer(db(), who, data, now, at) : null;
    const handler = createMcpHandler(() => makeServer(data, now, who.tz, changes), {
      maxRequestBodySize: MAX_BODY,
      onerror: (err) => console.error("MCP: request failed", err.name),
    });
    const response = await handler.fetch(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (err) {
    console.error("MCP: failed", err instanceof Error ? err.name : "unknown");
    return json(500, { error: "Something went wrong. Try again." });
  }
}

// Stateless: there's no stream to open and no session to end.
const notAllowed = () => json(405, { error: "Use POST." }, { Allow: "POST" });
export const GET = notAllowed;
export const DELETE = notAllowed;
