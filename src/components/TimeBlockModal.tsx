import React, { useEffect, useState } from "react";
import EditorModal from "./EditorModal";
import FieldLabel, { fieldProps } from "./FieldLabel";
import { useFieldErrors } from "../hooks/useFieldErrors";
import WhenFields from "./WhenFields";
import { TimeBlock } from "../context/TimeBlockContext";
import { blockCourseName, currentSlot, isAllDay } from "../utility/dayCalendar";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSave: (block: TimeBlock) => Promise<void> | void;
  onDelete?: (id: string) => Promise<void> | void;
  initial?: Partial<TimeBlock> | null;
  /** Show course dropdown with these options. */
  availableCourses?: string[];
  /** When dropdown isn't shown, bind block to this course. */
  defaultCourse?: string;
}

const NO_COURSE = "__none__";

const DEFAULT_BLOCK_COLOR = "#7c4dff";

const TimeBlockModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onSave,
  onDelete,
  initial,
  availableCourses,
  defaultCourse,
}) => {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [color, setColor] = useState(DEFAULT_BLOCK_COLOR);
  const [notes, setNotes] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [courseChoice, setCourseChoice] = useState<string>(NO_COURSE);

  useEffect(() => {
    if (!isOpen) return;
    const slot = currentSlot();

    setTitle(initial?.title ?? "");
    setDate(initial?.date ?? "");
    const initStart = initial?.startTime ?? slot.start;
    const initEnd = initial?.endTime ?? slot.end;
    const isAll = isAllDay(initStart, initEnd);
    setAllDay(isAll);
    setStartTime(isAll ? slot.start : initStart);
    setEndTime(isAll ? slot.end : initEnd);
    setColor(initial?.color ?? DEFAULT_BLOCK_COLOR);
    setNotes(initial?.notes ?? "");
    setCourseChoice(blockCourseName(initial?.courseId) ?? defaultCourse ?? NO_COURSE);
  }, [isOpen, initial, defaultCourse]);

  const { errorOf, check } = useFieldErrors(
    {
      "tb-title": !title.trim() && "Enter a title",
      "tb-date": !date && "Pick a date",
      "tb-end": !allDay && !(startTime && startTime < endTime) && "Must be after start",
    },
    isOpen
  );

  const handleSave = async () => {
    if (!check()) return;
    // An unchanged course keeps its stored link as is: an imported block's
    // "year|semester|course" pins the term, and the name alone would lose it.
    const keepLink =
      initial?.courseId && courseChoice === blockCourseName(initial.courseId) ? initial.courseId : undefined;
    const resolvedCourse =
      keepLink ?? (availableCourses ? courseChoice : (defaultCourse ?? initial?.courseId));
    await onSave({
      id: initial?.id ?? "",
      title: title.trim(),
      date,
      startTime: allDay ? "07:00" : startTime,
      endTime: allDay ? "23:00" : endTime,
      color,
      notes: notes.trim() || undefined,
      courseId: resolvedCourse && resolvedCourse !== NO_COURSE ? resolvedCourse : undefined,
    });
    onClose();
  };

  const id = initial?.id;

  return (
    <EditorModal
      isOpen={isOpen}
      onClose={onClose}
      noun="time block"
      isEdit={!!id}
      itemName={title}
      onSave={() => void handleSave()}
      onDelete={id && onDelete ? () => onDelete(id) : undefined}
      color={color}
      onColorChange={setColor}
      notes={notes}
      onNotesChange={setNotes}
    >
      <FieldLabel htmlFor="tb-title" error={errorOf("tb-title")}>Title</FieldLabel>
      <input
        {...fieldProps("tb-title", errorOf("tb-title"))}
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="e.g. Study session"
        autoFocus
        autoComplete="off"
      />
      <WhenFields
        id="tb"
        dateError={errorOf("tb-date")}
        endError={errorOf("tb-end")}
        date={date}
        onDateChange={setDate}
        allDay={allDay}
        onAllDayChange={setAllDay}
        startTime={startTime}
        onStartTimeChange={setStartTime}
        endTime={endTime}
        onEndTimeChange={setEndTime}
      />
      {availableCourses !== undefined && (
        <div className="modal-field">
          <label htmlFor="tb-course">Course</label>
          <select
            id="tb-course"
            value={courseChoice}
            onChange={(e) => setCourseChoice(e.target.value)}
          >
            <option value={NO_COURSE}>No course</option>
            {availableCourses.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      )}
    </EditorModal>
  );
};

export default TimeBlockModal;
