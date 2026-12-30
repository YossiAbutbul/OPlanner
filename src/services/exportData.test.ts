import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock("../firebase", () => ({ db: {}, auth: {}, requireUid: () => "u1" }));
vi.mock("firebase/firestore", () => {
  class Timestamp {
    toDate = () => new Date("2026-01-02T03:04:05Z");
  }
  const snap = (path: string) => ({ id: path.split("/").pop()!, data: () => store.get(path) });
  return {
    Timestamp,
    doc: (_: unknown, path: string) => path,
    collection: (_: unknown, path: string) => path,
    getDocFromServer: async (path: string) => snap(path),
    getDocsFromServer: async (path: string) => ({
      docs: [...store.keys()].filter((k) => k.slice(0, k.lastIndexOf("/")) === path).map(snap),
    }),
  };
});

const { Timestamp } = await import("firebase/firestore");
const { collectData } = await import("./exportData");

beforeEach(() => store.clear());

describe("collectData", () => {
  it("gathers everything under the account, and nobody else's", async () => {
    const course = "users/u1/years/2026/semesters/Semester A/courses/Calculus";
    store.set("users/u1", { coins: 5 });
    store.set("users/u1/years/2026", { createdAt: new (Timestamp as unknown as new () => object)() });
    store.set("users/u1/years/2026/semesters/Semester A", { name: "Autumn" });
    store.set(course, { finalDate: "2026-02-01", courseNotes: "<p>n</p>" });
    store.set(`${course}/tasks/t1`, { name: "HW" });
    store.set("users/u1/timeBlocks/b1", { title: "Study" });
    store.set("users/u2/timeBlocks/b2", { title: "Not mine" });
    expect(await collectData()).toEqual({
      exportedAt: expect.any(String),
      profile: { coins: 5 },
      years: [
        {
          year: 2026,
          createdAt: "2026-01-02T03:04:05.000Z",
          semesters: [
            {
              id: "Semester A",
              name: "Autumn",
              courses: [
                { name: "Calculus", finalDate: "2026-02-01", courseNotes: "<p>n</p>", tasks: [{ id: "t1", name: "HW" }] },
              ],
            },
          ],
        },
      ],
      schedule: [{ id: "b1", title: "Study" }],
    });
  });
});
