import React, { useState } from "react";
import { CalendarDays } from "lucide-react";
import Modal from "./Modal";
import DatePicker from "./DatePicker";
import FieldLabel, { fieldProps } from "./FieldLabel";
import Reveal from "./Reveal";
import { useFieldErrors } from "../hooks/useFieldErrors";
import { Stepper } from "./ExamSetupModal";
import { isValidLinkUrl } from "../services/courseMeta";
import { MAX_LECTURES_AT_ONCE, planLectures, shortDate } from "../utility/lectures";
import { toIso } from "../utility/dayCalendar";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayOf = (iso: string) => new Date(`${iso}T00:00:00`).getDay();

interface Props {
  onClose: () => void;
  // The number the first new lecture gets.
  startNumber: number;
  recordingsUrl?: string;
  onCreate: (plan: ReturnType<typeof planLectures>, recordingsUrl: string) => void;
}

// A term's lectures in one go: how many, from when, on which days.
const LectureSetupModal: React.FC<Props> = ({ onClose, startNumber, recordingsUrl = "", onCreate }) => {
  const [count, setCount] = useState(13);
  const [firstDate, setFirstDate] = useState(() => toIso(new Date()));
  // null follows the first date's own day, until the student picks days.
  const [picked, setPicked] = useState<number[] | null>(null);
  const [watched, setWatched] = useState(0);
  const [url, setUrl] = useState(recordingsUrl);

  const weekdays = picked ?? [dayOf(firstDate)];
  const draft = planLectures({ count, firstDate, weekdays, startNumber, watched: 0 });
  // Only lectures already given can have been watched.
  const today = toIso(new Date());
  const given = draft.filter((l) => l.dueDate < today).length;
  const seen = Math.min(watched, given);
  const plan = draft.map((l, i) => (i < seen ? { ...l, status: "COMPLETED" } : l));
  const { errorOf, show, check } = useFieldErrors({
    "lec-url": !!url.trim() && !isValidLinkUrl(url.trim()) && "Start with https://",
  });

  const toggleDay = (d: number) => {
    const next = weekdays.includes(d) ? weekdays.filter((x) => x !== d) : [...weekdays, d];
    if (next.length) setPicked(next);
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Add lectures"
      footer={
        <>
          <button type="button" className="app-modal-btn-cancel" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="app-modal-btn-primary"
            disabled={!plan.length}
            onClick={() => check() && onCreate(plan, url.trim())}
          >
            Add {plan.length} {plan.length === 1 ? "lecture" : "lectures"}
          </button>
        </>
      }
    >
      <div className="modal-date-row">
        <div>
          <label htmlFor="lec-count">How many</label>
          <Stepper id="lec-count" value={count} min={1} max={MAX_LECTURES_AT_ONCE} onChange={setCount} />
        </div>
        <div>
          <label>First one</label>
          <DatePicker value={firstDate} onChange={(v) => { if (v) setFirstDate(v); }} block>
            {(open) => (
              <button type="button" className="hw-date-trigger" onClick={open}>
                <CalendarDays size={16} aria-hidden="true" />
                <span>{DAYS[dayOf(firstDate)]}, {shortDate(firstDate)}</span>
              </button>
            )}
          </DatePicker>
        </div>
      </div>
      <div className="modal-field">
        <label id="lec-days">Every</label>
        <div className="lec-days" role="group" aria-labelledby="lec-days">
          {DAYS.map((d, i) => (
            <button key={d} type="button" aria-pressed={weekdays.includes(i)} onClick={() => toggleDay(i)}>
              {d}
            </button>
          ))}
        </div>
        {plan.length > 0 && (
          <p className="lec-hint">
            {plan[0].name}{plan.length > 1 && ` to ${startNumber + plan.length - 1}`}
            {" · "}{shortDate(plan[0].dueDate)}
            {plan.length > 1 && ` to ${shortDate(plan[plan.length - 1].dueDate)}`}
          </p>
        )}
      </div>
      <Reveal show={given > 0}>
        <div className="modal-field">
          <label htmlFor="lec-watched">Already watched, of the {given} given so far</label>
          <Stepper id="lec-watched" value={seen} min={0} max={given} onChange={setWatched} />
        </div>
      </Reveal>
      {/* Once the course has a link, it's changed from the Lectures tab. */}
      {!recordingsUrl && (
        <div className="modal-field">
          <FieldLabel htmlFor="lec-url" error={errorOf("lec-url")}>Recordings link (optional)</FieldLabel>
          <input
            {...fieldProps("lec-url", errorOf("lec-url"))}
            onBlur={() => show("lec-url")}
            type="text"
            inputMode="url"
            value={url}
            maxLength={2000}
            placeholder="https://…"
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
      )}
    </Modal>
  );
};

export default LectureSetupModal;
