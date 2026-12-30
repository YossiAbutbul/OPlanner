// What a connected app may change in a planner (server/mcpServer.ts), and how
// the student takes it back (api/connected-apps.ts).
//
// Security model:
//   1. Off unless the student turned it on for that app. Checked again in the
//      same transaction as the change, so turning it off stops the next one.
//   2. An app can add a task, and mark tasks done or not done. Nothing here
//      deletes for an app, or touches notes, grades, dates or settings.
//   3. An app may be talked into it by text it read somewhere (an email, a
//      page). So: few changes a day, plain text only, and every change is
//      kept with what was there before, for the student to undo.
import { randomBytes } from "node:crypto";
import type { DocumentData, DocumentReference, Firestore, Transaction } from "firebase-admin/firestore";
import { isLectureDoc } from "./lectures.js";
import { addDays, isDate, type Course, type Now } from "./mcp.js";
import { canWrite } from "./oauth.js";
import { REMINDERS, type planner } from "./planner.js";

// ------------------------------------------------------------------ rules

// For the whole account: connecting again, or a second app, adds nothing.
export const WRITES_PER_DAY = 50;
export const MAX_AT_ONCE = 20;
export const MAX_NAME = 200;
const AHEAD_DAYS = 731;
// How long, and how much, can still be undone.
const KEEP_MS = 7 * 86_400_000;
const KEEP_CHANGES = 30;
// Open copies of the app reload what changed this recently.
const RECENT_MS = 3_600_000;

type Fields = Record<string, string | boolean | null>;
interface Item {
  ref: string; // "2026/Semester A/Calculus/{task id}"
  name: string;
  before: Fields | null; // null: it wasn't there. A null field: neither was that.
  after: Fields;
}
export interface Change {
  id: string;
  app: string;
  at: number;
  kind: "added" | "done" | "reopened";
  items: Item[];
}
// appChanges/{uid}. No Firestore rule matches it.
interface Log {
  day?: string;
  writes?: number;
  changes?: Change[];
}

export const recentChanges = (log: Log | undefined, now: number): Change[] =>
  (log?.changes ?? []).filter((c) => now - c.at < KEEP_MS).slice(-KEEP_CHANGES);

export const takeWrites = (log: Log | undefined, count: number, now: number): { day: string; writes: number } | null => {
  const day = new Date(now).toISOString().slice(0, 10);
  const writes = (log?.day === day ? log.writes ?? 0 : 0) + count;
  return writes > WRITES_PER_DAY ? null : { day, writes };
};

// One line of plain text, without the invisible characters that can make a
// name read differently from what it is.
export const cleanName = (raw: string): { name: string } | { error: string } => {
  const name = raw
    .normalize("NFC")
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "")
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim();
  if (!/[\p{L}\p{N}\p{S}]/u.test(name)) return { error: "The task needs a name." };
  if (name.length > MAX_NAME) return { error: `Keep the name under ${MAX_NAME} characters.` };
  if (/[a-z][a-z\d+.-]*:\/\/|\bwww\./i.test(name)) return { error: "A task's name can't hold a link. Leave the link out." };
  return { name };
};

export interface NewTask {
  name: string;
  date: string;
  course?: Course;
  startTime?: string;
  endTime?: string;
}

export const checkWhen = (t: Omit<NewTask, "name">, today: string): string | null => {
  if (!isDate(t.date)) return "The date must be a real one, as YYYY-MM-DD.";
  if (t.date < today) return `${t.date} has passed: today is ${today}. Ask the student which date they mean.`;
  if (t.date > addDays(today, AHEAD_DAYS)) return "That date is more than two years away. Ask the student which date they mean.";
  if (t.endTime && !t.startTime) return "`endTime` needs a `startTime`.";
  if (t.startTime && t.endTime && t.endTime <= t.startTime) return "`endTime` must be after `startTime`.";
  return null;
};

// ---------------------------------------------------------------- storage

const logRef = (db: Firestore, uid: string) => db.doc(`appChanges/${uid}`);
const isDone = (status: unknown) => status === "COMPLETED" || status === "DONE";
const refOf = (c: Course, id: string) => `${c.year}/${c.semester}/${c.name}/${id}`;

const taskAt = (db: Firestore, uid: string, ref: string) => {
  const [year, semester, course, id] = ref.split("/");
  return db.doc(`users/${uid}/years/${year}/semesters/${semester}/courses/${course}/tasks/${id}`);
};

