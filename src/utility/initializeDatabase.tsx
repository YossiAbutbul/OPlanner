import { doc, setDoc, getDocs, getDocsFromServer, collection, getDoc, deleteDoc, updateDoc, writeBatch, query, limit } from "firebase/firestore";
import { db, requireUid, auth } from "../firebase";
import type { LinkedCourse } from "../types/models";

const MAX_NAME_LENGTH = 100;

const isValidName = (name: string): boolean => {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_NAME_LENGTH) return false;
  // eslint-disable-next-line no-control-regex
  if (/[/\x00-\x1F\x7F]/.test(trimmed)) return false;
  if (trimmed === "." || trimmed === "..") return false;
  return true;
};

/** Why a course can't have this name, or null. `taken`: the others beside it. */
export const courseNameProblem = (name: string, taken: string[] = []): string | null => {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a name";
  if (trimmed.length > MAX_NAME_LENGTH) return `Up to ${MAX_NAME_LENGTH} characters`;
  if (trimmed.includes("/")) return "Can't contain /";
  if (!isValidName(trimmed)) return "Try another name";
  if (taken.includes(trimmed)) return "Already in this semester";
  return null;
};

const userBase = () => `users/${requireUid()}`;

const YEAR_COLOR_PALETTE = [
  "#1db954", "#3498db", "#9b59b6", "#e67e22",
  "#e74c3c", "#f1c40f", "#1abc9c", "#34495e", "#e91e63",
];

const SEMESTER_DEFAULT_COLORS: Record<string, string> = {
  "Semester A": "#1db954",
  "Semester B": "#3498db",
  "Semester C": "#e67e22",
};

const randomYearColor = () =>
  YEAR_COLOR_PALETTE[Math.floor(Math.random() * YEAR_COLOR_PALETTE.length)];

export const SEMESTER_NAMES = ["Semester A", "Semester B", "Semester C"];

// "failed" is kept apart from "exists" so callers that try the next year
// don't loop forever when the write itself fails.
export type InitYearResult = "created" | "exists" | "failed";

// Creates a year with its three semesters (and optionally a first course in
// Semester A) in one batch: one round trip instead of one per document.
export const initializeYear = async (
  year: number,
  opts: { color?: string; starterCourse?: string } = {}
): Promise<InitYearResult> => {
  try {
    const base = userBase();
    const yearDoc = doc(db, `${base}/years`, year.toString());
    const yearSnapshot = await getDoc(yearDoc);

    if (yearSnapshot.exists()) {
      return "exists";
    }

    const batch = writeBatch(db);
    batch.set(yearDoc, { year, color: opts.color ?? randomYearColor() });
    for (const name of SEMESTER_NAMES) {
      batch.set(doc(db, `${base}/years/${year}/semesters`, name), {
        name,
        color: SEMESTER_DEFAULT_COLORS[name],
      });
    }
    if (opts.starterCourse && isValidName(opts.starterCourse)) {
      batch.set(doc(db, `${base}/years/${year}/semesters/${SEMESTER_NAMES[0]}/courses`, opts.starterCourse), {
        tasks: [],
      });
    }
    await batch.commit();
    return "created";
  } catch (error) {
    console.error(`Error initializing year ${year}:`, error);
    return "failed";
  }
};

export const semesterDefaultColor = (name: string): string | undefined => SEMESTER_DEFAULT_COLORS[name];
export const pickYearColor = randomYearColor;

// True only when the server itself says the account has no years. A
// failed load and an empty offline cache also look like "no years", and
// must not trigger first-run setup. Throws when the server can't be reached.
export const hasNoYearsOnServer = async (): Promise<boolean> => {
  const snap = await getDocsFromServer(query(collection(db, `${userBase()}/years`), limit(1)));
  return snap.empty;
};

export const getAllYearsAndSemesters = async (): Promise<
  Array<{
    year: number;
    color?: string;
    semesters: {
      name: string;
      key: string;
      color?: string;
      courses: { name: string; finalDate?: string; color?: string }[];
      links?: LinkedCourse[];
    }[];
  }>
