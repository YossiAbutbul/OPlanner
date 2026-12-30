import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ACCESS_TTL_SEC,
  CODE_TTL_MS,
  IDLE_MS,
  ISSUER,
  RESOURCE,
  RETRY_MS,
  SCOPE,
  WRITE_SCOPE,
  canWrite,
  firstRefresh,
  grantOf,
  makeAccess,
  makeCode,
  newGrant,
  newGrantId,
  readAccess,
  readAuthRequest,
  spendCode,
  spendRefresh,
  tokenKey,
  withWrite,
  type Grant,
} from "./oauth";

const KEY = tokenKey("k".repeat(200));
const NOW = Date.parse("2026-12-30T10:00:00Z");
const VERIFIER = "v".repeat(43);
const CLAUDE = {
  client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
  redirect_uri: "https://claude.ai/api/mcp/auth_callback",
  response_type: "code",
  code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"),
  code_challenge_method: "S256",
  state: "s&1",
  resource: RESOURCE,
  scope: `${SCOPE} offline_access admin`,
};
const ask = (change: Record<string, string> = {}) => readAuthRequest(`?${new URLSearchParams({ ...CLAUDE, ...change })}`);

describe("what an app asks", () => {
  it("reads a good request and grants only scopes we have", () => {
    expect(ask()).toMatchObject({ ok: true, request: { app: "claude", scope: `${SCOPE} offline_access`, state: "s&1" } });
  });

  it("never takes an app's word for changing the planner", () => {
    const r = ask({ scope: `${SCOPE} ${WRITE_SCOPE}` }) as { request: Parameters<typeof newGrant>[1] };
    expect(r.request.scope).toBe(SCOPE);
    expect(canWrite(newGrant("u1", r.request, "UTC", false, "c", NOW).scope)).toBe(false);
    expect(canWrite(newGrant("u1", r.request, "UTC", true, "c", NOW).scope)).toBe(true);
    expect(withWrite(withWrite(SCOPE, true), true)).toBe(`${SCOPE} ${WRITE_SCOPE}`);
    expect(withWrite(withWrite(SCOPE, true), false)).toBe(SCOPE);
    for (const bad of [undefined, null, 5, "planner:writes", "xplanner:write"]) expect(canWrite(bad)).toBe(false);
  });

  it("never sends anyone back to an address the app doesn't own", () => {
    for (const change of [
      { client_id: "https://evil.example/client.json" },
      { redirect_uri: "https://evil.example/cb" },
      { redirect_uri: "https://claude.ai/api/mcp/auth_callback/../x" },
      { redirect_uri: "https://claude.ai.evil.example/api/mcp/auth_callback" },
      { redirect_uri: "http://127.0.0.1:5000/callback" },
      { redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect" },
      { redirect_uri: "" },
    ]) {
      const r = ask(change as Record<string, string>);
      expect(r.ok).toBe(false);
      expect(r).not.toHaveProperty("redirect");
    }
    expect(readAuthRequest(`?${new URLSearchParams(CLAUDE)}&redirect_uri=https://evil.example`)).toEqual({
      ok: false,
      error: expect.any(String),
    });
  });

  it("tells a known app what it got wrong", () => {
    for (const [change, error] of [
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ code_challenge: "short" }, "invalid_request"],
      [{ resource: "https://other.example/mcp" }, "invalid_target"],
    ] as [Record<string, string>, string][]) {
      const r = ask(change) as { redirect: string };
      const url = new URL(r.redirect);
      expect(url.origin + url.pathname).toBe(CLAUDE.redirect_uri);
      expect(Object.fromEntries(url.searchParams)).toEqual({ error, state: "s&1", iss: ISSUER });
    }
  });
});

describe("access tokens", () => {
  const id = newGrantId();
  const token = makeAccess(KEY, id, NOW);

  it("work until they expire", () => {
    expect(readAccess(KEY, `Bearer ${token}`, NOW)).toBe(id);
    expect(readAccess(KEY, `Bearer ${token}`, NOW + ACCESS_TTL_SEC * 1000)).toBeNull();
  });

  it("can't be changed or made by anyone else", () => {
    const [head, exp, sig] = token.split(".");
    for (const bad of [
      null,
      token,
      `Bearer ${head}.${Number(exp) + 9999}.${sig}`,
      `Bearer opa_${newGrantId()}.${exp}.${sig}`,
      `Bearer ${makeAccess(tokenKey("x".repeat(200)), id, NOW)}`,
      `Bearer ${firstRefresh(id)}`,
      `Bearer ${makeCode(id)}`,
    ]) {
      expect(readAccess(KEY, bad, NOW)).toBeNull();
    }
  });
});

