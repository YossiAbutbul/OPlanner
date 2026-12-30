import { describe, expect, it } from "vitest";
import type { HomeworkEntry } from "../types/models";
import { academicId, lectureId } from "./importTasks";
import type { IcsEvent } from "./parseIcs";
import {
  isLecture, lectureProgress, needsPlacing, paceText, parseStoppedAt, placeAt,
  planLectures, recordingHref, sortLectures, watchedThrough, numberLectures,
} from "./lectures";

const NOW = new Date(2026, 11, 20, 12, 0);
const lec = (n: number, dueDate: string, extra: Partial<HomeworkEntry> = {}): HomeworkEntry => ({
  id: `l${n}`, name: `Lecture ${n}`, dueDate, status: "PENDING", year: 2027, semester: "a", course: "Algo",
  kind: "lecture", ...extra,
});

describe("isLecture", () => {
  const ev = { startDate: "2026-11-02", startTime: "17:00", summary: "מפגש", description: "" } as IcsEvent;
  it("goes by kind, and by id for older imports", () => {
    expect(isLecture({ id: "x", kind: "lecture" })).toBe(true);
    expect(isLecture({ id: "x" })).toBe(false);
    expect(isLecture({ id: lectureId(ev, "Algo"), course: "Algo" })).toBe(true);
  });
  it("lets an imported lecture be turned into a task", () => {
    expect(isLecture({ id: lectureId(ev, "Algo"), kind: "task" })).toBe(false);
  });
  it("leaves academic dates, assignments and reminders alone", () => {
    expect(isLecture({ id: academicId(ev) })).toBe(false);
    expect(isLecture({ id: "imp_2026-11-02_ממן 11" })).toBe(false);
    expect(isLecture({ id: "x", kind: "lecture", course: "reminders" })).toBe(false);
  });
});

describe("lectureProgress", () => {
  const list = [
    lec(1, "2026-12-01", { status: "COMPLETED" }), lec(2, "2026-12-08"), lec(3, "2026-12-15"), lec(4, "2026-12-22"),
  ];
  it("points at the first unwatched and counts what has been given", () => {
    expect(lectureProgress(list, NOW)).toMatchObject({ total: 4, watched: 1, left: 3, behind: 2, nextNumber: 2 });
  });
  it("prefers the one stopped midway", () => {
    const l = list.map((t) => (t.id === "l3" ? { ...t, stoppedAt: "42:10" } : t));
    expect(lectureProgress(l, NOW).next?.id).toBe("l3");
  });
  it("has no next once everything is watched", () => {
    expect(lectureProgress(placeAt(list, 4), NOW)).toMatchObject({ left: 0, behind: 0, next: null });
  });
  it("sorts numbers as numbers", () => {
    expect(sortLectures([lec(10, "2026-12-01"), lec(2, "2026-12-01")]).map((t) => t.id)).toEqual(["l2", "l10"]);
  });
});

describe("paceText", () => {
  it("rounds up to a weekly pace", () => {
    expect(paceText(7, "2027-01-24", NOW)).toBe("2 a week to finish before the final");
  });
  it("counts days in the last week and says nothing without a final ahead", () => {
    expect(paceText(3, "2026-12-21", NOW)).toBe("3 left, final in 1 day");
    expect(paceText(3, "2026-12-20", NOW)).toBeNull();
    expect(paceText(3, null, NOW)).toBeNull();
    expect(paceText(0, "2027-01-24", NOW)).toBeNull();
  });
});

describe("placing", () => {
  it("asks about lectures an old import marked watched, until placed", () => {
    const old = [lec(1, "2026-12-01", { kind: undefined, status: "COMPLETED" }), lec(2, "2026-12-08", { kind: undefined })];
    expect(needsPlacing(old, NOW)).toBe(true);
    expect(needsPlacing(placeAt(old, 1), NOW)).toBe(false);
  });
  it("asks when a term is under way with nothing watched, not before it starts", () => {
    expect(needsPlacing([lec(1, "2026-12-01")], NOW)).toBe(true);
    expect(needsPlacing([lec(1, "2026-12-29")], NOW)).toBe(false);
  });
  it("marks through a row without touching later ones, and drops the stop time", () => {
    const l = [lec(1, "2026-12-01", { status: "COMPLETED" }), lec(2, "2026-12-08", { stoppedAt: "5:00" }), lec(3, "2026-12-15")];
    expect(watchedThrough(l, 1)).toMatchObject([{ id: "l2", status: "COMPLETED", stoppedAt: "" }]);
  });
});

describe("stop time and links", () => {
  it("normalises times and rejects anything else", () => {
    expect(["42", "42:1", "1:5:00", " ", "90:00"].map(parseStoppedAt)).toEqual(["42:00", "42:01", "1:05:00", "", "90:00"]);
    expect(["abc", "1:75", "1:2:3:4"].map(parseStoppedAt)).toEqual([null, null, null]);
  });
  it("adds the time on YouTube videos only", () => {
    expect(recordingHref("https://www.youtube.com/watch?v=a", "42:10")).toBe("https://www.youtube.com/watch?v=a&t=2530s");
    expect(recordingHref("https://youtu.be/a", "1:00:00")).toBe("https://youtu.be/a?t=3600s");
    expect(recordingHref("https://www.youtube.com/playlist?list=a", "42:10")).toBe("https://www.youtube.com/playlist?list=a");
    expect(recordingHref("https://zoom.us/rec/a", "42:10")).toBe("https://zoom.us/rec/a");
  });
});

describe("planLectures", () => {
  it("repeats weekly, numbers on, and marks the watched ones", () => {
    expect(planLectures({ count: 3, firstDate: "2026-10-19", weekdays: [], startNumber: 5, watched: 1 })).toEqual([
      { name: "Lecture 5", dueDate: "2026-10-19", status: "COMPLETED" },
      { name: "Lecture 6", dueDate: "2026-10-26", status: "PENDING" },
      { name: "Lecture 7", dueDate: "2026-11-02", status: "PENDING" },
    ]);
  });
  it("takes several days a week", () => {
    expect(planLectures({ count: 3, firstDate: "2026-10-19", weekdays: [1, 4], startNumber: 1, watched: 0 }).map((l) => l.dueDate))
      .toEqual(["2026-10-19", "2026-10-22", "2026-10-26"]);
  });
});

describe("numberLectures", () => {
  const at = (dueDate: string, name: string, over = {}) => ({
    id: `imp_${dueDate}_1800_abc`, name, dueDate, startTime: "18:00", ...over,
  });

  it("numbers imported sessions by date, whatever order they come in", () => {
    const names = numberLectures([
      at("2026-11-25", "מפגש בהנחיה מקוונת"),
      at("2026-10-28", "מפגש בהנחיה מקוונת"),
      at("2026-12-09", "מפגש"),
    ]).map((t) => t.name);
    expect(names).toEqual(["מפגש 2 בהנחיה מקוונת", "מפגש 1 בהנחיה מקוונת", "מפגש 3"]);
  });

  it("leaves numbered names, the student's own, and tasks alone, but counts the lectures", () => {
    const list = [
      { id: "x", kind: "lecture", name: "Intro", dueDate: "2026-10-20" },
      at("2026-10-28", "מפגש 7"),
      { id: "hw", name: "מטלה", dueDate: "2026-10-29" },
      at("2026-11-25", "מפגש"),
    ];
    expect(numberLectures<(typeof list)[number]>(list).map((t) => t.name)).toEqual(["Intro", "מפגש 7", "מטלה", "מפגש 3"]);
  });
});
