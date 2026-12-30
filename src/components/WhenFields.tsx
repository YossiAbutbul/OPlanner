import React from "react";
import { Calendar } from "lucide-react";
import DatePicker from "./DatePicker";
import FieldLabel, { fieldProps } from "./FieldLabel";
import Reveal from "./Reveal";
import TimePicker from "./TimePicker";
import { addMinutes, currentSlot, fmtFullDate } from "../utility/dayCalendar";

interface Props {
  // Names the fields: `${id}-date`, `${id}-end`.
  id: string;
  dateError?: string;
  endError?: string;
  date: string; // YYYY-MM-DD, or "" for none
  onDateChange: (v: string) => void;
  allDay: boolean;
  onAllDayChange: (v: boolean) => void;
  startTime: string;
  onStartTimeChange: (v: string) => void;
  endTime: string;
  onEndTimeChange: (v: string) => void;
}

// When something happens: its date, and its hours unless it takes all day.
// Shared by the task and time block forms.
const WhenFields: React.FC<Props> = ({
  id, dateError, endError, date, onDateChange, allDay, onAllDayChange, startTime, onStartTimeChange, endTime, onEndTimeChange,
}) => (
  <>
    <div className="modal-date-row">
      <div>
        <FieldLabel htmlFor={`${id}-date`} error={dateError}>Date</FieldLabel>
        <DatePicker value={date || null} onChange={(v) => onDateChange(v ?? "")} block>
          {(open) => (
            <button
              {...fieldProps(`${id}-date`, dateError)}
              type="button"
              className="hw-date-trigger"
              onClick={open}
            >
              <Calendar size={16} aria-hidden="true" />
              <span className={date ? "" : "hw-date-trigger-empty"}>{date ? fmtFullDate(date) : "Select date"}</span>
            </button>
          )}
        </DatePicker>
      </div>
      <label className="tb-allday">
        <input
          type="checkbox"
          checked={allDay}
          onChange={(e) => {
            const on = e.target.checked;
            const slot = on ? { start: "07:00", end: "23:00" } : currentSlot();
            onAllDayChange(on);
            onStartTimeChange(slot.start);
            onEndTimeChange(slot.end);
          }}
        />
        <span>All day</span>
      </label>
    </div>
    {/* All day has no hours to pick. */}
    <Reveal show={!allDay}>
      <div className="hw-time-row">
        <div className="hw-time-col">
          <TimePicker
            label="Start with"
            value={startTime}
            onChange={(v) => {
              onStartTimeChange(v);
              // Keep the end after the start.
              if (v && (!endTime || endTime <= v)) onEndTimeChange(addMinutes(v, 30));
            }}
            step={15}
          />
        </div>
        <div className="hw-time-col">
          <TimePicker
            id={`${id}-end`}
            error={endError}
            label="End with"
            value={endTime}
            onChange={onEndTimeChange}
            step={15}
            showDurationFrom={startTime || undefined}
            // Hides anything up to this, so the shortest is 15 minutes.
            minTime={startTime ? addMinutes(startTime, 14) : undefined}
          />
        </div>
      </div>
    </Reveal>
  </>
);

export default WhenFields;
