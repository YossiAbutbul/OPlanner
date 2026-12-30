import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db, requireUid } from "../firebase";
import { lsCache } from "../hooks/useLocalStorageCache";
import {
  createTaskRef,
  deleteTask,
  fetchCourseTasks,
  FINAL_DATE_EVENT,
  FINAL_TASK_ID,
  saveCourseFinalDate,
  saveTask,
  saveTasks,
  type FinalDateDetail,
} from "../services/homework";
import { isOverdue, timeLeft } from "../utility/dayCalendar";
import { useToast } from "./ToastContext";
import { isLecture } from "../utility/lectures";
import type { HomeworkEntry, LectureFields, Notification } from "../types/models";

// Re-export so existing imports keep working.
export type { HomeworkEntry } from "../types/models";

interface HomeworkContextProps {
  homework: HomeworkEntry[];
  notifications: Notification[];
  fetchHomework: (year: number, semester: string, course: string, force?: boolean) => Promise<void>;
  getCourseTasks: (year: number, semester: string, course: string, force?: boolean) => Promise<HomeworkEntry[]>;
  addHomework: (
    id: string | null,
    name: string,
    dueDate: string,
    status: string,
    year: number,
    semester: string,
    course: string,
    ignoreOverdue?: boolean,
    prevLocation?: { year: number; semester: string; course: string },
    startTime?: string,
    endTime?: string,
    notes?: string,
    color?: string,
    study?: boolean,
    // Omit to keep whatever the task already has.
    lecture?: LectureFields
  ) => Promise<void>;
  /** Add or update several tasks of one course at once, optimistically. */
  saveMany: (tasks: HomeworkEntry[]) => void;
  removeHomework: (
    id: string,
    year: number,
    semester: string,
    course: string
  ) => Promise<void>;
  /**
   * Overlay this session's optimistic edits on a list fetched from
   * Firestore: edited tasks are replaced, deleted ones dropped, new ones
   * added when `inScope` accepts them. Changes identity whenever an edit
   * lands or is rolled back, so it works as a memo/effect dependency.
   */
  applyEdits: (list: HomeworkEntry[], inScope: (t: HomeworkEntry) => boolean) => HomeworkEntry[];
}

// One optimistic change: the task as it should now look, or null if deleted.
interface Edit {
  entry: HomeworkEntry | null;
  seq: number;
}

// Task ids are only unique within a course (every course's Final Exam task
// is "final-exam"), so edits are keyed by year + course + id. The semester
// is left out because views address it by key or by display name.
const editKey = (t: { id: string; year: number; course: string }) =>
  `${t.year}|${t.course}|${t.id}`;

const HomeworkContext = createContext<HomeworkContextProps | undefined>(undefined);

const cacheKey = (year: number, semester: string, course: string) => {
  const uid = requireUid();
  return `oplanner.homework.${uid}.${year}|${semester}|${course}`;
};

const getDayStyle = (daysLeft: number): React.CSSProperties => {
  if (daysLeft <= 0) return { color: "#ff4c4c", fontWeight: "bold" };
  if (daysLeft < 3) return { color: "orange", fontWeight: "bold" };
  return { color: "#2ECC71", fontWeight: "bold" };
};

