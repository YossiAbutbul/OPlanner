import { auth } from "../firebase";
import { lsCache } from "../hooks/useLocalStorageCache";

// Apps that can read this planner (api/connected-apps.ts).

export interface ConnectedApp {
  id: string;
  // Which app, as in utility/connectedApps.
  app: string;
  createdAt: number;
  lastUsedAt: number | null;
}

// Set when the app that asked can still be told no.
export class ConnectError extends Error {
  constructor(message: string, readonly redirect?: string) {
    super(message);
  }
}

const call = async <T>(method: string, body?: object, query = ""): Promise<T> => {
  const token = await auth.currentUser?.getIdToken();
  let res: Response;
  try {
    res = await fetch(`/api/connected-apps${query}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new ConnectError("You're offline. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: unknown; redirect?: string }) | null;
  if (!res.ok || !data) {
    throw new ConnectError(typeof data?.error === "string" ? data.error : "Something went wrong. Try again.", data?.redirect);
  }
  return data;
};

// The last list seen, so Settings can show it while the server answers.
// Signing out clears it (services/localData.ts).
const LAST_KEY = "oplanner.connectedApps";

export const lastConnectedApps = (): ConnectedApp[] | null => {
  const last = lsCache.read<unknown>(LAST_KEY);
  return Array.isArray(last) ? (last as ConnectedApp[]) : null;
};

export const listConnectedApps = async (): Promise<ConnectedApp[]> => {
  const { apps } = await call<{ apps: ConnectedApp[] }>("GET");
  lsCache.write(LAST_KEY, apps);
  return apps;
};

export const disconnectApp = async (id: string): Promise<void> => {
  await call("DELETE", undefined, `?id=${id}`);
  lsCache.write(LAST_KEY, (lastConnectedApps() ?? []).filter((a) => a.id !== id));
};

// Who sent the student here. `query` is the address the app opened.
export const whoIsAsking = (query: string): Promise<{ name: string }> =>
  call("POST", { query, decision: "ask" });

// Where to go next: back to the app, with the answer.
export const answerApp = async (query: string, decision: "allow" | "deny"): Promise<string> =>
  (
    await call<{ redirect: string }>("POST", {
      query,
      decision,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
  ).redirect;
