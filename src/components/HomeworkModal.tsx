import React, { useState, useEffect, useRef } from "react";
import EditorModal from "./EditorModal";
import FieldLabel, { fieldProps } from "./FieldLabel";
import { useFieldErrors } from "../hooks/useFieldErrors";
import Reveal from "./Reveal";
import { useHomework } from "../context/HomeworkContext";
import { useToast } from "../context/ToastContext";
import WhenFields from "./WhenFields";
import CustomSelect from "./CustomSelect";
import "../css/Lectures.css";
import { celebrateTaskDone } from "../utility/celebrate";
import { useCourseMeta } from "../hooks/useCourseMeta";
import { isValidLinkUrl } from "../services/courseMeta";
import { FINAL_TASK_ID } from "../services/homework";
import { currentSlot, isAllDay } from "../utility/dayCalendar";
import { isLecture, parseStoppedAt } from "../utility/lectures";
import type { LectureFields } from "../types/models";

interface HomeworkModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    id: string | null,
    name: string,
    dueDate: string,
    status: string,
    year: number,
    semester: string,
    course: string,
    ignoreOverdue?: boolean,
    startTime?: string,
    endTime?: string,
    notes?: string,
    color?: string,
    lecture?: LectureFields
  ) => void;
  editHomework?: LectureFields & {
    id: string;
    name: string;
    dueDate: string;
    status: string;
    year: number;
    semester: string;
    course: string;
    ignoreOverdue?: boolean;
    startTime?: string;
    endTime?: string;
    notes?: string;
    color?: string;
  } | null;
  selectedCourseData: {
    year: number;
    semester: string;
    course?: string;
  } | null;
  prefilledDueDate?: string | null;
  // Start a new entry as a lecture with this name.
  prefilledLecture?: string | null;
  prefilledStartTime?: string | null;
  prefilledEndTime?: string | null;
  isLoading: boolean;
  availableCourses?: string[];
  // Replaces the built-in delete, for callers that also keep their own list
  // of tasks in step. Every edited task can be deleted either way.
  onDelete?: () => void | Promise<void>;
  // Shown above the fields, e.g. "From 2027 · Semester A".
  note?: string | null;
}

const REMINDERS_COURSE = "reminders";

// Older tasks have no times at all, which also means all day. With only one of
// the two, that one is still shown.
const takesAllDay = (start?: string, end?: string): boolean => !start === !end && isAllDay(start, end);

