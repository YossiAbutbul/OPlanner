// Where a connected app trades its code, then its refresh tokens, for access
// to a planner (Vercel function). Rules in server/oauth.ts.
//   POST /api/oauth-token   application/x-www-form-urlencoded, OAuth 2.1
import { db, json } from "../server/firebaseAdmin.js";
import {
  ACCESS_TTL_SEC,
  firstRefresh,
  grantOf,
  makeAccess,
  tokenKey,
  spendCode,
  spendRefresh,
  type Grant,
} from "../server/oauth.js";
import { serviceAccount } from "../server/serviceAccount.js";

const MAX_BODY = 10_000;

const refused = (error: string) => json(400, { error });

export async function POST(request: Request): Promise<Response> {
  try {
    if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) return refused("invalid_request");
    const text = await request.text();
    const form = new URLSearchParams(text);
    if (text.length > MAX_BODY || new Set(form.keys()).size !== [...form.keys()].length) return refused("invalid_request");

    const type = form.get("grant_type");
    if (type !== "authorization_code" && type !== "refresh_token") return refused("unsupported_grant_type");
    const token = form.get(type === "refresh_token" ? "refresh_token" : "code") ?? "";
    const id = grantOf(type === "refresh_token" ? "opr" : "opc", token);
    if (!id) return refused("invalid_grant");

    const key = tokenKey(serviceAccount().private_key);
    const now = Date.now();
    const clientId = form.get("client_id");
    const resource = form.get("resource");
    const grants = db().collection("appGrants");
    const ref = grants.doc(id);

    const result = await db().runTransaction(async (tx) => {
      const grant = (await tx.get(ref)).data() as Grant | undefined;
      if (!grant) return null;
      const answer =
        type === "refresh_token"
          ? spendRefresh(key, id, grant, { token, clientId, resource }, now)
          : spendCode(
              grant,
              { code: token, clientId, redirectUri: form.get("redirect_uri"), verifier: form.get("code_verifier"), resource },
              firstRefresh(id),
              now
            );
      if (answer.ok === false) {
        if (answer.end) tx.delete(ref);
        return null;
      }
      // Connecting an app again replaces the connection it had.
      const before =
        type === "authorization_code"
          ? (await tx.get(grants.where("uid", "==", grant.uid))).docs.filter((d) => d.id !== id && d.get("app") === grant.app)
          : [];
      before.forEach((d) => tx.delete(d.ref));
      if (Object.keys(answer.update).length) tx.update(ref, answer.update);
      return { refresh: answer.refresh, scope: grant.scope };
    });
    if (!result) return refused("invalid_grant");

    return json(200, {
      access_token: makeAccess(key, id, now),
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SEC,
      refresh_token: result.refresh,
      scope: result.scope,
    });
  } catch (err) {
    console.error("OAuth: token failed", err instanceof Error ? err.name : "unknown");
    return json(500, { error: "server_error" });
  }
}
