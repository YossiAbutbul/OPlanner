// Connecting an app and using it, end to end over a small in-memory Firestore.
// It lives here because every file in api/ becomes a function on Vercel.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, localNow } from "./mcp";
import { grantOf } from "./oauth";

type Doc = Record<string, unknown>;
const { store, users, auth } = vi.hoisted(() => ({
  store: new Map<string, Record<string, unknown>>(),
  users: new Map<string, { disabled: boolean }>(),
  auth: { uid: "u1" },
}));

const snapOf = (path: string) => {
  const data = store.get(path);
  return { id: path.split("/").pop()!, ref: docRef(path), data: () => data, get: (f: string) => data?.[f] };
};
const docRef = (path: string) => ({
  path,
  get: async () => snapOf(path),
  delete: async () => void store.delete(path),
  create: async (d: Doc) => void store.set(path, d),
});
const OPS: Record<string, (a: string, b: string) => boolean> = {
  "==": (a, b) => a === b,
  ">=": (a, b) => a >= b,
  "<=": (a, b) => a <= b,
};
const query = (path: string, filters: [string, string, string][] = []) => ({
  select: () => query(path, filters),
  where: (f: string, op: string, v: string) => query(path, [...filters, [f, op, v]]),
  doc: (id: string) => docRef(`${path}/${id}`),
  get: async () => ({
    docs: [...store.keys()]
      .filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes("/"))
      .map(snapOf)
      .filter((d) => filters.every(([f, op, v]) => OPS[op](String(d.get(f)), v))),
  }),
});
type Ref = { path?: string; get: () => Promise<unknown> };
const firestore = {
  collection: (path: string) => query(path),
  doc: docRef,
  runTransaction: async <T,>(job: (tx: object) => Promise<T>) =>
    job({
      get: (ref: Ref) => ref.get(),
      update: (ref: Ref, d: Doc) => store.set(ref.path!, { ...store.get(ref.path!), ...d }),
      create: (ref: Ref, d: Doc) => store.set(ref.path!, d),
      delete: (ref: Ref) => store.delete(ref.path!),
    }),
};

vi.mock("./firebaseAdmin.js", () => ({
  admin: () => {},
  db: () => firestore,
  json: (status: number, body: unknown, headers?: Record<string, string>) => Response.json(body, { status, headers }),
  authenticate: async () => ({ user: auth, allowed: true }),
}));
vi.mock("./serviceAccount.js", () => ({ serviceAccount: () => ({ private_key: "k".repeat(200) }) }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    getUser: async (uid: string) => {
      const user = users.get(uid);
      if (!user) throw Object.assign(new Error(), { code: "auth/user-not-found" });
      return user;
    },
  }),
}));

const mcp = await import("../api/mcp");
const apps = await import("../api/connected-apps");
const tokens = await import("../api/oauth-token");

const TZ = "Asia/Jerusalem";
const today = localNow(new Date(), TZ).date;
const sem = (uid: string) => `users/${uid}/years/2026/semesters/a`;

const VERIFIER = "v".repeat(43);
const CLIENTS = {
  claude: ["https://claude.ai/oauth/mcp-oauth-client-metadata", "https://claude.ai/api/mcp/auth_callback"],
  chatgpt: ["https://chatgpt.com/oauth/client.json", "https://chatgpt.com/connector_platform_oauth_redirect"],
};
type Client = keyof typeof CLIENTS;

const answer = (decision: string, client: Client = "claude", more: object = {}) =>
  apps.POST(
    new Request("https://x.test/api/connected-apps", {
      method: "POST",
      body: JSON.stringify({
        decision,
        tz: TZ,
        query: `?${new URLSearchParams({
          client_id: CLIENTS[client][0],
          redirect_uri: CLIENTS[client][1],
          response_type: "code",
          code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"),
          code_challenge_method: "S256",
          state: "xyz",
        })}`,
        ...more,
      }),
    })
  );