const pick = (d: DocumentData, fields: string[]): Fields =>
  Object.fromEntries(fields.map((f) => [f, (d[f] ?? null) as Fields[string]]));
const matches = (d: DocumentData, want: Fields) => Object.entries(want).every(([f, v]) => (d[f] ?? null) === v);

// Open copies of the app watch users/{uid} (src/context/HomeworkContext.tsx).
const tellTheApp = (tx: Transaction, db: Firestore, uid: string, changes: Change[], now: number) => {
  const refs = changes.filter((c) => now - c.at < RECENT_MS).flatMap((c) => c.items.map((i) => i.ref));
  tx.set(db.doc(`users/${uid}`), { appChange: { at: now, tasks: [...new Set(refs)] } }, { merge: true });
};

type Refused = { error: string };
type Planned<T> = { answer: T; kind: Change["kind"]; items: Item[]; writes: [DocumentReference, DocumentData, boolean][] };

export const writer = (
  db: Firestore,
  who: { uid: string; grant: string },
  data: ReturnType<typeof planner>,
  today: Now,
  now: number
) => {
  // Reads first, then every write together, or none.
  const change = <T>(plan: (tx: Transaction) => Promise<Planned<T> | Refused>): Promise<T | Refused> =>
    db.runTransaction(async (tx) => {
      const grant = (await tx.get(db.collection("appGrants").doc(who.grant))).data();
      if (!grant || grant.uid !== who.uid || !canWrite(grant.scope)) {
        return { error: "The student turned off changes from this app. They can turn them on in OPlanner, under Settings, Connected apps." };
      }
      const log = (await tx.get(logRef(db, who.uid))).data() as Log | undefined;
      const planned = await plan(tx);
      if ("error" in planned) return planned;
      if (!planned.items.length) return planned.answer;
      const used = takeWrites(log, planned.items.length, now);
      if (!used) {
        return { error: `Nothing was changed: apps can make up to ${WRITES_PER_DAY} changes a day. The student can do it in OPlanner.` };
      }
      const made: Change = { id: randomBytes(8).toString("hex"), app: String(grant.app), at: now, kind: planned.kind, items: planned.items };
      const changes = recentChanges({ changes: [...recentChanges(log, now), made] }, now);
      for (const [ref, d, merge] of planned.writes) {
        if (merge) tx.set(ref, d, { merge: true });
        else tx.create(ref, d);
      }
      tx.set(logRef(db, who.uid), { ...used, changes });
      tellTheApp(tx, db, who.uid, changes, now);
      return planned.answer;
    });

  const addTask = async (t: NewTask) => {
    const named = cleanName(t.name);
    if ("error" in named) return named;
    const wrong = checkWhen(t, today.date);
    if (wrong) return { error: wrong };
    const { name } = named;
    const home = t.course ?? (await data.homeOfReminders());
    if (!home) return { error: "The planner has no semesters yet. The student has to open OPlanner and add one first." };

    return change<object>(async (tx) => {
      const semester = db.doc(`users/${who.uid}/years/${home.year}/semesters/${home.semester}`);
      const courseRef = db.doc(`${semester.path}/courses/${home.name}`);
      // Gone since it was looked up: a task under it would never be seen.
      const at = (await tx.get(t.course ? courseRef : semester)).data();
      if (!at || at.linkOf) return { error: `${t.course ? home.name : "The semester"} isn't in the planner any more.` };

      // Asked twice, or already written down by the student.
      const sameDay = await tx.get(db.collection(`${courseRef.path}/tasks`).where("dueDate", "==", t.date));
      const twin = sameDay.docs.find((d) => {
        const other = cleanName(String(d.get("name") ?? ""));
        return (
          "name" in other &&
          other.name.toLowerCase() === name.toLowerCase() &&
          (d.get("startTime") || "") === (t.startTime ?? "")
        );
      });
      const answer = (id: string, more: object) => ({
        ...more,
        task: {
          id: refOf(home, id),
          name,
          ...(t.course ? { course: home.name, semester: `${home.semesterName}, ${home.year}` } : { reminder: true }),
          date: t.date,
          ...(t.startTime ? { startTime: t.startTime } : {}),
          ...(t.endTime ? { endTime: t.endTime } : {}),
        },
      });
      if (twin) {
        return { answer: answer(twin.id, { alreadyThere: true, done: isDone(twin.get("status")) }), kind: "added", items: [], writes: [] };
      }

      const id = randomBytes(10).toString("hex");
      const task = {
        id,
        name,
        dueDate: t.date,
        status: "PENDING",
        year: home.year,
        semester: home.semester,
        course: home.name,
        ignoreOverdue: false,
        ...(t.startTime ? { startTime: t.startTime } : {}),
        ...(t.endTime ? { endTime: t.endTime } : {}),
      };
      const after = pick(task, ["name", "dueDate", "startTime", "endTime", "status"]);
      return {
        answer: answer(id, { added: true }),
        kind: "added",
        items: [{ ref: refOf(home, id), name, before: null, after }],
        writes: [[db.doc(`${courseRef.path}/tasks/${id}`), task, false]],
      };
    });
  };

  const setDone = async (ids: string[], done: boolean) => {
    const refs = [...new Set(ids)];
    const { lists } = await data.tree();
    const known = new Set(lists.map((c) => refOf(c, "")));
    const unknown = (ref: string) => ({
      error: `Nothing was changed: there's no task with the id "${ref.slice(0, 200)}". Use an id exactly as list_tasks gives it.`,
    });
    for (const ref of refs) {
      const [, , , id, more] = ref.split("/");
      if (more !== undefined || !id || /^\.{1,2}$|^__.*__$/.test(id) || !known.has(ref.slice(0, ref.length - id.length))) return unknown(ref);
    }

    return change<object>(async (tx) => {
      const docs = await Promise.all(refs.map((ref) => tx.get(taskAt(db, who.uid, ref))));
      const items: Item[] = [];
      const writes: Planned<object>["writes"] = [];
      const already: string[] = [];
      for (const [i, snap] of docs.entries()) {
        const d = snap.data();
        if (!d) return unknown(refs[i]);
        const name = String(d.name ?? "").slice(0, MAX_NAME);
        if (isDone(d.status) === done) {
          already.push(name);
          continue;
        }
        const lecture = refs[i].split("/")[2] !== REMINDERS && isLectureDoc(snap.id, d.kind);
        // As markWatched does in src/utility/lectures.ts.
        const after: Fields = {
          status: done ? "COMPLETED" : "PENDING",
          ...(lecture ? { kind: "lecture", ignoreOverdue: true, ...(done ? { stoppedAt: "" } : {}) } : {}),
        };
        items.push({ ref: refs[i], name, before: pick(d, Object.keys(after)), after });
        writes.push([snap.ref, after, true]);
      }
      return {
        answer: { [done ? "markedDone" : "markedNotDone"]: items.map((i) => i.name), ...(already.length ? { alreadyWere: already } : {}) },
        kind: done ? "done" : "reopened",
        items,
        writes,
      };
    });
  };

  return { addTask, setDone };
};
export type Writer = ReturnType<typeof writer>;

