import { collection, doc, getDocFromServer, getDocsFromServer, Timestamp, type DocumentData } from "firebase/firestore";
import { db, requireUid } from "../firebase";

// Settings > Account > Export: everything the student entered, as one file.
// Read from the server, so a half-filled offline copy can't pass for all of it.

type Entry = Record<string, unknown>;

const list = async (path: string) => (await getDocsFromServer(collection(db, path))).docs;

// Dates Firestore keeps in its own type, as plain text.
const plain = (data: DocumentData): Entry =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v instanceof Timestamp ? v.toDate().toISOString() : v]));

export const collectData = async (): Promise<Entry> => {
  const base = `users/${requireUid()}`;
  const [me, years, blocks] = await Promise.all([
    getDocFromServer(doc(db, base)),
    list(`${base}/years`),
    list(`${base}/timeBlocks`),
  ]);
  const courseOf = async (path: string, id: string, data: DocumentData): Promise<Entry> => ({
    ...plain(data),
    name: id,
    tasks: (await list(`${path}/${id}/tasks`)).map((t) => ({ ...plain(t.data()), id: t.id })),
  });
  const semesterOf = async (path: string, id: string, data: DocumentData): Promise<Entry> => {
    const courses = `${path}/${id}/courses`;
    return {
      ...plain(data),
      id,
      courses: await Promise.all((await list(courses)).map((c) => courseOf(courses, c.id, c.data()))),
    };
  };
  return {
    exportedAt: new Date().toISOString(),
    profile: plain(me.data() ?? {}),
    years: await Promise.all(
      years.map(async (y) => {
        const semesters = `${base}/years/${y.id}/semesters`;
        return {
          ...plain(y.data()),
          year: Number(y.id),
          semesters: await Promise.all((await list(semesters)).map((s) => semesterOf(semesters, s.id, s.data()))),
        };
      })
    ),
    schedule: blocks.map((b) => ({ ...plain(b.data()), id: b.id })),
  };
};

export const exportData = async (): Promise<void> => {
  let data: Entry;
  try {
    data = await collectData();
  } catch (e) {
    throw new Error(
      (e as { code?: string })?.code === "unavailable"
        ? "You're offline. Check your connection and try again."
        : "Couldn't export your data. Try again.",
      { cause: e }
    );
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `oplanner-${new Date().toLocaleDateString("en-CA")}.json`;
  a.click();
  // Once the browser has started saving it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