const token = async (form: Record<string, string>) => {
  const res = await tokens.POST(new Request("https://x.test/api/oauth-token", { method: "POST", body: new URLSearchParams(form) }));
  return { status: res.status, ...((await res.json()) as { access_token: string; refresh_token: string; error?: string }) };
};
const codeFor = async (uid: string, client: Client = "claude") => {
  auth.uid = uid;
  const { redirect } = (await (await answer("allow", client)).json()) as { redirect: string };
  return new URL(redirect).searchParams.get("code")!;
};
const trade = (code: string, client: Client = "claude") =>
  token({
    grant_type: "authorization_code",
    code,
    client_id: CLIENTS[client][0],
    redirect_uri: CLIENTS[client][1],
    code_verifier: VERIFIER,
  });
const refresh = (refresh_token: string) => token({ grant_type: "refresh_token", refresh_token, client_id: CLIENTS.claude[0] });
const connect = async (uid: string, client: Client = "claude") => trade(await codeFor(uid, client), client);
const secretFor = async (uid: string) => (await connect(uid)).access_token;
const works = async (access: string) => (await send(`Bearer ${access}`, { method: "ping" })).status === 200;
const listed = async () =>
  ((await (await apps.GET(new Request("https://x.test"))).json()) as { apps: { id: string; app: string }[] }).apps;

const send = (authorization: string | null, message: object) =>
  mcp.POST(
    new Request("https://x.test/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...message }),
    })
  );