export const HomeworkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [homework, setHomework] = useState<HomeworkEntry[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const toast = useToast();

  // Optimistic edits: applied to the UI immediately, written to Firestore in
  // the background. Kept for the session (they match the server once the
  // write lands); a failed write removes its own edit, which rolls the UI
  // back, and shows an error toast.
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const seqRef = useRef(0);

  // The latest edits, for callbacks that shouldn't change with each one.
  const editsRef = useRef(edits);
  useEffect(() => { editsRef.current = edits; }, [edits]);

  // Edits not known to be saved yet.
  const savingRef = useRef(new Set<number>());

  const recordEdit = useCallback((key: string, entry: HomeworkEntry | null) => {
    const seq = ++seqRef.current;
    savingRef.current.add(seq);
    setEdits((prev) => ({ ...prev, [key]: { entry, seq } }));
    return seq;
  }, []);

  // Undo one edit, unless a newer edit of the same task has replaced it.
  const dropEdit = useCallback((key: string, seq: number) => {
    savingRef.current.delete(seq);
    setEdits((prev) => {
      if (prev[key]?.seq !== seq) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const applyEdits = useCallback(
    (list: HomeworkEntry[], inScope: (t: HomeworkEntry) => boolean) => {
      const keys = Object.keys(edits);
      if (keys.length === 0) return list;
      // An edited task keeps its place in the list: swapping it for the new
      // version in situ (instead of dropping it and appending) stops a plain
      // edit from reading as the task leaving and coming back. Only tasks
      // the fetched list doesn't have yet go on the end.
      const seen = new Set<string>();
      const out: HomeworkEntry[] = [];
      for (const t of list) {
        const key = editKey(t);
        const e = edits[key];
        if (!e) {
          out.push(t);
          continue;
        }
        seen.add(key);
        if (e.entry && inScope(e.entry)) out.push(e.entry);
      }
      for (const key of keys) {
        if (seen.has(key)) continue;
        const e = edits[key].entry;
        if (e && inScope(e)) out.push(e);
      }
      return out;
    },
    [edits]
  );

  // The course `homework` holds.
  const openRef = useRef<{ year: number; semester: string; course: string } | null>(null);

  const fetchHomework = useCallback(async (
    year: number,
    semester: string,
    course: string,
    force = false
  ) => {
    openRef.current = { year, semester, course };
    await auth.authStateReady();
    let key: string;
    try { key = cacheKey(year, semester, course); } catch { return; }

    if (!force) {
      const cached = lsCache.read<HomeworkEntry[]>(key);
      if (Array.isArray(cached)) setHomework(cached);
    }

    try {
      const uid = requireUid();
      const list = await fetchCourseTasks(uid, year, semester, course);
      setHomework(list);
      lsCache.write(key, list);
    } catch (e) {
      console.error("Error fetching homework:", e);
      setHomework([]);
    }
  }, []);

  // A connected app changed tasks (server/writes.ts), maybe while this is on
  // screen. The server says which on users/{uid}: forget what this session
  // remembers of those, and load again.
  useEffect(() => {
    let stop = () => {};
    const off = onAuthStateChanged(auth, (user) => {
      stop();
      stop = () => {};
      if (!user) return;
      let last: number | null = null;
      stop = onSnapshot(
        doc(db, `users/${user.uid}`),
        (snap) => {
          const change = snap.get("appChange") as { at?: unknown; tasks?: unknown } | undefined;
          const at = typeof change?.at === "number" ? change.at : 0;
          const first = last === null;
          if (at === last) return;
          last = at;
          // Everything loads fresh when the app opens.
          if (first) return;
          const touched = new Set(
            (Array.isArray(change?.tasks) ? change.tasks : []).map((ref) => {
              const [year, , course, id] = String(ref).split("/");
              return editKey({ id, year: Number(year), course });
            })
          );
          setEdits((prev) =>
            Object.fromEntries(Object.entries(prev).filter(([k, e]) => !touched.has(k) || savingRef.current.has(e.seq)))
          );
          // Every view loads its tasks again when `homework` changes.
          const open = openRef.current;
          if (!open) return setHomework((list) => [...list]);
          fetchCourseTasks(user.uid, open.year, open.semester, open.course)
            .then((list) => {
              if (openRef.current === open) setHomework(list);
            })
            .catch((e: unknown) => console.error("Error loading an app's changes:", e));
        },
        (e) => console.error("Error watching for app changes:", e)
      );
    });
    return () => {
      stop();
      off();
    };
  }, []);

  const getCourseTasks = useCallback(async (
    year: number,
    semester: string,
    course: string,
    force = true
  ): Promise<HomeworkEntry[]> => {
    await auth.authStateReady();
    let key: string;
    try { key = cacheKey(year, semester, course); } catch { return []; }

    if (!force) {
      const cached = lsCache.read<HomeworkEntry[]>(key);
      if (Array.isArray(cached)) return cached;
    }

    try {
      const list = await fetchCourseTasks(requireUid(), year, semester, course);
      lsCache.write(key, list);
      return list;
    } catch (e) {
      console.error("Error fetching course tasks:", e);
      return [];
    }
  }, []);

  // Update one task inside a location's cached list, in place. The cached
  // list is the only copy some views read first, so it is patched rather
  // than rewritten: `homework` holds a single course at a time, and writing
  // it over another course's cache used to leave that course with one task
  // until the server answered — which read on screen as the task being
  // deleted and added back.
  const patchCache = useCallback(
    (
      taskId: string,
      task: HomeworkEntry | null,
      locs: { year: number; semester: string; course: string }[]
    ) => {
      for (const l of locs) {
        let key: string;
        try { key = cacheKey(l.year, l.semester, l.course); } catch { continue; }
        const cached = lsCache.read<HomeworkEntry[]>(key);
        // No cache for this location yet: a one-task list would be worse
        // than none, so leave it for the next fetch to fill.
        if (!Array.isArray(cached)) continue;
        const belongsHere = !!task && task.year === l.year && task.course === l.course;
        const at = cached.findIndex((h) => h.id === taskId);
        let next: HomeworkEntry[];
        if (!belongsHere) {
          if (at < 0) continue;
          next = cached.filter((h) => h.id !== taskId);
        } else if (at >= 0) {
          next = cached.slice();
          next[at] = task as HomeworkEntry;
        } else {
          next = [...cached, task as HomeworkEntry];
        }
        lsCache.write(key, next);
      }
    },
    []
  );

  // Calculate notifications when homework changes
  useEffect(() => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const overdue = homework.filter((entry) => {
      if (entry.status !== "PENDING" || entry.ignoreOverdue) return false;
      return isOverdue(entry.dueDate, entry.endTime ?? entry.startTime, now);
    });

    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14);
    const cutoffStr = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;
    const upcoming = homework
      // Nothing is due when a lecture is given.
      .filter((entry) => !isLecture(entry))
      .filter((entry) => entry.dueDate >= todayStr && entry.dueDate <= cutoffStr)
      // Past-due tasks are reported as overdue above, not upcoming.
      .filter((entry) => !isOverdue(entry.dueDate, entry.endTime ?? entry.startTime, now))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    setNotifications([
      ...overdue.map((entry) => ({
        id: entry.id,
        message: `${entry.name} is overdue!`,
        style: { color: "red", fontWeight: "bold" } as React.CSSProperties,
      })),
      ...upcoming.map((entry) => {
        // Same-day tasks with a time read in hours; otherwise days.
        const tl = timeLeft(entry.dueDate, entry.endTime ?? entry.startTime);
        return {
          id: entry.id,
          message: `${entry.name} is due ${tl.text}`,
          style: getDayStyle(tl.days),
        };
      }),
    ]);
  }, [homework]);

  // Tell the year tree a course's final date changed (optimistically).
  const announceFinalDate = useCallback((detail: FinalDateDetail) => {
    window.dispatchEvent(new CustomEvent<FinalDateDetail>(FINAL_DATE_EVENT, { detail }));
  }, []);

  const failToast = useCallback(
    (what: string) =>
      toast.error(`Couldn't save ${what}`, { description: "Your change was undone." }),
    [toast]
  );

  // Optimistic: the task updates on screen (and in the local cache) right
  // away and the promise resolves at once; Firestore is written in the
  // background. If that write fails, the change is rolled back and an error
  // toast explains it.
  const addHomework = useCallback(async (
    id: string | null,
    name: string,
    dueDate: string,
    status: string,
    year: number,
    semester: string,
    course: string,
    ignoreOverdue: boolean = false,
    prevLocation?: { year: number; semester: string; course: string },
    startTime?: string,
    endTime?: string,
    notes?: string,
    color?: string,
    study?: boolean,
    lecture?: LectureFields
  ) => {
    let uid: string;
    try {
      uid = requireUid();
    } catch (error) {
      console.error("Error adding/updating homework:", error);
      return;
    }

    const taskId = id ?? createTaskRef(uid, year, semester, course).id;
    const task: HomeworkEntry = {
      id: taskId, name, dueDate, status, year, semester, course, ignoreOverdue,
      ...(startTime ? { startTime } : {}),
      ...(endTime ? { endTime } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(color !== undefined ? { color } : {}),
    };
    const isSame = (h: HomeworkEntry) =>
      h.id === id && (!prevLocation || (h.course === prevLocation.course && h.year === prevLocation.year));
    const previous = id ? homework.find(isSame) : undefined;
    // Once a planned study session, always one (edits don't pass the flag).
    if (study || previous?.study) task.study = true;
    // Same for a lecture's own fields. The task may belong to a course that
    // isn't the open one, so look past `homework` for it.
    if (id) {
      const at = prevLocation ?? previous ?? { year, semester, course };
      let known: HomeworkEntry | null | undefined =
        previous ?? editsRef.current[editKey({ id, year: at.year, course: at.course })]?.entry;
      if (!known) {
        try {
          const cached = lsCache.read<HomeworkEntry[]>(cacheKey(at.year, at.semester, at.course));
          if (Array.isArray(cached)) known = cached.find((h) => h.id === id);
        } catch { /* signed out */ }
      }
      if (known?.kind !== undefined) task.kind = known.kind;
      if (known?.recordingUrl !== undefined) task.recordingUrl = known.recordingUrl;
      if (known?.stoppedAt !== undefined) task.stoppedAt = known.stoppedAt;
    }
    if (lecture) Object.assign(task, lecture);
    const prevLoc: { year: number; semester: string; course: string } | undefined =
      id ? prevLocation ?? previous : undefined;
    const moved =
      !!prevLoc &&
      (prevLoc.course !== course || prevLoc.year !== year || prevLoc.semester !== semester);
    const locs = moved && prevLoc ? [prevLoc, { year, semester, course }] : [{ year, semester, course }];
    // The Final Exam task and the course's final date are one value: moving
    // the task's date moves the date in the Finals widget too.
    const finalDateChanged =
      taskId === FINAL_TASK_ID && (!previous || previous.dueDate !== dueDate);
    if (finalDateChanged) announceFinalDate({ year, semester, course, date: dueDate });

    // 1. Show it now. A move also blanks the old location.
    const key = editKey(task);
    const oldKey = moved && prevLoc ? editKey({ id: taskId, ...prevLoc }) : null;
    const seq = recordEdit(key, task);
    const oldSeq = oldKey ? recordEdit(oldKey, null) : 0;
    const matches = (entry: HomeworkEntry) =>
      entry.id === taskId &&
      entry.course === (prevLoc?.course ?? course) &&
      entry.year === (prevLoc?.year ?? year);
    setHomework((prev) => {
      const exists = prev.some(matches);
      return exists
        ? prev.map((entry) => (matches(entry) ? { ...entry, ...task, startTime, endTime, notes, color } : entry))
        : [...prev, task];
    });
    patchCache(taskId, task, locs);

    // 2. Persist in the background; roll back on failure.
    void (async () => {
      try {
        if (moved && prevLoc) {
          try {
            await deleteTask(uid, prevLoc.year, prevLoc.semester, prevLoc.course, taskId);
          } catch (e) {
            console.error("Error deleting old task location:", e);
          }
        }
        await saveTask(uid, task);
        savingRef.current.delete(seq);
        savingRef.current.delete(oldSeq);
        if (finalDateChanged) await saveCourseFinalDate(uid, year, semester, course, dueDate);
      } catch (error) {
        console.error("Error adding/updating homework:", error);
        dropEdit(key, seq);
        if (oldKey) dropEdit(oldKey, oldSeq);
        if (finalDateChanged) {
          announceFinalDate({ year, semester, course, date: previous?.dueDate ?? null });
        }
        setHomework((prev) => {
          const isNew = (entry: HomeworkEntry) =>
            entry.id === taskId && entry.course === course && entry.year === year;
          return previous
            ? prev.map((entry) => (isNew(entry) ? previous : entry))
            : prev.filter((entry) => !isNew(entry));
        });
        patchCache(taskId, previous ?? null, locs);
        failToast(`“${name}”`);
      }
    })();
  }, [homework, recordEdit, dropEdit, patchCache, failToast, announceFinalDate]);

  const saveMany = useCallback((tasks: HomeworkEntry[]) => {
    if (!tasks.length) return;
    let uid: string;
    try {
      uid = requireUid();
    } catch (error) {
      console.error("Error saving tasks:", error);
      return;
    }
    const same = (a: HomeworkEntry, b: HomeworkEntry) =>
      a.id === b.id && a.course === b.course && a.year === b.year;
    const before = tasks.map((t) => homework.find((h) => same(h, t)));
    const seqs = tasks.map((t) => recordEdit(editKey(t), t));
    const show = (t: HomeworkEntry, next: HomeworkEntry | null) =>
      patchCache(t.id, next, [{ year: t.year, semester: t.semester, course: t.course }]);

    setHomework((prev) => [
      ...prev.map((h) => tasks.find((t) => same(h, t)) ?? h),
      ...tasks.filter((t) => !prev.some((h) => same(h, t))),
    ]);
    tasks.forEach((t) => show(t, t));

    saveTasks(uid, tasks).then(() => seqs.forEach((seq) => savingRef.current.delete(seq))).catch((error) => {
      console.error("Error saving tasks:", error);
      tasks.forEach((t, i) => {
        dropEdit(editKey(t), seqs[i]);
        show(t, before[i] ?? null);
      });
      setHomework((prev) =>
        prev.flatMap((h) => {
          const i = tasks.findIndex((t) => same(h, t));
          if (i < 0) return [h];
          const old = before[i];
          return old ? [old] : [];
        })
      );
      failToast(tasks.length === 1 ? `“${tasks[0].name}”` : `${tasks.length} lectures`);
    });
  }, [homework, recordEdit, dropEdit, patchCache, failToast]);

  const removeHomework = useCallback(async (
    id: string,
    year: number,
    semester: string,
    course: string
  ) => {
    const matches = (h: HomeworkEntry) => h.id === id && h.course === course && h.year === year;
    const previous = homework.find(matches);
    const locs = [{ year, semester, course }];
    const isFinal = id === FINAL_TASK_ID;
    const key = editKey({ id, year, course });
    const seq = recordEdit(key, null);
    // Deleting the Final Exam task clears the course's final date.
    if (isFinal) announceFinalDate({ year, semester, course, date: null });
    setHomework((prev) => prev.filter((entry) => !matches(entry)));
    patchCache(id, null, locs);

    void (async () => {
      try {
        await deleteTask(requireUid(), year, semester, course, id);
        savingRef.current.delete(seq);
        if (isFinal) await saveCourseFinalDate(requireUid(), year, semester, course, null);
      } catch (error) {
        console.error("Error removing homework:", error);
        dropEdit(key, seq);
        if (isFinal && previous) {
          announceFinalDate({ year, semester, course, date: previous.dueDate });
        }
        if (previous) {
          setHomework((prev) => (prev.some(matches) ? prev : [...prev, previous]));
          patchCache(id, previous, locs);
        }
        toast.error(`Couldn't delete ${previous ? `“${previous.name}”` : "the task"}`, {
          description: "It's back on your list.",
        });
      }
    })();
  }, [homework, recordEdit, dropEdit, patchCache, toast, announceFinalDate]);

  const value = useMemo<HomeworkContextProps>(
    () => ({ homework, notifications, fetchHomework, getCourseTasks, addHomework, saveMany, removeHomework, applyEdits }),
    [homework, notifications, fetchHomework, getCourseTasks, addHomework, saveMany, removeHomework, applyEdits]
  );

  return <HomeworkContext.Provider value={value}>{children}</HomeworkContext.Provider>;
};

export const useHomework = () => {
  const ctx = useContext(HomeworkContext);
  if (!ctx) throw new Error("useHomework must be used within a HomeworkProvider");
  return ctx;
};
