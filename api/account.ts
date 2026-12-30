// The whole account (Vercel function).
//   POST   /api/account  → { signedOut: true }   signs out every device and app
//   DELETE /api/account  → { deleted: true }
//
// DELETE deletes the caller's data, then their Firebase Auth user. Needs a sign-in
// from the last few minutes (the client re-authenticates first); an older
// token gets 401 { reauth: true }.
import { getAuth } from "firebase-admin/auth";
import { authenticate, db, json } from "../server/firebaseAdmin.js";
import { deleteUserData, signedInRecently } from "../server/userData.js";

// Ends every session. Other devices notice when their token next refreshes,
// within the hour; this app's own API refuses them at once.
export async function POST(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const uid = auth.user.uid;
  try {
    await getAuth().revokeRefreshTokens(uid);
    // An app connected from a stolen session has to go too.
    const apps = await db().collection("appGrants").where("uid", "==", uid).get();
    await Promise.all(apps.docs.map((d) => d.ref.delete()));
    // A lost phone shouldn't keep getting this account's reminders.
    await db().recursiveDelete(db().collection(`users/${uid}/pushSubs`));
  } catch (err) {
    console.error("Account: sign out everywhere failed", err instanceof Error ? err.name : "unknown");
    return json(500, { error: "Couldn't sign out your devices. Try again." });
  }
  return json(200, { signedOut: true });
}

export async function DELETE(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  if (!signedInRecently(auth.user.auth_time, Date.now())) {
    return json(401, { error: "Sign in again to delete your account.", reauth: true });
  }

  const uid = auth.user.uid;
  try {
    // Data first: if this fails the account still exists and can retry.
    await deleteUserData(db(), uid);
    await getAuth().deleteUser(uid);
  } catch (err) {
    console.error("Account: delete failed", err instanceof Error ? err.name : "unknown");
    return json(500, { error: "Couldn't delete your account. Try again." });
  }
  return json(200, { deleted: true });
}