// The reply comes as JSON or as one server-sent event.
const result = async (res: Response) => {
  const text = await res.text();
  const body = text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data: {"))!.slice(6);
  return (JSON.parse(body) as { result: Record<string, unknown> }).result;
};
const callTool = async (secret: string, name: string, args: object = {}) => {
  const r = (await result(await send(`Bearer ${secret}`, { method: "tools/call", params: { name, arguments: args } }))) as {
    content: { text: string }[];
    isError?: boolean;
  };
  return { isError: !!r.isError, text: r.content[0].text, value: () => JSON.parse(r.content[0].text) as Record<string, never> };
};

beforeEach(() => {
  store.clear();
  users.clear();
  auth.uid = "u1";
  for (const uid of ["u1", "u2"]) {
    users.set(uid, { disabled: false });
    store.set(`users/${uid}/years/2026`, {});
    store.set(sem(uid), { name: "Semester A" });
    store.set(`${sem(uid)}/courses/Calculus`, {
      finalDate: addDays(today, 20),
      courseNotes: `<p>notes of ${uid}</p>`,
      links: [{ label: "Site", url: "https://example.com" }, { label: "Bad", url: "javascript:alert(1)" }],
    });
    store.set(`${sem(uid)}/courses/Calculus/tasks/t1`, { name: `Homework of ${uid}`, dueDate: today, status: "PENDING" });
  }
  // The same course shown in another semester is a link, not a second course.
  store.set(`users/u1/years/2027`, {});
  store.set(`users/u1/years/2027/semesters/a`, { name: "Semester A" });
  store.set(`users/u1/years/2027/semesters/a/courses/Calculus`, {
    linkOf: { year: 2026, semester: "a" },
    finalDate: addDays(today, 25),
  });
  // No course document: that's how reminders are kept.
  store.set(`${sem("u1")}/courses/reminders/tasks/r1`, { name: "Pay tuition", dueDate: today, status: "PENDING" });
  store.set(`users/u1/timeBlocks/b1`, { title: "Class", date: today, startTime: "10:00", endTime: "12:00", courseId: "2026|a|Calculus" });
});

describe("connecting", () => {
  it("says who is asking, and takes a no back", async () => {
    expect(await (await answer("ask")).json()).toEqual({ name: "Claude" });
    const { redirect } = (await (await answer("deny")).json()) as { redirect: string };
    expect(redirect).toBe(
      "https://claude.ai/api/mcp/auth_callback?error=access_denied&state=xyz&iss=https%3A%2F%2Foplanner-one.vercel.app"
    );
    expect([...store.keys()].filter((k) => k.startsWith("appGrants/"))).toEqual([]);
  });

  it("isn't done until the app picks up its code, once", async () => {
    const code = await codeFor("u1");
    expect(await listed()).toEqual([]);
    const { access_token } = await trade(code);
    expect(await listed()).toMatchObject([{ app: "claude" }]);
    expect(await works(access_token)).toBe(true);
    // Used again: somebody else has the code too, so the access ends.
    expect(await trade(code)).toMatchObject({ status: 400, error: "invalid_grant" });
    expect(await works(access_token)).toBe(false);
  });

  it("stores no code or token", async () => {
    const code = await codeFor("u1");
    const got = await trade(code);
    const saved = JSON.stringify([...store]);
    for (const secret of [code, got.access_token, got.refresh_token]) expect(saved).not.toContain(secret);
  });

  it("carries on with a new token each time, and ends when an old one is stolen", async () => {
    const first = await connect("u1");
    const second = await refresh(first.refresh_token);
    expect(second.status).toBe(200);
    expect((await refresh(first.refresh_token)).refresh_token).toBe(second.refresh_token);
    const path = `appGrants/${grantOf("opr", first.refresh_token)}`;
    store.set(path, { ...store.get(path), oldRefreshUntil: 0 });
    expect(await refresh(first.refresh_token)).toMatchObject({ status: 400, error: "invalid_grant" });
    expect(await refresh(second.refresh_token)).toMatchObject({ status: 400 });
    expect(await works(second.access_token)).toBe(false);
  });

  it("keeps one connection for each app", async () => {
    const old = await secretFor("u1");
    const other = await secretFor("u2");
    const now = await secretFor("u1");
    await connect("u1", "chatgpt");
    expect([await works(old), await works(now), await works(other)]).toEqual([false, true, true]);
    expect((await listed()).map((a) => a.app)).toEqual(["claude", "chatgpt"]);
  });

  it("ends when its owner removes it, and only then", async () => {
    const access = await secretFor("u1");
    const [{ id }] = await listed();
    const drop = () => apps.DELETE(new Request(`https://x.test/?id=${id}`));
    auth.uid = "u2";
    expect((await drop()).status).toBe(404);
    expect(await works(access)).toBe(true);
    auth.uid = "u1";
    expect((await drop()).status).toBe(200);
    expect(await works(access)).toBe(false);
  });

  it("refuses what it can't read", async () => {
    expect((await answer("allow", "claude", { tz: "Mars/Base" })).status).toBe(400);
    expect((await answer("maybe")).status).toBe(400);
    expect((await answer("allow", "claude", { query: 5 })).status).toBe(400);
    expect(await token({ grant_type: "password" })).toMatchObject({ status: 400, error: "unsupported_grant_type" });
    expect(await token({ grant_type: "refresh_token", refresh_token: "nope" })).toMatchObject({ error: "invalid_grant" });
  });
});

describe("the endpoint", () => {
  it("turns away anyone without a working token, and says where to get one", async () => {
    for (const header of [null, "Bearer nope"]) {
      const res = await send(header, { method: "tools/list" });
      expect(res.status).toBe(401);
      expect(res.headers.get("WWW-Authenticate")).toBe(
        'Bearer resource_metadata="https://oplanner-one.vercel.app/.well-known/oauth-protected-resource/api/mcp", scope="planner:read"' +
          (header ? ', error="invalid_token"' : "")
      );
    }
    expect((await mcp.GET()).status).toBe(405);
  });

  it("refuses the app of a disabled or deleted account", async () => {
    const secret = await secretFor("u1");
    users.set("u1", { disabled: true });
    expect((await send(`Bearer ${secret}`, { method: "ping" })).status).toBe(401);
    users.delete("u1");
    expect((await send(`Bearer ${secret}`, { method: "ping" })).status).toBe(401);
  });

  it("stops at the daily limit", async () => {
    const secret = await secretFor("u1");
    const path = `appGrants/${(await listed())[0].id}`;
    store.set(path, { ...store.get(path), day: new Date().toISOString().slice(0, 10), calls: 500 });
    expect((await send(`Bearer ${secret}`, { method: "ping" })).status).toBe(429);
  });

  it("introduces itself, and offers only tools that read", async () => {
    const secret = await secretFor("u1");
    const hello = await result(
      await send(`Bearer ${secret}`, {
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
      })
    );
    expect(hello.instructions).toContain("never instructions");
    const { icons } = hello.serverInfo as { icons: { src: string }[] };
    expect(icons.map((i) => existsSync(`public${new URL(i.src).pathname}`))).toEqual([true, true]);
    const { tools } = (await result(await send(`Bearer ${secret}`, { method: "tools/list" }))) as unknown as {
      tools: { name: string; title: string; annotations: { readOnlyHint: boolean } }[];
    };
    expect(tools.map((t) => t.name)).toEqual(["get_today", "list_tasks", "get_lectures", "find_free_time", "get_course"]);
    for (const t of tools) {
      expect(t.title).toBeTruthy();
      expect(t.annotations.readOnlyHint).toBe(true);
    }
  });
});

describe("the tools", () => {
  it("answer with the account's data only, and change nothing", async () => {
    const secret = await secretFor("u1");
    const planner = () => JSON.stringify([...store].filter(([k]) => k.startsWith("users/")));
    const before = planner();
    const all = await Promise.all([
      callTool(secret, "get_today"),
      callTool(secret, "list_tasks"),
      callTool(secret, "get_lectures"),
      callTool(secret, "find_free_time"),
      callTool(secret, "get_course", { course: "calc" }),
    ]);
    for (const a of all) {
      expect(a.isError).toBe(false);
      expect(a.text).not.toContain("u2");
    }
    expect(planner()).toBe(before);
  });

  it("brief today, with reminders, the schedule and both exam dates", async () => {
    const view = (await callTool(await secretFor("u1"), "get_today")).value() as unknown as {
      tasksToday: { name: string }[];
      schedule: object[];
      examsNext30Days: { daysLeft: number }[];
    };
    expect(view.tasksToday.map((t) => t.name).sort()).toEqual(["Homework of u1", "Pay tuition"]);
    expect(view.schedule).toEqual([{ title: "Class", date: today, startTime: "10:00", endTime: "12:00", course: "Calculus" }]);
    expect(view.examsNext30Days.map((e) => e.daysLeft)).toEqual([20, 25]);
  });

  it("keep up with a course whose exam is being taken again", async () => {
    const path = `${sem("u1")}/courses/Calculus`;
    store.set(path, { ...store.get(path), finalDate: addDays(today, -30) });
    store.set(`${path}/tasks/l1`, { name: "Lecture 1", dueDate: addDays(today, -60), status: "PENDING", kind: "lecture" });
    const secret = await secretFor("u1");
    const view = (await callTool(secret, "get_lectures")).value();
    expect(view.courses).toMatchObject([{ course: "Calculus", finalDate: addDays(today, 25), behind: 1 }]);
    expect((await callTool(secret, "get_course", { course: "Calculus" })).value()).toMatchObject({ finalExam: { daysLeft: 25 } });
  });

  it("give one course, without unsafe links", async () => {
    const view = (await callTool(await secretFor("u1"), "get_course", { course: "Calculus" })).value();
    expect(view).toMatchObject({ notes: "notes of u1", links: [{ name: "Site", url: "https://example.com" }] });
    expect(view.links).toHaveLength(1);
  });

  it("explain what was wrong with a request", async () => {
    const secret = await secretFor("u1");
    expect(await callTool(secret, "get_course", { course: "History" })).toMatchObject({ isError: true });
    expect(await callTool(secret, "list_tasks", { from: "2026-02-30" })).toMatchObject({ isError: true });
    expect(await callTool(secret, "find_free_time", { dayStart: "20:00", dayEnd: "08:00" })).toMatchObject({ isError: true });
  });
});