const setup = () => {
  const id = newGrantId();
  const code = makeCode(id);
  const asked = ask();
  if (!asked.ok) throw new Error("bad setup");
  const grant = newGrant("u1", asked.request, "UTC", false, code, NOW);
  const trade = { code, clientId: CLAUDE.client_id, redirectUri: CLAUDE.redirect_uri, verifier: VERIFIER, resource: RESOURCE };
  return { id, grant, trade };
};

describe("codes", () => {
  it("are kept as a hash", () => {
    const { grant, trade } = setup();
    expect(JSON.stringify(grant)).not.toContain(trade.code);
    expect(grantOf("opc", trade.code)).not.toBeNull();
    expect(grantOf("opr", trade.code)).toBeNull();
  });

  it("work for the app that asked, in time, with its verifier", () => {
    const { id, grant, trade } = setup();
    const refresh = firstRefresh(id);
    expect(spendCode(grant, trade, refresh, NOW)).toMatchObject({ ok: true, refresh });
    for (const wrong of [
      { verifier: "w".repeat(43) },
      { verifier: null },
      { clientId: "https://chatgpt.com/oauth/client.json" },
      { clientId: null },
      { redirectUri: null },
      { resource: "https://other.example/mcp" },
      { code: makeCode(id) },
    ]) {
      expect(spendCode(grant, { ...trade, ...wrong }, refresh, NOW)).toEqual({ ok: false, end: false });
    }
    expect(spendCode(grant, trade, refresh, NOW + CODE_TTL_MS)).toEqual({ ok: false, end: false });
  });

  it("end the connection when used twice", () => {
    const { id, grant, trade } = setup();
    expect(spendCode({ ...grant, active: true }, trade, firstRefresh(id), NOW)).toEqual({ ok: false, end: true });
  });
});

describe("refresh tokens", () => {
  const connected = () => {
    const { id, grant, trade } = setup();
    const token = firstRefresh(id);
    const answer = spendCode(grant, trade, token, NOW);
    if (!answer.ok) throw new Error("bad setup");
    return { id, grant: { ...grant, ...answer.update } as Grant, token };
  };
  const spend = (id: string, g: Grant, token: string, now = NOW, clientId: string | null = CLAUDE.client_id) =>
    spendRefresh(KEY, id, g, { token, clientId, resource: null }, now);

  it("change on every use, and answer a retry the same way", () => {
    const { id, grant, token } = connected();
    const first = spend(id, grant, token);
    if (!first.ok) throw new Error("refused");
    expect(first.refresh).not.toBe(token);
    const after = { ...grant, ...first.update };
    expect(spend(id, after, token, NOW + RETRY_MS - 1)).toEqual({ ok: true, refresh: first.refresh, update: {} });
    expect(spend(id, after, first.refresh)).toMatchObject({ ok: true });
  });

  it("end the connection when an old one comes back", () => {
    const { id, grant, token } = connected();
    const first = spend(id, grant, token);
    if (!first.ok) throw new Error("refused");
    expect(spend(id, { ...grant, ...first.update }, token, NOW + RETRY_MS)).toEqual({ ok: false, end: true });
  });

  it("refuse a stranger without ending anything", () => {
    const { id, grant, token } = connected();
    expect(spend(id, grant, firstRefresh(id))).toEqual({ ok: false, end: false });
    expect(spend(id, grant, token, NOW, "https://chatgpt.com/oauth/client.json")).toEqual({ ok: false, end: false });
  });

  it("run out when nobody uses the connection", () => {
    const { id, grant, token } = connected();
    expect(spend(id, { ...grant, lastUsedAt: NOW + IDLE_MS }, token, NOW + IDLE_MS + 1)).toMatchObject({ ok: true });
    expect(spend(id, grant, token, NOW + IDLE_MS + 1)).toEqual({ ok: false, end: true });
  });
});

describe("what we publish", () => {
  const read = (f: string) => JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>;

  it("matches the rules here", () => {
    expect(read("public/oauth/resource.json")).toMatchObject({ resource: RESOURCE, authorization_servers: [ISSUER], scopes_supported: [SCOPE, WRITE_SCOPE] });
    expect(read("public/oauth/server.json")).toMatchObject({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/connect`,
      token_endpoint: `${ISSUER}/api/oauth-token`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  it("is served where apps look for it", () => {
    const { rewrites } = read("vercel.json") as { rewrites: { source: string; destination: string }[] };
    const to = (source: string) => rewrites.find((r) => r.source === source)?.destination;
    expect(to("/.well-known/oauth-protected-resource/api/mcp")).toBe("/oauth/resource.json");
    expect(to("/.well-known/oauth-protected-resource")).toBe("/oauth/resource.json");
    expect(to("/.well-known/oauth-authorization-server")).toBe("/oauth/server.json");
    expect(to("/connect")).toBe("/index.html");
  });
});
