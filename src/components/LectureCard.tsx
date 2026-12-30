import React, { useEffect, useMemo, useState } from "react";
import { Check, Ellipsis, Link2, Play } from "lucide-react";
import CustomSelect from "./CustomSelect";
import { useCourseMeta } from "../hooks/useCourseMeta";
import {
  isBehind, isWatched, lectureProgress, markWatched, needsPlacing, paceText, parseStoppedAt, placeAt, recordingHref, shortDate,
} from "../utility/lectures";
import type { CourseTab, HomeworkEntry } from "../types/models";
import "../css/Lectures.css";

interface Props {
  activeTab: CourseTab;
  lectures: HomeworkEntry[]; // sorted
  finalDate?: string | null;
  onSave: (lectures: HomeworkEntry[]) => void;
  onEdit: (t: HomeworkEntry) => void;
  // Set on the Overview tab: a way through to the full list.
  onOpenAll?: () => void;
}

// "42:10", saved on blur or Enter. A value that isn't a time is put back.
const StoppedAt: React.FC<{ value: string; onCommit: (v: string) => void }> = ({ value, onCommit }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = parseStoppedAt(draft);
    if (next === null) return setDraft(value);
    setDraft(next);
    if (next !== value) onCommit(next);
  };
  return (
    <label className="lec-btn lec-stop">
      <span>Stopped at</span>
      <input
        type="text"
        value={draft}
        placeholder="0:00"
        maxLength={9}
        // As wide as its text, so the two read as one.
        style={{ width: `${Math.max(4, draft.length)}ch` }}
        autoComplete="off"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      />
    </label>
  );
};

// Answers "where am I in this course?": the lecture to watch now, how far
// along the list is, and the pace that finishes it before the final.
const LectureCard: React.FC<Props> = ({ activeTab, lectures, finalDate, onSave, onEdit, onOpenAll }) => {
  const { meta } = useCourseMeta(activeTab);
  const p = useMemo(() => lectureProgress(lectures), [lectures]);
  if (!lectures.length) return null;

  const { next } = p;
  const url = next?.recordingUrl || meta.recordingsUrl;
  const pace = paceText(p.left, finalDate);
  const place = needsPlacing(lectures) && {
    label: "How far have you watched?",
    value: "",
    onChange: (v: string) => { if (v) onSave(placeAt(lectures, Number(v))); },
    options: [
      { value: "0", label: "None yet" },
      ...lectures.map((t, i) => ({
        value: String(i + 1),
        // Isolated, so a Hebrew name doesn't trade places with the date.
        label: `${i + 1}. \u2068${t.name}\u2069, ${shortDate(t.dueDate)}`,
      })),
    ],
  };

  return (
    <section className="lec-card" aria-label="Lectures">
      <div className="lec-now">
        {!next ? (
          <span className="lec-play is-done" aria-hidden="true"><Check size={20} strokeWidth={2.6} /></span>
        ) : url ? (
          <a
            className="lec-play"
            href={recordingHref(url, next.stoppedAt)}
            target="_blank"
            rel="noopener noreferrer"
            title={next.stoppedAt ? "Continue watching" : "Watch"}
            aria-label={`${next.stoppedAt ? "Continue watching" : "Watch"} ${next.name}`}
          >
            <Play size={18} fill="currentColor" aria-hidden="true" />
          </a>
        ) : (
          <button
            type="button"
            className="lec-play is-empty"
            title="Add recording"
            aria-label={`Add a recording to ${next.name}`}
            onClick={() => onEdit(next)}
          >
            <Link2 size={18} aria-hidden="true" />
          </button>
        )}
        {/* key: the next lecture fades in once this one is marked. */}
        <div className="lec-now-text" key={next?.id ?? "done"}>
          {next ? (
            <button type="button" className="lec-now-name" onClick={() => onEdit(next)}>
              <bdi>{next.name}</bdi>
            </button>
          ) : (
            <span className="lec-now-name">All watched</span>
          )}
          {next && (
            <div className="lec-now-meta">
              {/* Most names carry their number already. */}
              {!/\d/.test(next.name) && <span>Lecture {p.nextNumber}</span>}
              <span>{isBehind(next) ? "Given" : "On"} {shortDate(next.dueDate)}</span>
            </div>
          )}
        </div>
        {next && (
          <div className="lec-now-actions">
            <button type="button" className="lec-btn" onClick={() => onSave([markWatched(next, true)])}>
              <Check size={14} aria-hidden="true" />
              Mark watched
            </button>
            <StoppedAt
              key={next.id}
              value={next.stoppedAt ?? ""}
              onCommit={(stoppedAt) => onSave([{ ...markWatched(next, false), stoppedAt }])}
            />
          </div>
        )}
        {/* Where the card is narrow, the question below waits behind this. */}
        {place && (
          <div className="lec-place-menu">
            <CustomSelect {...place} icon={<Ellipsis size={18} aria-hidden="true" />} />
          </div>
        )}
      </div>

      <div className="lec-progress">
        {/* One piece per lecture, in order: watched, started, behind, to come. */}
        <div
          className="lec-track"
          role="progressbar"
          aria-label="Lectures watched"
          aria-valuemin={0}
          aria-valuemax={p.total}
          aria-valuenow={p.watched}
          aria-valuetext={`${p.watched} of ${p.total} watched`}
        >
          {lectures.map((t, i) => (
            <span
              key={t.id}
              title={`${i + 1}. ${t.name}, ${shortDate(t.dueDate)}`}
              className={isWatched(t) ? "is-watched" : t.stoppedAt ? "is-started" : isBehind(t) ? "is-behind" : undefined}
            />
          ))}
        </div>
        <p className="lec-facts">
          <span>
            <strong>{p.watched} of {p.total}</strong> watched
            {p.behind > 0 && <>, <span className="lec-behind">{p.behind} behind</span></>}
          </span>
          {pace && <span>{pace}</span>}
          {onOpenAll && (
            <button type="button" className="lec-link" onClick={onOpenAll}>All lectures</button>
          )}
        </p>
      </div>

      {place && (
        <div className="lec-place">
          <label htmlFor="lec-place">{place.label}</label>
          <div className="lec-place-select">
            <CustomSelect {...place} id="lec-place" placeholder="Choose a lecture" />
          </div>
        </div>
      )}
    </section>
  );
};

export default LectureCard;