// ------------------------------------------------------------------- undo

// Puts back what an app changed. A task the student has edited since is left
// alone: undoing would throw away their own work.
export const undoChange = (db: Firestore, uid: string, id: string, now: number): Promise<{ undone: number } | Refused> =>
  db.runTransaction(async (tx) => {
    const log = (await tx.get(logRef(db, uid))).data() as Log | undefined;
    const changes = recentChanges(log, now);
    const change = changes.find((c) => c.id === id);
    if (!change) return { error: "This can't be undone any more." };
    const docs = await Promise.all(change.items.map((i) => tx.get(taskAt(db, uid, i.ref))));

    let undone = 0;
    let edited = false;
    change.items.forEach((item, i) => {
      const d = docs[i].data();
      if (!d) return;
      if (!matches(d, item.after) || (!item.before && d.notes)) {
        edited = true;
        return;
      }
      if (!item.before) tx.delete(docs[i].ref);
      else {
        const back = Object.entries({ ...d, ...item.before }).filter(([f, v]) => !(f in item.before! && v === null));
        tx.set(docs[i].ref, Object.fromEntries(back));
      }
      undone++;
    });
    tx.set(logRef(db, uid), { ...log, changes: changes.filter((c) => c.id !== id) });
    if (undone) tellTheApp(tx, db, uid, [...changes.filter((c) => c.id !== id), { ...change, at: now }], now);
    if (undone) return { undone };
    return {
      error: edited
        ? "You've changed this task since, so it was left as it is."
        : "This task was moved or deleted, so there's nothing to undo.",
    };
  });
