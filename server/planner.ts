// Reads a student's planner from Firestore for the MCP server (api/mcp.ts).
// Every path starts at the uid the caller verified.
import type { Firestore, QueryDocumentSnapshot, QuerySnapshot } from "firebase-admin/firestore";
import { FINAL_TASK_ID, examName, gradeSheetView } from "./agent.js";
import { isLectureDoc } from "./lectures.js";
import { addDays, numberLectures, type Block, type Course, type Task } from "./mcp.js";

// Tasks that belong to no course are kept under a course with this name.
export const REMINDERS = "reminders";
// A course with something dated this close is one being taken now.
const CURRENT_DAYS = 21;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

const toTask = (d: QueryDocumentSnapshot, list: Course): Task => {
  const t = d.data();
  const reminder = list.name === REMINDERS;
  return {
    id: d.id,
    course: reminder ? null : list.name,
    year: list.year,
    semester: list.semester,
    semesterName: list.semesterName,
    name: d.id === FINAL_TASK_ID ? examName(text(t.name, 200)) : text(t.name, 200),
    dueDate: text(t.dueDate, 10),
    ...(t.startTime ? { startTime: text(t.startTime, 5) } : {}),
    ...(t.endTime ? { endTime: text(t.endTime, 5) } : {}),
    done: t.status === "COMPLETED" || t.status === "DONE",
    lecture: !reminder && isLectureDoc(d.id, t.kind),
    ignoreOverdue: t.ignoreOverdue === true,
    ...(t.stoppedAt ? { stoppedAt: text(t.stoppedAt, 10) } : {}),
  };
};

// `today` is the student's own date.
export const planner = (db: Firestore, uid: string, today: string) => {
  const root = `users/${uid}/years`;
  const coursePath = (c: Course) => `${root}/${c.year}/semesters/${c.semester}/courses/${c.name}`;
  const taskList = (c: Course) => db.collection(`${coursePath(c)}/tasks`);
  const toTasks = (lists: Course[], snaps: QuerySnapshot[]) =>
    snaps.flatMap((s, i) => s.docs.map((d) => toTask(d, lists[i])));

  // Every course in every semester. A course shown in a second semester is a
  // link there: not a course of its own, but it can have its own exam date.
  const loadTree = async () => {
    const years = await db.collection(root).select().get();
    const semesters = (
      await Promise.all(
        years.docs.map(async (y) => {
          const snap = await db.collection(`${root}/${y.id}/semesters`).select("name").get();
          return snap.docs.map((s) => ({
            year: Number(y.id),
            semester: s.id,
            semesterName: text(s.get("name"), 100) || s.id,
          }));
        })
      )
    ).flat();
    const docs = await Promise.all(
      semesters.map((s) =>
        db
          .collection(`${root}/${s.year}/semesters/${s.semester}/courses`)
          .select("finalDate", "linkOf", "finalDone")
          .get()
      )
    );
    const courses: Course[] = [];
    const links: (Course & { of: { year?: unknown; semester?: unknown } })[] = [];
    docs.forEach((snap, i) =>
      snap.docs.forEach((d) => {
        if (d.id === REMINDERS) return;
        const finalDate = text(d.get("finalDate"), 10);
        const course = { ...semesters[i], name: d.id, ...(finalDate ? { finalDate } : {}) };
        const of = d.get("linkOf");
        if (!of) courses.push(course);
        else if (finalDate && d.get("finalDone") !== true) links.push({ ...course, of });
      })
    );
    // Everything with an exam date, second sittings included.
    const exams = [...courses.filter((c) => c.finalDate), ...links];
    // A course whose exam has passed but is taken again counts by the next one.
    const upToDate = courses.map((c) => {
      if (!c.finalDate || c.finalDate >= today) return c;
      const again = links
        .filter((l) => l.name === c.name && l.of.year === c.year && l.of.semester === c.semester)
        .map((l) => l.finalDate!)
        .filter((d) => d >= today)
        .sort()[0];
      return again ? { ...c, finalDate: again } : c;
    });
    return {
      courses: upToDate,
      exams,
      lists: [...courses, ...semesters.map((s) => ({ ...s, name: REMINDERS }))],
    };
  };
  let tree: ReturnType<typeof loadTree> | null = null;
  const loaded = () => (tree ??= loadTree());

  // What's dated in a range, in any semester.
  const tasksBetween = async (from: string, to: string): Promise<Task[]> => {
    const { lists } = await loaded();
    return toTasks(
      lists,
      await Promise.all(lists.map((c) => taskList(c).where("dueDate", ">=", from).where("dueDate", "<=", to).get()))
    );
  };

  const blocksBetween = async (from: string, to: string): Promise<Block[]> => {
    const snap = await db.collection(`users/${uid}/timeBlocks`).where("date", ">=", from).where("date", "<=", to).get();
    return snap.docs.flatMap((d) => {
      const b = d.data();
      if (typeof b.startTime !== "string" || typeof b.endTime !== "string") return [];
      // "year|semester|course"
      const course = text(b.courseId, 500).split("|").pop();
      return [{
        title: text(b.title, 200),
        date: text(b.date, 10),
        startTime: b.startTime,
        endTime: b.endTime,
        ...(course ? { course } : {}),
      }];
    });
  };

  // The courses being taken now, with all their tasks.
  const current = async (): Promise<{ courses: Course[]; tasks: Task[] }> => {
    const [{ courses }, near] = await Promise.all([
      loaded(),
      tasksBetween(addDays(today, -CURRENT_DAYS), addDays(today, CURRENT_DAYS)),
    ]);
    const active = new Set(near.map((t) => `${t.year}|${t.semester}|${t.course}`));
    const taken = courses.filter((c) =>
      c.finalDate ? c.finalDate >= today : active.has(`${c.year}|${c.semester}|${c.name}`)
    );
    return { courses: taken, tasks: toTasks(taken, await Promise.all(taken.map((c) => taskList(c).get()))) };
  };

  // Where a task without a course goes: the semester the student is in, by
  // where their tasks are now, else the newest one.
  const homeOfReminders = async (): Promise<Course | null> => {
    const [{ lists }, near] = await Promise.all([
      loaded(),
      tasksBetween(addDays(today, -CURRENT_DAYS), addDays(today, CURRENT_DAYS)),
    ]);
    const count = (c: Course) => near.filter((t) => t.year === c.year && t.semester === c.semester).length;
    return (
      lists
        .filter((c) => c.name === REMINDERS)
        .sort((a, b) => count(b) - count(a) || b.year - a.year || b.semester.localeCompare(a.semester))[0] ?? null
    );
  };

  // One course's document, tasks and grade sheet.
  const course = async (c: Course) => {
    const [snap, taskSnap] = await Promise.all([db.doc(coursePath(c)).get(), taskList(c).get()]);
    const doc = snap.data() ?? {};
    const tasks = numberLectures(toTasks([c], [taskSnap]));
    const skips = Array.isArray(doc.gradeSkips) ? doc.gradeSkips.filter((k): k is string => typeof k === "string") : [];
    return { doc, tasks, rows: gradeSheetView(doc.gradeItems, tasks, skips).rows };
  };

  return { tree: loaded, tasksBetween, blocksBetween, current, course, homeOfReminders };
};
