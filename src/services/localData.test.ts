import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_LIMIT_MS, clearLocalKeys, flushWrites, touchActivity, wasSignedIn } from "./localData";

const waitForPendingWrites = vi.hoisted(() => vi.fn());
vi.mock("../firebase", () => ({ db: {}, auth: {} }));
vi.mock("firebase/firestore", () => ({ waitForPendingWrites, terminate: vi.fn(), clearIndexedDbPersistence: vi.fn() }));

beforeEach(() => localStorage.clear());

describe("local data", () => {
  it("counts a device as idle only after 90 days without use", () => {
    const start = 1_800_000_000_000;
    expect(wasSignedIn()).toBe(false);
    expect(touchActivity(start).idle).toBe(false);
    expect(wasSignedIn()).toBe(true);
    // Used on day 89, so the 90 days start over.
    expect(touchActivity(start + 89 * 86400000).idle).toBe(false);
    expect(touchActivity(start + 89 * 86400000 + IDLE_LIMIT_MS).idle).toBe(false);
    expect(touchActivity(start + 89 * 86400000 + 2 * IDLE_LIMIT_MS + 1).idle).toBe(true);
  });

  it("clears the account's keys but keeps where the planner was", () => {
    localStorage.setItem("oplanner.lastSelection.u1", "x");
    localStorage.setItem("oplanner.tasks", "x");
    localStorage.setItem("other.app", "x");
    clearLocalKeys();
    expect(Object.keys(localStorage).sort()).toEqual(["oplanner.lastSelection.u1", "other.app"]);
    clearLocalKeys(true);
    expect(Object.keys(localStorage)).toEqual(["other.app"]);
  });

  it("says when changes can't reach the server", async () => {
    waitForPendingWrites.mockResolvedValueOnce(undefined);
    expect(await flushWrites()).toBe(true);
    vi.useFakeTimers();
    waitForPendingWrites.mockReturnValueOnce(new Promise(() => {}));
    const stuck = flushWrites();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await stuck).toBe(false);
    vi.useRealTimers();
  });
});
