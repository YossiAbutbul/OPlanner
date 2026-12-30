import type { HomeworkEntry } from "../types/models";
import { isOverdue, toIso } from "./dayCalendar";

// A lecture is a task with `kind: "lecture"`: it has a place on the calendar,
// but its date is when the recording is out, not a deadline. COMPLETED means
// watched. Everything here is about where the student is in the sequence.

// The id shape importTasks.lectureId writes. Lectures imported before `kind`
// existed are recognised by it. Academic dates use "_ac_" where this has the
// start time, and assignments use their name.
const IMPORTED_LECTURE_ID = /^imp_\d{4}-\d{2}-\d{2}_\d{4}_[a-z0-9]+$/;

type Sortable = { name: string; dueDate: string; startTime?: string };
type LectureLike = { id?: string; kind?: string; course?: string };

export const isLecture = (t: LectureLike): boolean => {
  if (t.course === "reminders") return false;
  if (t.kind) return t.kind === "lecture";
  return !!t.id && IMPORTED_LECTURE_ID.test(t.id);
};

// "15 Dec"
export const shortDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export const isWatched = (t: { status: string }): boolean => t.status === "COMPLETED";

// By date, then hour; "Lecture 2" before "Lecture 10" when both match.
export const sortLectures = <T extends Sortable>(list: T[]): T[] =>
  [...list].sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
      a.name.localeCompare(b.name, undefined, { numeric: true })
  );

// The university calendar gives every session of a course the same name. Put
// its number in: "מפגש בהנחיה מקוונת" -> "מפגש 4 בהנחיה מקוונת". A name that
// has a number already, or that the student wrote, is left alone.
export const numberLectures = <T extends Sortable & { id: string; kind?: string; course?: string }>(list: T[]): T[] => {
  const numbers = new Map(sortLectures(list.filter(isLecture)).map((t, i) => [t.id, i + 1]));
  return list.map((t) => {
    const n = numbers.get(t.id);
    if (!n || !IMPORTED_LECTURE_ID.test(t.id) || /\d/.test(t.name)) return t;
    const name = /^מפגש(?=\s|$)/.test(t.name) ? t.name.replace("מפגש", `מפגש ${n}`) : `${t.name} ${n}`;
    return { ...t, name };
  });
};

// Already given, not watched yet.
export const isBehind = (t: HomeworkEntry, now: Date = new Date()): boolean =>
  !isWatched(t) && isOverdue(t.dueDate, t.endTime ?? t.startTime, now);

export interface LectureProgress {
  total: number;
  watched: number;
  left: number;
  behind: number;
  // The one to watch now: a lecture stopped midway, else the first unwatched.
  next: HomeworkEntry | null;
  // Its place in the course, from 1.
  nextNumber: number;
}

export const lectureProgress = (sorted: HomeworkEntry[], now: Date = new Date()): LectureProgress => {
  const open = sorted.filter((t) => !isWatched(t));
  const next = open.find((t) => t.stoppedAt) ?? open[0] ?? null;
  return {
    total: sorted.length,
    watched: sorted.length - open.length,
    left: open.length,
    behind: open.filter((t) => isBehind(t, now)).length,
    next,
    nextNumber: next ? sorted.indexOf(next) + 1 : 0,
  };
};

const DAY_MS = 86_400_000;

// "2 a week to finish before the final". Null with nothing left, no final, or
// one that has passed.
export const paceText = (left: number, finalDate: string | null | undefined, now: Date = new Date()): string | null => {
  if (!left || !finalDate) return null;
  const days = Math.round(
    (Date.parse(`${finalDate}T00:00:00Z`) - Date.parse(`${toIso(now)}T00:00:00Z`)) / DAY_MS
  );
  if (!Number.isFinite(days) || days <= 0) return null;
  if (days < 7) return `${left} left, final in ${days} ${days === 1 ? "day" : "days"}`;
  return `${Math.ceil(left / (days / 7))} a week to finish before the final`;
};

// Ask "how far have you got?" when the app can't know: old imports marked
// every past lecture watched by date alone, and a list added midway through a
// term starts with nothing watched.
export const needsPlacing = (sorted: HomeworkEntry[], now: Date = new Date()): boolean =>
  sorted.some((t) => !t.kind && isWatched(t)) ||
  (sorted.some((t) => isBehind(t, now)) && !sorted.some((t) => isWatched(t) || t.stoppedAt));

export const markWatched = (t: HomeworkEntry, watched: boolean): HomeworkEntry => ({
  ...t,
  kind: "lecture",
  ignoreOverdue: true,
  status: watched ? "COMPLETED" : "PENDING",
  stoppedAt: watched ? "" : t.stoppedAt ?? "",
});

// "I've watched the first `count`": those are watched and the rest are not.
// Returns every lecture, so they all stop looking unplaced.
export const placeAt = (sorted: HomeworkEntry[], count: number): HomeworkEntry[] =>
  sorted.map((t, i) => markWatched(t, i < count));

// "Watched up to here": the unwatched ones through `index`. Later ones stay.
export const watchedThrough = (sorted: HomeworkEntry[], index: number): HomeworkEntry[] =>
  sorted.slice(0, index + 1).filter((t) => !isWatched(t)).map((t) => markWatched(t, true));

// "42" -> "42:00", "1:5:00" -> "1:05:00". "" stays "" (cleared); null if it
// isn't a time.
export const parseStoppedAt = (raw: string): string | null => {
  const s = raw.trim();
  if (!s) return "";
  if (!/^\d{1,3}(:\d{1,2}){0,2}$/.test(s)) return null;
  const parts = s.split(":").map(Number);
  if (parts.length === 1) parts.push(0);
  if (parts.slice(1).some((n) => n > 59)) return null;
  return parts.map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, "0"))).join(":");
};

// Open the recording where the student stopped, on sites known to take a
// start time in the link. Anywhere else the link is left as it is.
export const recordingHref = (url: string, stoppedAt?: string): string => {
  if (!stoppedAt) return url;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
    // A bare playlist or channel has no single video to start partway into.
    const isVideo = host === "youtu.be" || (host === "youtube.com" && u.pathname === "/watch");
    if (!isVideo) return url;
    const seconds = stoppedAt.split(":").reduce((n, p) => n * 60 + Number(p), 0);
    if (!seconds) return url;
    u.searchParams.set("t", `${seconds}s`);
    return u.toString();
  } catch {
    return url;
  }
};

export const MAX_LECTURES_AT_ONCE = 60;

export interface LecturePlan {
  count: number;
  firstDate: string; // YYYY-MM-DD
  weekdays: number[]; // 0 = Sunday; empty means the first date's own day
  startNumber: number;
  watched: number;
}

export const planLectures = (p: LecturePlan): { name: string; dueDate: string; status: string }[] => {
  const [y, m, d] = p.firstDate.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  if (Number.isNaN(day.getTime())) return [];
  const days = new Set(p.weekdays.length ? p.weekdays : [day.getDay()]);
  const count = Math.min(Math.max(0, p.count), MAX_LECTURES_AT_ONCE);
  const out: { name: string; dueDate: string; status: string }[] = [];
  // At most a week between lectures, so this always ends.
  for (let i = 0; out.length < count && i < count * 7 + 7; i++) {
    if (days.has(day.getDay())) {
      out.push({
        name: `Lecture ${p.startNumber + out.length}`,
        dueDate: toIso(day),
        status: out.length < p.watched ? "COMPLETED" : "PENDING",
      });
    }
    day.setDate(day.getDate() + 1);
  }
  return out;
};
