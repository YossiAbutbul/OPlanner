// Same rule as isLecture in src/utility/lectures.ts (the server build doesn't
// include src): a task marked as a lecture, or one an older calendar import
// made, recognised by its id.
const IMPORTED_LECTURE_ID = /^imp_\d{4}-\d{2}-\d{2}_\d{4}_[a-z0-9]+$/;

export const isLectureDoc = (id: string, kind: unknown): boolean =>
  typeof kind === "string" ? kind === "lecture" : IMPORTED_LECTURE_ID.test(id);
