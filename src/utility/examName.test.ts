import { describe, expect, it } from "vitest";
import { currentSlot } from "./dayCalendar";
import { examName } from "./examName";
import { applyWeights } from "./gradeSheet";

describe("examName", () => {
  it.each([
    ["Final exam", "Exam"],
    ["Final Exam – Java", "Exam – Java"],
    ["Final exam review", "Final exam review"],
    ["Final project", "Final project"],
    ["בחינת גמר", "בחינת גמר"],
  ])("reads %s as %s", (from, to) => {
    expect(examName(from)).toBe(to);
  });

  it("keeps one exam row when the assistant answers with either name", () => {
    const sheet = [{ id: "a", label: "Exam – Java", weight: 0 }];
    expect(applyWeights(sheet, [{ label: "Final Exam – Java", weight: 70 }], () => "b")).toHaveLength(1);
  });
});

describe("currentSlot", () => {
  it("ends after it starts, even in the last half hour of the day", () => {
    expect(currentSlot(new Date(2026, 11, 30, 23, 45))).toEqual({ start: "23:30", end: "23:59" });
    expect(currentSlot(new Date(2026, 11, 30, 9, 10))).toEqual({ start: "09:00", end: "09:30" });
  });
});
