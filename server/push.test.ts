import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, auth, send } = vi.hoisted(() => ({
  store: new Map<string, Record<string, unknown>>(),
  auth: { uid: "u1" as string | null },
  send: vi.fn(),
}));

vi.mock("web-push", () => ({ default: { setVapidDetails: () => {}, sendNotification: send } }));
vi.mock("firebase-admin/firestore", () => ({ Timestamp: { fromMillis: (n: number) => n } }));
vi.mock("./firebaseAdmin.js", () => {
  const json = (status: number, body: unknown) => Response.json(body, { status });
  return {
    json,
    authenticate: async () => (auth.uid ? { user: { uid: auth.uid } } : json(401, {})),
    db: () => ({
      doc: (path: string) => ({
        path,
        get: async () => ({ data: () => store.get(path) }),
        delete: async () => void store.delete(path),
        create: async (d: Record<string, unknown>) => {
          if (store.has(path)) throw Object.assign(new Error(), { code: 6 });
          store.set(path, d);
        },
      }),
    }),
  };
});

const { POST } = await import("../api/test-reminder");

const ID = "a".repeat(64);
const DEVICE = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p", auth: "a" } };
const ask = (body: unknown = { id: ID }) =>
  POST(new Request("https://x.test/api/test-reminder", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  store.clear();
  send.mockReset().mockResolvedValue(undefined);
  auth.uid = "u1";
  store.set(`users/u1/pushSubs/${ID}`, DEVICE);
});

describe("the test reminder", () => {
  it("goes to the caller's own device, one at a time", async () => {
    vi.setSystemTime(new Date("2026-12-30T10:00:01Z"));
    expect((await ask()).status).toBe(200);
    expect(send).toHaveBeenCalledWith(DEVICE, expect.stringContaining("Reminders work"), expect.anything());
    expect((await ask()).status).toBe(429);
    expect(send).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("never reaches someone else's device, or an unknown address", async () => {
    auth.uid = "u2";
    expect((await ask()).status).toBe(404);
    auth.uid = null;
    expect((await ask()).status).toBe(401);
    auth.uid = "u1";
    expect((await ask({ id: "../../u2/pushSubs/x" })).status).toBe(400);
    store.set(`users/u1/pushSubs/${ID}`, { ...DEVICE, endpoint: "https://evil.example/x" });
    expect((await ask()).status).toBe(404);
    expect(send).not.toHaveBeenCalled();
  });

  it("forgets a device that's gone", async () => {
    send.mockRejectedValue({ statusCode: 410 });
    expect((await ask()).status).toBe(502);
    expect(store.has(`users/u1/pushSubs/${ID}`)).toBe(false);
  });
});
