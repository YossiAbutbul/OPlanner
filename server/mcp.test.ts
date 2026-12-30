import { describe, expect, it } from "vitest";
import {
  CALLS_PER_DAY,
  MAX_NOTES,
  dateRange,
  findCourse,
  freeTimeView,
  isTimeZone,
  lecturesView,
  localNow,
  notesText,
  numberLectures,
  takeCall,
  tasksView,
  todayView,
  type Course,
  type Task,
} from "./mcp";

const NOW = { date: "2026-12-30", time: "09:05" };
const algebra: Course = { year: 2026, semester: "a", semesterName: "Semester A", name: "אלגברה", finalDate: "2027-01-20" };
const task = (t: Partial<Task>): Task => ({
  id: "t1",
  course: "אלגברה",
  year: 2026,
  semester: "a",
  semesterName: "Semester A",
  name: "Task",
  dueDate: NOW.date,
  done: false,
  lecture: false,
  ignoreOverdue: false,
  ...t,
});

describe("limits", () => {
  it("stops an app at its daily limit and starts again the next day", () => {
    const now = Date.parse("2026-12-30T10:00:00Z");
    expect(takeCall(undefined, now)).toEqual({ day: "2026-12-30", calls: 1 });
    expect(takeCall({ day: "2026-12-30", calls: CALLS_PER_DAY }, now)).toBeNull();
    expect(takeCall({ day: "2026-12-29", calls: CALLS_PER_DAY }, now)).toEqual({ day: "2026-12-30", calls: 1 });
  });

  it("accepts real time zones only", () => {
    expect(isTimeZone("Asia/Jerusalem")).toBe(true);
    for (const bad of ["Mars/Base", "", 5, null, "x".repeat(65)]) expect(isTimeZone(bad)).toBe(false);
  });
});

describe("dates", () => {
  it("uses the student's clock, not the server's", () => {
    const now = new Date("2026-12-30T22:30:00Z");
    expect(localNow(now, "Asia/Jerusalem")).toEqual({ date: "2026-12-31", time: "00:30" });
    expect(localNow(now, "America/New_York")).toEqual({ date: "2026-12-30", time: "17:30" });
  });

  it("fills in a range and refuses a bad one", () => {
    expect(dateRange({}, NOW, 7, 180)).toEqual({ from: "2026-12-30", to: "2027-01-06" });
    expect(dateRange({ to: "2026-12-01" }, NOW, 7, 180)).toEqual({ from: "2026-11-24", to: "2026-12-01" });
    expect(dateRange({ from: "2026-02-30" }, NOW, 7, 180)).toHaveProperty("error");
    expect(dateRange({ from: "2027-01-02", to: "2027-01-01" }, NOW, 7, 180)).toHaveProperty("error");
    expect(dateRange({ from: "2026-01-01", to: "2026-12-01" }, NOW, 7, 180)).toHaveProperty("error");
  });
});

describe("today", () => {
  const tasks = [
    task({ name: "due today" }),
    task({ name: "late", dueDate: "2026-12-20" }),
    task({ name: "late but ignored", dueDate: "2026-12-20", ignoreOverdue: true }),
    task({ name: "late but done", dueDate: "2026-12-20", done: true }),
    task({ id: "final-exam", name: "Final Exam", dueDate: "2026-12-10" }),
    task({ name: "old lecture", dueDate: "2026-12-20", lecture: true }),
    task({ name: "soon", dueDate: "2027-01-06" }),
    task({ name: "call the bank", course: null }),
  ];
  const view = todayView(
    {
      tasks,
      blocks: [
        { title: "Late", date: NOW.date, startTime: "18:00", endTime: "19:00" },
        { title: "Early", date: NOW.date, startTime: "08:00", endTime: "09:00" },
        { title: "Holiday", date: NOW.date, startTime: "07:00", endTime: "23:00" },
      ],
      exams: [algebra, { ...algebra, name: "Past", finalDate: "2026-12-01" }, { ...algebra, name: "Far", finalDate: "2027-03-01" }],
      current: { courses: [algebra], tasks: tasks.filter((t) => t.lecture) },
    },
    NOW,
    "Asia/Jerusalem"
  );

  it("splits today, overdue and what's next", () => {
    expect(view.weekday).toBe("Wednesday");
    expect(view.tasksToday.map((t) => t.name)).toEqual(["due today", "call the bank"]);
    expect(view.tasksToday[1]).toMatchObject({ reminder: true });
    expect(view.next7Days.map((t) => t.name)).toEqual(["soon"]);
    expect(view.examsNext30Days).toEqual([{ course: "אלגברה", date: "2027-01-20", daysLeft: 21 }]);
  });

  it("never calls a lecture or an exam overdue", () => {
    expect(view.overdue.map((t) => t.name)).toEqual(["late"]);
    expect(view.lecturesToWatch[0]).toMatchObject({ course: "אלגברה", behind: 1, next: { name: "old lecture" } });
  });

  it("puts the schedule in order and marks all-day items", () => {
    expect(view.schedule.map((b) => b.title)).toEqual(["Holiday", "Early", "Late"]);
    expect(view.schedule[0]).toEqual({ title: "Holiday", date: NOW.date, allDay: true });
  });

  it("links each course into the app", () => {
    const { searchParams } = new URL((view.tasksToday[0] as { link: string }).link);
    expect(searchParams.get("course")).toBe("2026/a/אלגברה");
  });
});

