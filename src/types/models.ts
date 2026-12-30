import type React from "react";

// One task / homework / final-exam entry. Stored at
// users/{uid}/years/{year}/semesters/{semester}/courses/{course}/tasks/{id}
export interface HomeworkEntry {
  id: string;
  name: string;
  dueDate: string;        // YYYY-MM-DD
  status: string;         // "PENDING" | "DONE" | ...
  year: number;
  semester: string;
  course: string;
  ignoreOverdue?: boolean;
  startTime?: string;     // HH:mm
  endTime?: string;       // HH:mm
  notes?: string;         // sanitized HTML
  color?: string;         // accent override
  // A study session the AI Assistant planned. Not shown anywhere; it keeps
  // the Assistant from treating its own plan as new work to plan for.
  study?: boolean;
  // A lecture to watch (see utility/lectures): dueDate is when it's given,
  // COMPLETED means watched. "task" marks an imported lecture the student
  // turned back into a plain task. Unset on ordinary tasks.
  kind?: "lecture" | "task";
  recordingUrl?: string;  // http(s) link to the recording; "" when cleared
  stoppedAt?: string;     // "42:10" or "1:05:00"; "" when cleared
}

// What the task editor saves on top of a task's own fields.
export type LectureFields = Pick<HomeworkEntry, "kind" | "recordingUrl" | "stoppedAt">;

// Generic time-blocked calendar event, not tied to a course.
// Stored at users/{uid}/timeBlocks/{id}
export interface TimeBlock {
  id: string;
  date: string;       // YYYY-MM-DD
  startTime: string;  // HH:mm
  endTime: string;    // HH:mm
  title: string;
  color?: string;
  courseId?: string;  // free-form ref e.g. "year|semester|course"
  notes?: string;
}

// Upcoming/overdue homework notification rendered in the sidebar.
export interface Notification {
  id: string;
  message: string;
  style: React.CSSProperties;
}

// One named link on a course (Moodle, Zoom, Drive folder, ...).
export interface CourseLink {
  id: string;     // crypto.randomUUID()
  label: string;
  url: string;    // http(s) only — validated before save
}

// One column in the exams table — represents a single exam question.
export interface ExamColumn {
  id: string;     // crypto.randomUUID()
  label: string;  // e.g. "Q1"
}

// One row in the exams table — represents a single exam paper.
export interface ExamRow {
  id: string;                       // crypto.randomUUID()
  label: string;                    // e.g. "2022b moed 87"
  checks: Record<string, boolean>;  // keyed by ExamColumn id — questions done
  url?: string;                     // optional link to the exam
  solutionUrl?: string;             // optional link to the solution
}

// One graded item in a course: an assignment, a quiz, the final. `weight` is
// its share of the course grade in percent; `score` is absent until it comes
// back marked.
export interface GradeItem {
  id: string;      // crypto.randomUUID()
  label: string;   // e.g. "ממן 11"
  weight: number;  // 0–100
  score?: number;  // 0–100
  // Added by the student with "Add item" rather than taken from the import.
  // Kept through every sync with the calendar, even while still blank.
  manual?: boolean;
  // The exam row normally takes whatever weight the other rows leave (see
  // withAutoExam); true once the student typed its weight themselves.
  fixedWeight?: boolean;
}

// Per-course exam tracker: a checkbox grid of exams (rows) × questions
// (columns). Both axes' labels are user-editable.
export interface ExamTable {
  columns: ExamColumn[];
  rows: ExamRow[];
}

// Course-page metadata stored directly on the course doc at
// users/{uid}/years/{year}/semesters/{semester}/courses/{course}.
// All fields optional — legacy course docs have none of them.
export interface CourseMeta {
  links?: CourseLink[];     // ordered; max 20 (also enforced in firestore.rules)
  courseNotes?: string;     // sanitized HTML, <=50000 chars
  examTable?: ExamTable;    // exams × questions checkbox grid
  gradeItems?: GradeItem[]; // weighted grade sheet; max 40
  // Imported assignments the student removed from the sheet, by the key in
  // utility/gradeSheet. Without this the next visit adds them straight back.
  gradeSkips?: string[];    // max 100
  credits?: number;         // how much this course counts toward the GPA
  // The most the assignments can add to the grade, in percent: the best
  // marks count until it's reached ("assignments count up to 12%"). Unset:
  // every assignment counts.
  gradeCap?: number;
  // Where the course's recordings live, for lectures with no link of their own.
  recordingsUrl?: string;
}

// Course-level metadata returned by getAllYearsAndSemesters().
export interface CourseInfo {
  name: string;
  finalDate?: string;
  color?: string;
}

// A course shown in a semester it doesn't belong to: a pointer to the
// original, which keeps all the data. Stored as a course doc holding only
// `linkOf: { year, semester }` (semester key), under the same course name.
export interface LinkedCourse {
  name: string;
  year: number;      // where the original lives
  semester: string;  // its semester key
  color?: string;    // the original's, mirrored when the tree loads
  // This semester's own exam date for the course (a retake or a later
  // sitting), stored on the link. Separate from the original's final.
  finalDate?: string;
  // That sitting is over. Reset whenever the date changes.
  finalDone?: boolean;
}

export interface SemesterInfo {
  name: string;
  key: string;
  color?: string;
  courses: CourseInfo[];
  // Courses from other semesters shown here too. Kept apart from `courses`
  // so stats, grades, reminders and task pickers never count or write to
  // them twice.
  links?: LinkedCourse[];
}

export interface YearTreeData {
  year: number;
  color?: string;
  semesters: SemesterInfo[];
}

// Active selection across the top-level tree.
export interface CourseTab {
  year: number;
  semester: string;
  course: string;
}