> => {
  try {
    await auth.authStateReady();
    if (!auth.currentUser) return [];
    const base = userBase();
    const yearsCollection = collection(db, `${base}/years`);
    const snapshot = await getDocs(yearsCollection);

    const yearsData = await Promise.all(
      snapshot.docs.map(async (yearDoc) => {
        const yearData = yearDoc.data();

        const semestersCollection = collection(db, `${base}/years/${yearDoc.id}/semesters`);
        const semestersSnapshot = await getDocs(semestersCollection);

        const semesters = await Promise.all(
          semestersSnapshot.docs.map(async (semesterDoc) => {
            const semesterData = semesterDoc.data();

            const coursesCollection = collection(
              db,
              `${base}/years/${yearDoc.id}/semesters/${semesterDoc.id}/courses`
            );
            const coursesSnapshot = await getDocs(coursesCollection);

            const allDocs = coursesSnapshot.docs.map((d) => ({
              id: d.id,
              data: d.data(),
            }));
            // Links to courses in other semesters are listed on their own;
            // resolved against the whole tree once it's loaded.
            const links: LinkedCourse[] = [];
            const courseDocs = allDocs.filter((c) => {
              const l = c.data?.linkOf;
              if (!l || typeof l.year !== "number" || typeof l.semester !== "string") return true;
              const link: LinkedCourse = { name: c.id, year: l.year, semester: l.semester };
              if (typeof c.data.finalDate === "string") link.finalDate = c.data.finalDate;
              if (c.data.finalDone === true) link.finalDone = true;
              links.push(link);
              return false;
            });
            const courseNames = courseDocs.map((c) => c.id);
            const order: string[] = Array.isArray(semesterData.courseOrder)
              ? (semesterData.courseOrder as string[])
              : [];
            const known = new Set(courseNames);
            const ordered = [
              ...order.filter((n) => known.has(n)),
              ...courseNames.filter((n) => !order.includes(n)).sort(),
            ];
            const dataByName = new Map(courseDocs.map((c) => [c.id, c.data]));
            const courses = ordered.map((name) => {
              const d = dataByName.get(name);
              return {
                name,
                finalDate: typeof d?.finalDate === "string" ? d.finalDate : undefined,
                color: typeof d?.color === "string" ? d.color : undefined,
              };
            });

            return {
              name: semesterData.name || `Semester ${semesterDoc.id}`,
              key: semesterDoc.id,
              color: typeof semesterData.color === "string" ? semesterData.color : undefined,
              courses,
              links,
            };
          })
        );

        return {
          year: yearData.year,
          color: typeof yearData.color === "string" ? yearData.color : undefined,
          semesters,
        };
      })
    );

    // A link whose original was renamed or deleted points at nothing: hide
    // it. One that resolves takes the original's color; its final date is
    // its own.
    for (const y of yearsData) {
      for (const s of y.semesters) {
        s.links = s.links
          .map((l): LinkedCourse | null => {
            const src = yearsData
              .find((yy) => yy.year === l.year)
              ?.semesters.find((ss) => ss.key === l.semester)
              ?.courses.find((c) => c.name === l.name);
            if (!src) return null;
            return src.color ? { ...l, color: src.color } : l;
          })
          .filter((l): l is LinkedCourse => l !== null);
      }
    }

    return yearsData;
  } catch (error) {
    // Thrown, not turned into [], so a failed load isn't mistaken for an
    // account with no years (which would show a blank page).
    console.error("Error fetching years and semesters:", error);
    throw error;
  }
};

export const addCourse = async (
  year: number,
  semester: string,
  course: string
): Promise<boolean> => {
  try {
    if (!isValidName(course)) {
      console.error(`Invalid course name: "${course}"`);
      return false;
    }
    course = course.trim();
    const base = userBase();
    const semesterDoc = doc(db, `${base}/years/${year}/semesters/${semester}`);
    const semesterSnapshot = await getDoc(semesterDoc);

    if (!semesterSnapshot.exists()) {
      console.error(`Semester "${semester}" does not exist in year ${year}.`);
      return false;
    }

    const coursesCollection = collection(db, `${base}/years/${year}/semesters/${semester}/courses`);
    const courseDoc = doc(coursesCollection, course);
    // Only ever create. Re-importing a calendar (or adding a name that's
    // already there) used to overwrite the doc and wipe the course's links,
    // notes, exam table, grade sheet, colour and final date.
    // A link to another semester's course is replaced: a real course of
    // that name takes its place.
    const existing = await getDoc(courseDoc);
    if (existing.exists() && !existing.data?.()?.linkOf) return true;
    await setDoc(courseDoc, { tasks: [] });
    return true;
  } catch (error) {
    console.error(`Error adding course: ${error}`);
    return false;
  }
};

export type LinkCourseResult = "linked" | "taken" | "failed";

// Shows a course in another semester without copying it: the target gets a
// course doc that only points back at the original. Refuses when the target
// already has a course (or link) of that name.
export const linkCourse = async (
  from: { year: number; semester: string },
  course: string,
  to: { year: number; semester: string },
  // Restoring a removed link (Undo) brings its exam date back with it.
  exam?: { finalDate?: string; finalDone?: boolean }
): Promise<LinkCourseResult> => {
  try {
    const base = userBase();
    const target = doc(db, `${base}/years/${to.year}/semesters/${to.semester}/courses`, course);
    if ((await getDoc(target)).exists()) return "taken";
    await setDoc(target, {
      linkOf: { year: from.year, semester: from.semester },
      ...(exam?.finalDate ? { finalDate: exam.finalDate } : {}),
      ...(exam?.finalDate && exam.finalDone ? { finalDone: true } : {}),
    });
    return "linked";
  } catch (error) {
    console.error(`Error linking course: ${error}`);
    return "failed";
  }
};

