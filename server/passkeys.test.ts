import { createHash, createSign, generateKeyPairSync, randomBytes, type KeyObject } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "../api/passkeys";
import { CHALLENGE_TTL_MS, allowedOrigin, deviceName, makeChallenge, readChallenge } from "./passkeys";

// In-memory passkeys collection and Auth users.
const fake = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  users: new Map<string, { disabled: boolean }>(),
  authAgeSec: 10,
  reads: 0,
}));

vi.mock("firebase-admin/app", () => ({ getApps: () => [{}], initializeApp: () => ({}), cert: () => ({}) }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => {
      if (!fake.users.has(token)) throw new Error("bad token");
      return { uid: token, email: `${token}@x.com`, auth_time: Date.now() / 1000 - fake.authAgeSec };
    },
    getUser: async (uid: string) => {
      const user = fake.users.get(uid);
      if (!user) throw Object.assign(new Error(), { code: "auth/user-not-found" });
      return user;
    },
    createCustomToken: async (uid: string) => `custom:${uid}`,
  }),
}));
vi.mock("firebase-admin/firestore", () => {
  const snap = (id: string) => {
    fake.reads++;
    const data = fake.docs.get(id);
    return { id, ref: ref(id), data: () => data, get: (k: string) => data?.[k] };
  };
  const ref = (id: string) => ({
    get: async () => snap(id),
    delete: async () => void fake.docs.delete(id),
    create: async (d: Record<string, unknown>) => {
      if (fake.docs.has(id)) throw new Error("ALREADY_EXISTS");
      fake.docs.set(id, d);
    },
    update: (d: Record<string, unknown>) => fake.docs.set(id, { ...fake.docs.get(id), ...d }),
  });
  type Ref = ReturnType<typeof ref>;
  return {
    getFirestore: () => ({
      collection: () => ({
        doc: ref,
        where: (field: string, _op: string, value: unknown) => ({
          get: async () => {
            const docs = [...fake.docs].filter(([, d]) => d[field] === value).map(([id]) => snap(id));
            return { docs, size: docs.length };
          },
        }),
      }),
      runTransaction: async (fn: (tx: unknown) => unknown) =>
        fn({ get: (r: Ref) => r.get(), update: (r: Ref, d: Record<string, unknown>) => r.update(d) }),
    }),
  };
});

const ORIGIN = "https://oplanner-one.vercel.app";
const HOST = "oplanner-one.vercel.app";
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest();
const b64 = (b: Uint8Array | string) => Buffer.from(b).toString("base64url");

// Just enough CBOR for an authenticator's answers.
const head = (major: number, n: number) =>
  n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
const int = (n: number) => (n >= 0 ? head(0, n) : head(1, -1 - n));
const bytes = (b: Buffer) => Buffer.concat([head(2, b.length), b]);
const text = (s: string) => Buffer.concat([head(3, s.length), Buffer.from(s)]);
const map = (...pairs: [Buffer, Buffer][]) => Buffer.concat([head(5, pairs.length), ...pairs.flat()]);