describe("lectures", () => {
  it("continues the one that was stopped, and paces the rest", () => {
    const lecture = (n: number, t: Partial<Task> = {}) =>
      task({ id: `l${n}`, name: `Lecture ${n}`, dueDate: `2026-12-${10 + n}`, lecture: true, ...t });
    const [view] = lecturesView(
      [algebra],
      [lecture(3, { stoppedAt: "41:20" }), lecture(1, { done: true }), lecture(2), lecture(4), task({ name: "not a lecture" })],
      NOW
    );
    expect(view).toMatchObject({
      total: 4,
      watched: 1,
      behind: 3,
      next: { number: 3, stoppedAt: "41:20" },
      perWeekToFinishBeforeFinal: 1,
    });
    expect(lecturesView([algebra], [], NOW)).toEqual([]);
  });

  it("numbers lectures that share a name by date and hour", () => {
    const lecture = (id: string, dueDate: string, startTime?: string) =>
      task({ id, name: "Meeting", lecture: true, dueDate, ...(startTime ? { startTime } : {}) });
    const list = [lecture("c", "2026-11-08"), lecture("b", "2026-11-01", "18:00"), lecture("a", "2026-11-01", "09:00"), task({ id: "hw" })];
    expect(numberLectures(list).map((t) => [t.id, t.number])).toEqual([["c", 3], ["b", 2], ["a", 1], ["hw", undefined]]);
  });
});

describe("tasks", () => {
  it("filters by status and says what it left out", () => {
    const many = Array.from({ length: 103 }, (_, i) => task({ id: `t${i}`, done: i < 1 }));
    expect(tasksView(many, "done").tasks).toHaveLength(1);
    expect(tasksView(many, "open")).toMatchObject({ leftOut: 2 });
  });

  it("leaves the hours off an all-day task", () => {
    const [t] = tasksView([task({ startTime: "07:00", endTime: "23:00" })]).tasks;
    expect(t).not.toHaveProperty("startTime");
  });
});

describe("free time", () => {
  const o = { from: NOW.date, to: NOW.date, dayStart: "08:00", dayEnd: "20:00", minMinutes: 30 };
  const block = (startTime: string, endTime: string) => ({ title: "Class", date: NOW.date, startTime, endTime });
  const free = (blocks: ReturnType<typeof block>[], tasks: Task[] = []) =>
    freeTimeView(blocks, tasks, o, NOW).days[0].free.map((f) => `${f.from}-${f.to}`);

  it("starts from now, on the quarter hour", () => {
    expect(free([])).toEqual(["09:15-20:00"]);
  });

  it("goes around what's booked, overlaps included", () => {
    expect(free([block("10:00", "12:00"), block("11:00", "11:30"), block("12:15", "13:00")])).toEqual([
      "09:15-10:00",
      "13:00-20:00",
    ]);
  });

  it("isn't blocked by all-day items, long windows or finished tasks", () => {
    expect(
      free([block("07:00", "23:00")], [
        task({ startTime: "08:00", endTime: "18:00" }),
        task({ startTime: "10:00", endTime: "11:00", done: true }),
      ])
    ).toEqual(["09:15-20:00"]);
    expect(free([], [task({ startTime: "10:00", endTime: "11:00" })])).toEqual(["09:15-10:00", "11:00-20:00"]);
  });

  it("skips days that have passed", () => {
    const { days } = freeTimeView([], [], { ...o, from: "2026-12-28", to: "2026-12-31" }, NOW);
    expect(days.map((d) => d.date)).toEqual(["2026-12-30", "2026-12-31"]);
    expect(days[1].free[0].from).toBe("08:00");
  });
});

describe("finding a course", () => {
  const courses = [algebra, { ...algebra, year: 2025, finalDate: undefined }, { ...algebra, name: "Calculus 1" }, { ...algebra, name: "Calculus 2" }];
  const find = (name: string) => findCourse(courses, name, () => false);

  it("takes an exact name, or the only one that contains it", () => {
    expect(find("calculus 1")).toMatchObject({ name: "Calculus 1" });
    expect(find("אלג")).toMatchObject({ name: "אלגברה", year: 2026 });
    expect(findCourse(courses, "אלגברה", (c) => c.year === 2025)).toMatchObject({ year: 2025 });
  });

  it("asks instead of guessing", () => {
    expect(find("calculus")).toEqual({ error: expect.stringContaining("Calculus 1; Calculus 2") });
    expect(find("physics")).toEqual({ error: expect.stringContaining("No course like") });
    expect(find("  ")).toHaveProperty("error");
    expect(findCourse([], "x", () => false)).toEqual({ error: "There are no courses yet." });
  });
});

describe("notes", () => {
  it("turns the editor's HTML into readable text", () => {
    expect(
      notesText(
        '<h2>Topics</h2><p>a &lt;b&gt; &amp; c</p><ul><li><p>one</p></li><li data-checked="true"><div><p>two</p></div></li></ul>'
      )
    ).toBe("Topics\na <b> & c\n\n- one\n\n- [x] two");
    expect(notesText(undefined)).toBe("");
  });

  it("decodes once, so escaped text stays text", () => {
    expect(notesText("<p>&amp;lt;script&amp;gt;</p>")).toBe("&lt;script&gt;");
  });

  it("cuts long notes and says so", () => {
    const text = notesText(`<p>${"x".repeat(MAX_NOTES + 10)}</p>`);
    expect(text.length).toBeLessThan(MAX_NOTES + 50);
    expect(text).toContain("[cut");
  });
});