// Saves a linked course's own exam in the semester it's linked into: its
// date (null clears it) and whether it's done. Touches only the link,
// never the original.
export const setLinkFinal = async (
  year: number,
  semester: string,
  course: string,
  patch: { finalDate?: string | null; finalDone?: boolean }
): Promise<boolean> => {
  try {
    const ref = doc(db, `${userBase()}/years/${year}/semesters/${semester}/courses`, course);
    await updateDoc(ref, patch);
    return true;
  } catch (error) {
    console.error(`Error saving linked course exam date: ${error}`);
    return false;
  }
};

// Removes a link. Only ever deletes a doc that is a link, never a course.
export const unlinkCourse = async (
  year: number,
  semester: string,
  course: string
): Promise<boolean> => {
  try {
    const ref = doc(db, `${userBase()}/years/${year}/semesters/${semester}/courses`, course);
    const snap = await getDoc(ref);
    if (!snap.exists()) return true;
    if (!snap.data()?.linkOf) return false;
    await deleteDoc(ref);
    return true;
  } catch (error) {
    console.error(`Error removing linked course: ${error}`);
    return false;
  }
};

export const renameCourse = async (
  year: number,
  semester: string,
  oldName: string,
  newName: string
): Promise<boolean> => {
  try {
    if (!isValidName(newName)) {
      console.error(`Invalid course name: "${newName}"`);
      return false;
    }
    newName = newName.trim();
    const base = userBase();
    const coursesCollection = collection(db, `${base}/years/${year}/semesters/${semester}/courses`);
    const oldCourseDoc = doc(coursesCollection, oldName);
    const oldCourseSnapshot = await getDoc(oldCourseDoc);

    if (!oldCourseSnapshot.exists()) {
      console.error(`Course "${oldName}" does not exist.`);
      return false;
    }

    const newCourseDoc = doc(coursesCollection, newName);
    const newCourseSnapshot = await getDoc(newCourseDoc);

    if (newCourseSnapshot.exists()) {
      console.error(`Course "${newName}" already exists.`);
      return false;
    }

    const courseData = oldCourseSnapshot.data();
    await setDoc(newCourseDoc, courseData);

    const oldTasksCollection = collection(db, `${base}/years/${year}/semesters/${semester}/courses/${oldName}/tasks`);
    const oldTasksSnapshot = await getDocs(oldTasksCollection);

    for (const task of oldTasksSnapshot.docs) {
      const newTaskDoc = doc(db, `${base}/years/${year}/semesters/${semester}/courses/${newName}/tasks`, task.id);
      await setDoc(newTaskDoc, task.data());
    }

    // Delete old task docs so the orphan subcollection isn't left behind.
    for (let i = 0; i < oldTasksSnapshot.docs.length; i += 450) {
      const batch = writeBatch(db);
      for (const t of oldTasksSnapshot.docs.slice(i, i + 450)) {
        batch.delete(doc(db, `${base}/years/${year}/semesters/${semester}/courses/${oldName}/tasks/${t.id}`));
      }
      await batch.commit();
    }

    await deleteDoc(oldCourseDoc);
    return true;
  } catch (error) {
    console.error(`Error renaming course: ${error}`);
    return false;
  }
};

export const deleteCourse = async (year: number, semester: string, course: string): Promise<boolean> => {
  try {
    const base = userBase();
    const coursePath = `${base}/years/${year}/semesters/${semester}/courses/${course}`;
    const courseDoc = doc(db, coursePath);
    const courseSnapshot = await getDoc(courseDoc);

    if (!courseSnapshot.exists()) {
      console.error(`Course "${course}" does not exist.`);
      return false;
    }

    // Cascade-delete tasks subcollection (Firestore does not auto-cascade).
    const tasksSnap = await getDocs(collection(db, `${coursePath}/tasks`));
    const taskDocs = tasksSnap.docs;
    for (let i = 0; i < taskDocs.length; i += 450) {
      const batch = writeBatch(db);
      for (const t of taskDocs.slice(i, i + 450)) {
        batch.delete(doc(db, `${coursePath}/tasks/${t.id}`));
      }
      await batch.commit();
    }

    await deleteDoc(courseDoc);
    return true;
  } catch (error) {
    console.error(`Error deleting course: ${error}`);
    return false;
  }
};