// A pretend phone: holds a real P-256 key and signs like one.
class Device {
  id = randomBytes(32);
  counter = 0;
  verified = true;
  private key: KeyObject;
  private cose: Buffer;
  constructor() {
    const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.key = pair.privateKey;
    const jwk = pair.publicKey.export({ format: "jwk" });
    this.cose = map(
      [int(1), int(2)],
      [int(3), int(-7)],
      [int(-1), int(1)],
      [int(-2), bytes(Buffer.from(jwk.x!, "base64url"))],
      [int(-3), bytes(Buffer.from(jwk.y!, "base64url"))]
    );
  }
  private authData(rpID: string, withKey: boolean) {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(this.counter);
    const flags = 0x01 | (this.verified ? 0x04 : 0) | (withKey ? 0x40 : 0);
    const key = withKey ? [Buffer.alloc(16), Buffer.from([0, this.id.length]), this.id, this.cose] : [];
    return Buffer.concat([sha(rpID), Buffer.from([flags]), count, ...key]);
  }
  private client(type: string, challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }
  private wrap(response: object) {
    return { id: b64(this.id), rawId: b64(this.id), type: "public-key", clientExtensionResults: {}, response };
  }
  register(challenge: string, origin = ORIGIN, rpID = HOST) {
    const authData = this.authData(rpID, true);
    return this.wrap({
      clientDataJSON: b64(this.client("webauthn.create", challenge, origin)),
      attestationObject: b64(map([text("fmt"), text("none")], [text("attStmt"), map()], [text("authData"), bytes(authData)])),
      transports: ["internal"],
    });
  }
  answer(challenge: string, origin = ORIGIN, rpID = HOST) {
    const authData = this.authData(rpID, false);
    const client = this.client("webauthn.get", challenge, origin);
    const signature = createSign("sha256").update(authData).update(sha(client)).sign(this.key);
    return this.wrap({ clientDataJSON: b64(client), authenticatorData: b64(authData), signature: b64(signature) });
  }
}

type Reply = { status: number; body: Record<string, unknown> };
const read = async (res: Response): Promise<Reply> => ({ status: res.status, body: await res.json() });
const post = async (body: object, user?: string, origin: string | null = ORIGIN) =>
  read(
    await POST(
      new Request("https://x/api/passkeys", {
        method: "POST",
        headers: {
          ...(origin ? { origin } : {}),
          ...(user ? { authorization: `Bearer ${user}` } : {}),
          "user-agent": "Mozilla/5.0 (Linux; Android 16)",
        },
        body: JSON.stringify(body),
      })
    )
  );
const challengeFor = async (action: string, user?: string) => (await post({ action }, user)).body.challenge as string;
const enrol = async (device: Device, user: string) =>
  post({ action: "add", response: device.register(await challengeFor("add-options", user)) }, user);
const signIn = async (device: Device) =>
  post({ action: "signin", response: device.answer(await challengeFor("signin-options")) });

beforeEach(() => {
  fake.docs.clear();
  fake.users.clear();
  fake.users.set("ann", { disabled: false });
  fake.users.set("bob", { disabled: false });
  fake.authAgeSec = 10;
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", JSON.stringify({ private_key: "k".repeat(200) }));
});

describe("passkey sign-in", () => {
  it("adds a passkey and signs in to the account that owns it", async () => {
    const phone = new Device();
    const added = await enrol(phone, "ann");
    expect(added.status).toBe(200);
    expect(added.body.passkey).toMatchObject({ name: "Android", lastUsedAt: null });
    expect(await signIn(phone)).toEqual({ status: 200, body: { token: "custom:ann" } });
  });

  it("refuses an answer that was already used", async () => {
    const phone = new Device();
    await enrol(phone, "ann");
    const response = phone.answer(await challengeFor("signin-options"));
    expect((await post({ action: "signin", response })).status).toBe(200);
    expect((await post({ action: "signin", response })).status).toBe(401);
  });

  it("refuses another device's signature, another site and a skipped fingerprint", async () => {
    const phone = new Device();
    await enrol(phone, "ann");
    const thief = new Device();
    thief.id = phone.id;
    expect((await signIn(thief)).status).toBe(401);

    const challenge = await challengeFor("signin-options");
    const phished = phone.answer(challenge, "https://evil.example", "evil.example");
    expect((await post({ action: "signin", response: phished })).status).toBe(401);

    phone.verified = false;
    expect((await signIn(phone)).status).toBe(401);
  });

  it("refuses made-up challenges without reading the database", async () => {
    const phone = new Device();
    await enrol(phone, "ann");
    fake.reads = 0;
    for (const challenge of [b64(randomBytes(56)), "", await challengeFor("add-options", "ann")]) {
      fake.reads = 0;
      expect((await post({ action: "signin", response: phone.answer(challenge) })).status).toBe(401);
      expect(fake.reads).toBe(0);
    }
    for (const junk of [undefined, {}, { id: 5 }, { id: "a", response: { clientDataJSON: "!!" } }]) {
      expect((await post({ action: "signin", response: junk })).status).toBe(401);
    }
  });

  it("doesn't bring a deleted account back, or let a disabled one in", async () => {
    const phone = new Device();
    await enrol(phone, "ann");
    fake.users.set("ann", { disabled: true });
    expect((await signIn(phone)).status).toBe(401);
    fake.users.delete("ann");
    expect((await signIn(phone)).status).toBe(401);
    expect(fake.docs.size).toBe(0);
  });
});