const HomeworkModal: React.FC<HomeworkModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editHomework,
  selectedCourseData,
  prefilledDueDate,
  prefilledLecture,
  prefilledStartTime,
  prefilledEndTime,
  isLoading,
  availableCourses,
  onDelete,
  note,
}) => {
  const [name, setName] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [status, setStatus] = useState("PENDING");
  const [courseChoice, setCourseChoice] = useState(REMINDERS_COURSE);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [notes, setNotes] = useState("");
  const [color, setColor] = useState<string>("");
  const [kind, setKind] = useState<"task" | "lecture">("task");
  const [recordingUrl, setRecordingUrl] = useState("");
  const [stoppedAt, setStoppedAt] = useState("");
  const { removeHomework } = useHomework();
  const toast = useToast();

  const deleteTask = editHomework
    ? onDelete ??
      (async () => {
        const t = editHomework;
        try {
          await removeHomework(t.id, t.year, t.semester, t.course);
        } catch (e) {
          toast.error(`Couldn't delete “${t.name}”`, {
            description: "The task is still on your list.",
          });
          throw e;
        }
        toast.success(`Deleted “${t.name}”`, {
          description: `Removed from ${t.course}.`,
        });
      })
    : undefined;

  useEffect(() => {
    if (editHomework) {
      setName(editHomework.name);
      setDueDate(editHomework.dueDate);
      setStatus(editHomework.status);
      setCourseChoice(editHomework.course || REMINDERS_COURSE);
      const initStart = editHomework.startTime || "";
      const initEnd = editHomework.endTime || "";
      const isAll = takesAllDay(initStart, initEnd);
      setAllDay(isAll);
      setStartTime(isAll ? "07:00" : initStart);
      setEndTime(isAll ? "23:00" : initEnd);
      setNotes(editHomework.notes || "");
      setColor(editHomework.color || "");
      setKind(isLecture(editHomework) ? "lecture" : "task");
      setRecordingUrl(editHomework.recordingUrl || "");
      setStoppedAt(editHomework.stoppedAt || "");
    } else {
      const slot = currentSlot();
      setName(prefilledLecture || "");
      setDueDate(prefilledDueDate || "");
      setStatus("PENDING");
      // Pre-select active course if provided, else fall back to reminders.
      setCourseChoice(selectedCourseData?.course || REMINDERS_COURSE);
      // A recording has no hour of its own.
      setStartTime(prefilledLecture ? "07:00" : prefilledStartTime || slot.start);
      setEndTime(prefilledLecture ? "23:00" : prefilledEndTime || slot.end);
      setAllDay(!!prefilledLecture);
      setNotes("");
      setColor("");
      setKind(prefilledLecture ? "lecture" : "task");
      setRecordingUrl("");
      setStoppedAt("");
    }
  }, [editHomework, prefilledDueDate, prefilledLecture, prefilledStartTime, prefilledEndTime, isOpen]);

  // A lecture belongs to a course, and the final exam is never one.
  const courseInUse = availableCourses !== undefined
    ? courseChoice
    : (editHomework ?? selectedCourseData)?.course ?? REMINDERS_COURSE;
  const canBeLecture = courseInUse !== REMINDERS_COURSE && editHomework?.id !== FINAL_TASK_ID;
  const lectureOn = canBeLecture && kind === "lecture";
  const cleanUrl = recordingUrl.trim();
  const cleanStop = parseStoppedAt(stoppedAt);
  const { errorOf, show, check } = useFieldErrors(
    {
      "homework-name": !name.trim() && "Enter a name",
      "homework-date": !dueDate && "Pick a date",
      "hw-stopped": lectureOn && status !== "COMPLETED" && cleanStop === null && "Like 42:10",
      "hw-recording": lectureOn && !!cleanUrl && !isValidLinkUrl(cleanUrl) && "Start with https://",
    },
    isOpen
  );

  const handleSave = () => {
    const courseData = editHomework || selectedCourseData;
    if (!courseData) return;
    const { year, semester } = courseData;
    const course = availableCourses !== undefined ? courseChoice : (courseData.course ?? "");
    if (!check()) return;

    const wasLecture = !!editHomework && isLecture(editHomework);
    const nextStop = status === "COMPLETED" ? "" : cleanStop ?? "";
    const lecture: LectureFields | undefined = lectureOn
      ? { kind: "lecture", recordingUrl: cleanUrl, stoppedAt: nextStop }
      : wasLecture
        ? { kind: "task" }
        : undefined;

    const nextStart = allDay ? "07:00" : (startTime || undefined);
    const nextEnd = allDay ? "23:00" : (endTime || undefined);

    // Saving an untouched task would rewrite it and replay the progress
    // animations for nothing, so just close.
    if (editHomework) {
      const e = editHomework;
      const wasAllDay = takesAllDay(e.startTime, e.endTime);
      const sameTimes = allDay
        ? wasAllDay
        : !wasAllDay && (e.startTime || undefined) === nextStart && (e.endTime || undefined) === nextEnd;
      if (
        e.name === name.trim() &&
        e.dueDate === dueDate &&
        e.status === status &&
        e.course === course &&
        sameTimes &&
        (e.notes || "") === notes &&
        (e.color || "") === color &&
        wasLecture === lectureOn &&
        (!lectureOn || ((e.recordingUrl || "") === cleanUrl && (e.stoppedAt || "") === nextStop))
      ) {
        onClose();
        return;
      }
    }

    // Fire confetti when this save transitions the task into COMPLETED —
    // either a brand-new task created already-done or an existing task
    // flipped from PENDING. Repeated saves while already COMPLETED don't
    // re-fire. Skipped under prefers-reduced-motion inside celebrate().
    const wasCompleted = editHomework?.status === "COMPLETED";
    if (status === "COMPLETED" && !wasCompleted) {
      celebrateTaskDone();
    }

    onSave(
      editHomework?.id || null,
      name.trim(),
      dueDate,
      status,
      year,
      semester,
      course,
      // A lecture is never overdue. Otherwise preserve; new tasks can go overdue.
      lectureOn || (wasLecture ? false : editHomework?.ignoreOverdue ?? false),
      nextStart,
      nextEnd,
      notes || undefined,
      color || undefined,
      lecture
    );
    setName("");
    setDueDate("");
    setStatus("PENDING");
    setStartTime("");
    setEndTime("");
    onClose();
  };

  // Mirror handleSave into a ref so the Enter-key effect below can call the
  // latest version without re-registering its keydown listener on every
  // render. Effect-bound to avoid mutating refs during render.
  const handleSaveRef = useRef(handleSave);
  useEffect(() => {
    handleSaveRef.current = handleSave;
  }, [handleSave]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        // The notes page is open: Enter belongs to it, not to Save.
        if (document.querySelector(".modal-notes-page")) return;
        const t = e.target as HTMLElement | null;
        if (t) {
          const tag = t.tagName;
          if (
            tag === "TEXTAREA" ||
            // Enter on a button presses that button.
            tag === "BUTTON" ||
            t.isContentEditable ||
            (tag === "INPUT" && (t as HTMLInputElement).type === "search") ||
            t.closest(".tp-popover")
          ) {
            return;
          }
        }
        e.preventDefault();
        handleSaveRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  // Resolve the task's course so the notes editor can offer its links via "@".
  const courseCtx = editHomework ?? selectedCourseData;
  const activeCourse =
    availableCourses !== undefined ? courseChoice : (courseCtx?.course ?? "");
  const courseTab =
    courseCtx && activeCourse && activeCourse !== REMINDERS_COURSE
      ? { year: courseCtx.year, semester: courseCtx.semester, course: activeCourse }
      : null;
  const { meta: courseMeta } = useCourseMeta(courseTab);

  return (
    <EditorModal
      isOpen={isOpen}
      onClose={onClose}
      noun={lectureOn ? "lecture" : "task"}
      isEdit={!!editHomework}
      itemName={name}
      canSave={!!(selectedCourseData || editHomework)}
      saving={isLoading}
      onSave={handleSave}
      onDelete={deleteTask}
      note={note}
      color={color}
      onColorChange={setColor}
      notes={notes}
      onNotesChange={setNotes}
      noteLinks={courseMeta.links}
    >
      <FieldLabel htmlFor="homework-name" error={errorOf("homework-name")}>Name</FieldLabel>
      <input
        {...fieldProps("homework-name", errorOf("homework-name"))}
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={lectureOn ? "Enter lecture name" : "Enter task name"}
        autoComplete="off"
        autoFocus
      />
      <WhenFields
        id="homework"
        dateError={errorOf("homework-date")}
        date={dueDate}
        onDateChange={setDueDate}
        allDay={allDay}
        onAllDayChange={setAllDay}
        startTime={startTime}
        onStartTimeChange={setStartTime}
        endTime={endTime}
        onEndTimeChange={setEndTime}
      />
      {availableCourses !== undefined && (
        <div className="modal-field">
          <label htmlFor="hw-course">Course</label>
          <CustomSelect
            id="hw-course"
            value={courseChoice}
            onChange={setCourseChoice}
            options={[
              { value: REMINDERS_COURSE, label: "No course" },
              ...availableCourses.map((c) => ({ value: c, label: c })),
            ]}
          />
        </div>
      )}
      {canBeLecture && (
        <div className="modal-field">
          <label htmlFor="hw-kind">Type</label>
          <CustomSelect
            id="hw-kind"
            value={kind}
            onChange={(v) => setKind(v === "lecture" ? "lecture" : "task")}
            options={[
              { value: "task", label: "Task" },
              { value: "lecture", label: "Lecture" },
            ]}
          />
        </div>
      )}
      {/* Alone, Status fills the row. */}
      <div className="modal-pair">
        <div>
          <label htmlFor="status">Status</label>
          <CustomSelect
            id="status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "PENDING", label: lectureOn ? "Not watched" : "Pending" },
              { value: "COMPLETED", label: lectureOn ? "Watched" : "Completed" },
            ]}
          />
        </div>
        <Reveal sideways show={lectureOn && status !== "COMPLETED"}>
          <FieldLabel htmlFor="hw-stopped" error={errorOf("hw-stopped")}>Stopped at</FieldLabel>
          <input
            {...fieldProps("hw-stopped", errorOf("hw-stopped"))}
            onBlur={() => show("hw-stopped")}
            type="text"
            value={stoppedAt}
            maxLength={9}
            placeholder="42:10"
            autoComplete="off"
            onChange={(e) => setStoppedAt(e.target.value)}
          />
        </Reveal>
      </div>
      <Reveal show={lectureOn}>
        <div className="modal-field">
          <FieldLabel htmlFor="hw-recording" error={errorOf("hw-recording")}>Recording link</FieldLabel>
          <input
            {...fieldProps("hw-recording", errorOf("hw-recording"))}
            onBlur={() => show("hw-recording")}
            type="text"
            inputMode="url"
            value={recordingUrl}
            maxLength={2000}
            placeholder="https://…"
            autoComplete="off"
            onChange={(e) => setRecordingUrl(e.target.value)}
          />
        </div>
      </Reveal>
    </EditorModal>
  );
};

export default HomeworkModal;
