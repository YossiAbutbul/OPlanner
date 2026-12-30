import { describe, expect, it } from "vitest";
import { isLectureDoc } from "./lectures";

describe("isLectureDoc", () => {
  it("goes by kind, and by the import's id when there is none", () => {
    expect(isLectureDoc("abc", "lecture")).toBe(true);
    expect(isLectureDoc("abc", undefined)).toBe(false);
    expect(isLectureDoc("imp_2026-11-02_1700_k3x9z", undefined)).toBe(true);
    expect(isLectureDoc("imp_2026-11-02_1700_k3x9z", "task")).toBe(false);
    expect(isLectureDoc("imp_2026-11-02_ac_k3x9z", undefined)).toBe(false);
  });
});