describe("adding and removing", () => {
  it("needs a recent sign-in, the right account and one of our addresses", async () => {
    expect((await post({ action: "add-options" })).status).toBe(401);
    expect((await post({ action: "add-options" }, "ann", "https://evil.example")).status).toBe(403);
    expect((await post({ action: "add-options" }, "ann", null)).status).toBe(403);
    const forAnn = await challengeFor("add-options", "ann");
    expect((await post({ action: "add", response: new Device().register(forAnn) }, "bob")).status).toBe(400);
    fake.authAgeSec = 3600;
    expect(await post({ action: "add-options" }, "ann")).toMatchObject({ status: 401, body: { reauth: true } });
  });

  it("never hands a taken passkey to another account", async () => {
    const phone = new Device();
    await enrol(phone, "ann");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await enrol(phone, "bob")).status).toBe(500);
    expect((await signIn(phone)).body.token).toBe("custom:ann");
  });

  it("lists and removes only your own", async () => {
    await enrol(new Device(), "ann");
    const id = [...fake.docs.keys()][0];
    const as = (user: string, query = "") =>
      new Request(`https://x/api/passkeys${query}`, { headers: { authorization: `Bearer ${user}` } });
    expect((await read(await GET(as("bob")))).body.passkeys).toEqual([]);
    const mine = (await read(await GET(as("ann")))).body.passkeys as object[];
    expect(Object.keys(mine[0]).sort()).toEqual(["createdAt", "id", "lastUsedAt", "name"]);
    expect((await DELETE(as("bob", `?id=${id}`))).status).toBe(404);
    expect((await DELETE(as("ann", "?id=../users"))).status).toBe(400);
    expect((await DELETE(as("ann", `?id=${id}`))).status).toBe(200);
    expect(fake.docs.size).toBe(0);
  });

  it("stops at ten", async () => {
    for (let i = 0; i < 10; i++) await enrol(new Device(), "ann");
    expect((await post({ action: "add-options" }, "ann")).status).toBe(409);
  });
});

describe("rules", () => {
  it("challenges expire and can't be edited", () => {
    const key = randomBytes(32);
    const challenge = makeChallenge(key, "signin", 1000);
    expect(readChallenge(key, "signin", b64(challenge), 1000)).toBe(1000 + CHALLENGE_TTL_MS);
    expect(readChallenge(key, "signin", b64(challenge), 1000 + CHALLENGE_TTL_MS)).toBeNull();
    expect(readChallenge(key, "register:ann", b64(challenge), 1000)).toBeNull();
    challenge[20] ^= 1;
    expect(readChallenge(key, "signin", b64(challenge), 1000)).toBeNull();
  });

  it("accepts this deployment's addresses, and localhost only in development", () => {
    const env = { VERCEL_ENV: "preview", VERCEL_URL: "oplanner-abc.vercel.app" };
    expect(allowedOrigin("https://oplanner-abc.vercel.app", env)?.rpID).toBe("oplanner-abc.vercel.app");
    expect(allowedOrigin("https://other.vercel.app", env)).toBeNull();
    expect(allowedOrigin("http://localhost:3000", env)).toBeNull();
    expect(allowedOrigin("http://localhost:3000", {})?.rpID).toBe("localhost");
    expect(allowedOrigin("http://localhost.evil.com", {})).toBeNull();
  });

  it("names the device", () => {
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)")).toBe("iPhone");
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0)")).toBe("Windows");
    expect(deviceName(null)).toBe("Passkey");
  });
});
