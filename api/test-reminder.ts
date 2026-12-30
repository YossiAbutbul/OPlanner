// "Send a test" in Settings (Vercel function): one push to the caller's own
// device, the same way a reminder goes out.
//   POST /api/test-reminder { id }   id of the device's doc in users/{uid}/pushSubs
import { Timestamp } from "firebase-admin/firestore";
import { authenticate, db, json } from "../server/firebaseAdmin.js";
import { readDevice, sendPush, setupPush } from "../server/push.js";

const EVERY_MS = 10_000;

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticate(request);
  if (auth instanceof Response) return auth;
  const { uid } = auth.user;
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = body?.id;
  if (typeof id !== "string" || !/^[0-9a-f]{64}$/.test(id)) return json(400, { error: "Bad request." });

  try {
    const ref = db().doc(`users/${uid}/pushSubs/${id}`);
    const device = readDevice((await ref.get()).data());
    if (!device) return json(404, { error: "This device isn't registered. Turn reminders off and on." });

    // One at a time. The marker is pruned with the reminders' own.
    const now = Date.now();
    const claimed = await db()
      .doc(`pushSent/test-${uid}-${Math.floor(now / EVERY_MS)}`)
      .create({ expireAt: Timestamp.fromMillis(now + EVERY_MS) })
      .then(() => true)
      .catch((err: { code?: unknown }) => {
        // 6: already exists.
        if (err?.code === 6) return false;
        throw err;
      });
    if (!claimed) return json(429, { error: "Just sent one. Wait a few seconds." });

    setupPush();
    const result = await sendPush(
      ref,
      device,
      { title: "Reminders work", body: "This is how OPlanner will remind you.", tag: "test" },
      60
    );
    if (result === "sent") return json(200, { sent: true });
    return json(502, {
      error: result === "gone" ? "This device stopped receiving. Turn reminders off and on." : "Couldn't send it. Try again.",
    });
  } catch (err) {
    console.error("Test reminder failed", err instanceof Error ? err.name : "unknown");
    return json(500, { error: "Couldn't send it. Try again." });
  }
}
