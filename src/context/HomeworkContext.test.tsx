import { useLayoutEffect } from "react";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HomeworkProvider, useHomework } from "./HomeworkContext";
import type { HomeworkEntry } from "../types/models";

const fake = vi.hoisted(() => ({
  fetchCourseTasks: vi.fn(),
  saveTask: vi.fn(),
  push: null as unknown as (change: object | undefined) => void,
  stopped: 0,
}));
vi.mock("../firebase", () => ({ db: {}, auth: { authStateReady: async () => {} }, requireUid: () => "u1" }));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_: unknown, cb: (u: object) => void) => {
    cb({ uid: "u1" });
    return () => {};
  },
}));
vi.mock("firebase/firestore", () => ({
  doc: (_: unknown, path: string) => path,
  onSnapshot: (_: string, cb: (s: object) => void) => {
    fake.push = (change) => cb({ get: () => change });
    return () => void fake.stopped++;
  },
}));
vi.mock("../services/homework", () => ({ ...fake, FINAL_TASK_ID: "final-exam", FINAL_DATE_EVENT: "x" }));
vi.mock("./ToastContext", () => {
  const toast = { error: () => {}, success: () => {} };
  return { useToast: () => toast };
});

const task = (status: string): HomeworkEntry => ({
  id: "t1", name: "Essay", dueDate: "2099-01-01", status, year: 2026, semester: "a", course: "Calculus",
});
let ctx: ReturnType<typeof useHomework>;
const Probe = () => {
  const value = useHomework();
  useLayoutEffect(() => {
    ctx = value;
  });
  return <p>{value.applyEdits(value.homework, () => true).map((t) => t.status).join()}</p>;
};
const edit = () => ctx.addHomework("t1", "Essay", "2099-01-01", "PENDING", 2026, "a", "Calculus");

beforeEach(async () => {
  localStorage.clear();
  fake.fetchCourseTasks.mockReset().mockResolvedValue([task("PENDING")]);
  fake.saveTask.mockReset().mockResolvedValue(undefined);
  render(<HomeworkProvider><Probe /></HomeworkProvider>);
  await act(() => ctx.fetchHomework(2026, "a", "Calculus"));
  act(() => fake.push(undefined));
});

describe("a change made by a connected app", () => {
  const claudeMarksDone = async (at = 5) => {
    fake.fetchCourseTasks.mockResolvedValue([task("COMPLETED")]);
    await act(async () => fake.push({ at, tasks: ["2026/a/Calculus/t1"] }));
  };

  it("shows at once, over what this session had edited", async () => {
    await act(edit);
    await claudeMarksDone();
    expect(screen.getByText("COMPLETED")).toBeInTheDocument();
  });

  it("doesn't hide an edit that is still being saved", async () => {
    fake.saveTask.mockReturnValue(new Promise(() => {}));
    await act(edit);
    await claudeMarksDone();
    expect(screen.getByText("PENDING")).toBeInTheDocument();
  });

  it("loads once per change, not when something else on the account changes", async () => {
    await claudeMarksDone();
    const calls = fake.fetchCourseTasks.mock.calls.length;
    await act(async () => fake.push({ at: 5, tasks: ["2026/a/Calculus/t1"] }));
    expect(fake.fetchCourseTasks).toHaveBeenCalledTimes(calls);
  });

  it("keeps the list when loading fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.fetchCourseTasks.mockRejectedValue(new Error("offline"));
    await act(async () => fake.push({ at: 9, tasks: [] }));
    expect(screen.getByText("PENDING")).toBeInTheDocument();
  });
});