import { FINAL_TASK_ID } from "../services/homework";

export const setCourseFinalDate = async (
  year: number,
  semester: string,
  course: string,
  date: string | null
): Promise<boolean> => {
  try {
    const base = userBase();
    const courseRef = doc(db, `${base}/years/${year}/semesters/${semester}/courses/${course}`);
    const finalTaskRef = doc(
      db,
      `${base}/years/${year}/semesters/${semester}/courses/${course}/tasks/${FINAL_TASK_ID}`
    );

    await updateDoc(courseRef, { finalDate: date ?? null });

    if (date) {
      const existing = await getDoc(finalTaskRef);
      if (existing.exists()) {
        // Only move the date: keep the task's status, name and times.
        await updateDoc(finalTaskRef, { dueDate: date });
      } else {
        const courseTitle = course.replace(/\b\w/g, (c) => c.toUpperCase());
        await setDoc(finalTaskRef, {
          name: `Final Exam – ${courseTitle}`,
          dueDate: date,
          status: "PENDING",
          isFinal: true,
          startTime: "07:00",
          endTime: "23:00",
        });
      }
    } else {
      const snap = await getDoc(finalTaskRef);
      if (snap.exists()) {
        await deleteDoc(finalTaskRef);
      }
    }
    return true;
  } catch (error) {
    console.error("Error setting course final date:", error);
    return false;
  }
};

export const setYearColor = async (year: number, color: string | null): Promise<boolean> => {
  try {
    const base = userBase();
    const yearDoc = doc(db, `${base}/years`, year.toString());
    await updateDoc(yearDoc, { color: color ?? null });
    return true;
  } catch (error) {
    console.error("Error setting year color:", error);
    return false;
  }
};

export const setSemesterColor = async (
  year: number,
  semester: string,
  color: string | null
): Promise<boolean> => {
  try {
    const base = userBase();
    const semDoc = doc(db, `${base}/years/${year}/semesters/${semester}`);
    await updateDoc(semDoc, { color: color ?? null });
    return true;
  } catch (error) {
    console.error("Error setting semester color:", error);
    return false;
  }
};

export const setCourseColor = async (
  year: number,
  semester: string,
  course: string,
  color: string | null
): Promise<boolean> => {
  try {
    const base = userBase();
    const courseDoc = doc(
      db,
      `${base}/years/${year}/semesters/${semester}/courses/${course}`
    );
    await updateDoc(courseDoc, { color: color ?? null });
    return true;
  } catch (error) {
    console.error("Error setting course color:", error);
    return false;
  }
};

export const setCourseOrder = async (
  year: number,
  semester: string,
  order: string[]
): Promise<boolean> => {
  try {
    const base = userBase();
    const semesterDoc = doc(db, `${base}/years/${year}/semesters/${semester}`);
    await updateDoc(semesterDoc, { courseOrder: order });
    return true;
  } catch (error) {
    console.error("Error saving course order:", error);
    return false;
  }
};

export const deleteYear = async (year: number): Promise<boolean> => {
  try {
    const base = userBase();
    const yearPath = `${base}/years/${year}`;
    const yearDoc = doc(db, `${base}/years`, year.toString());
    const yearSnapshot = await getDoc(yearDoc);

    if (!yearSnapshot.exists()) {
      console.error(`Year "${year}" does not exist.`);
      return false;
    }

    // Cascade: tasks → courses → semesters → year. Batched (<=500 ops/batch).
    let batch = writeBatch(db);
    let ops = 0;
    const flushIfNeeded = async () => {
      if (ops >= 450) {
        await batch.commit();
        batch = writeBatch(db);
        ops = 0;
      }
    };

    const semestersSnap = await getDocs(collection(db, `${yearPath}/semesters`));
    for (const semDoc of semestersSnap.docs) {
      const semPath = `${yearPath}/semesters/${semDoc.id}`;
      const coursesSnap = await getDocs(collection(db, `${semPath}/courses`));
      for (const courseDoc of coursesSnap.docs) {
        const coursePath = `${semPath}/courses/${courseDoc.id}`;
        const tasksSnap = await getDocs(collection(db, `${coursePath}/tasks`));
        for (const taskDoc of tasksSnap.docs) {
          batch.delete(doc(db, `${coursePath}/tasks/${taskDoc.id}`));
          ops++;
          await flushIfNeeded();
        }
        batch.delete(doc(db, coursePath));
        ops++;
        await flushIfNeeded();
      }
      batch.delete(doc(db, semPath));
      ops++;
      await flushIfNeeded();
    }
    batch.delete(yearDoc);
    ops++;
    await batch.commit();
    return true;
  } catch (error) {
    console.error(`Error deleting year: ${error}`);
    return false;
  }
};
