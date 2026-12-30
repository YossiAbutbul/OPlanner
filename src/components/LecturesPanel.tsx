import React, { useState } from "react";
import { Check, CheckCheck, Link2, ListPlus, Play, Plus, Video } from "lucide-react";
import Modal from "./Modal";
import Linger from "./Linger";
import FieldLabel, { fieldProps } from "./FieldLabel";
import LectureCard from "./LectureCard";
import LectureSetupModal from "./LectureSetupModal";
import { requireUid } from "../firebase";
import { useFieldErrors } from "../hooks/useFieldErrors";
import { updateCourseMeta, useCourseMeta } from "../hooks/useCourseMeta";
import { useToast } from "../context/ToastContext";
import { createTaskRef } from "../services/homework";
import { isValidLinkUrl } from "../services/courseMeta";
import { isBehind, isWatched, markWatched, recordingHref, shortDate, watchedThrough } from "../utility/lectures";
import type { CourseTab, HomeworkEntry } from "../types/models";
import "../css/ExamsPanel.css";
import "../css/Lectures.css";

interface Props {
  activeTab: CourseTab;
  lectures: HomeworkEntry[]; // sorted
  loading: boolean;
  finalDate?: string | null;
  onSave: (lectures: HomeworkEntry[]) => void;
  onEdit: (t: HomeworkEntry) => void;
  onAdd: () => void;
}

const LinkModal: React.FC<{ value: string; onSave: (url: string) => void; onClose: () => void }> = ({
  value, onSave, onClose,
}) => {
  const [url, setUrl] = useState(value);
  const clean = url.trim();
  const { errorOf, show, check } = useFieldErrors({
    "course-recordings": !!clean && !isValidLinkUrl(clean) && "Start with https://",
  });
  const save = () => { if (check()) { onSave(clean); onClose(); } };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Recordings link"
      footer={
        <>
          <button type="button" className="app-modal-btn-cancel" onClick={onClose}>Cancel</button>
          <button type="button" className="app-modal-btn-primary" onClick={save}>Save</button>
        </>
      }
    >
      <p>Opens for every lecture that has no link of its own.</p>
      <FieldLabel htmlFor="course-recordings" error={errorOf("course-recordings")}>Link</FieldLabel>
      <input
        {...fieldProps("course-recordings", errorOf("course-recordings"))}
        onBlur={() => show("course-recordings")}
        type="text"
        inputMode="url"
        value={url}
        maxLength={2000}
        placeholder="https://…"
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") save(); }}
      />
    </Modal>
  );
};

// Lectures tab: where the student is, then the whole sequence.
const LecturesPanel: React.FC<Props> = ({ activeTab, lectures, loading, finalDate, onSave, onEdit, onAdd }) => {
  const { meta } = useCourseMeta(activeTab);
  const toast = useToast();
  const [setupOpen, setSetupOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);

  const saveUrl = (recordingsUrl: string) => {
    if (recordingsUrl === (meta.recordingsUrl ?? "")) return;
    updateCourseMeta(activeTab, () => ({ recordingsUrl })).catch((e) => {
      console.error("Error saving recordings link:", e);
      toast.error("Couldn't save the recordings link", { description: "Try again in a moment." });
    });
  };

  const markThrough = (index: number) => {
    const next = watchedThrough(lectures, index);
    const before = next.map((t) => lectures.find((l) => l.id === t.id)!);
    onSave(next);
    toast.success(`${next.length} ${next.length === 1 ? "lecture" : "lectures"} marked watched`, {
      action: { label: "Undo", onClick: () => onSave(before) },
    });
  };

  const setup = setupOpen && (
    <LectureSetupModal
      startNumber={lectures.length + 1}
      recordingsUrl={meta.recordingsUrl}
      onClose={() => setSetupOpen(false)}
      onCreate={(plan, url) => {
        const { year, semester, course } = activeTab;
        const uid = requireUid();
        onSave(
          plan.map((l) => ({
            ...l,
            id: createTaskRef(uid, year, semester, course).id,
            year,
            semester,
            course,
            kind: "lecture",
            ignoreOverdue: true,
            // The app's all-day hours (see isAllDay).
            startTime: "07:00",
            endTime: "23:00",
          }))
        );
        saveUrl(url);
        setSetupOpen(false);
        toast.success(`${plan.length} lectures added`, { description: course });
      }}
    />
  );

  if (!lectures.length) {
    if (loading) return <p className="lec-loading">Loading lectures…</p>;
    return (
      <>
        <div className="ep-setup">
          <span className="ep-setup-icon"><Video size={32} aria-hidden="true" /></span>
          <h3 className="ep-setup-title">Keep your place in the lectures</h3>
          <p className="ep-setup-text">
            Add the whole term at once, then mark each recording as you watch it.
          </p>
          <button type="button" className="lec-btn lec-btn-primary" onClick={() => setSetupOpen(true)}>
            <ListPlus size={16} aria-hidden="true" />
            Add lectures
          </button>
        </div>
        <Linger>{setup}</Linger>
      </>
    );
  }

  return (
    <div className="lec">
      <LectureCard activeTab={activeTab} lectures={lectures} finalDate={finalDate} onSave={onSave} onEdit={onEdit} />

      <section className="lec-list-card">
        <div className="lec-list-head">
          <h3>All lectures</h3>
          <div className="lec-list-actions">
            <button type="button" className="lec-btn" onClick={() => setLinkOpen(true)} aria-label="Recordings link">
              <Link2 size={14} aria-hidden="true" />
              <span><span className="lec-wide">Recordings </span>link</span>
            </button>
            <button type="button" className="lec-btn" onClick={() => setSetupOpen(true)}>
              <ListPlus size={14} aria-hidden="true" />
              Add several
            </button>
            <button type="button" className="lec-btn" onClick={onAdd}>
              <Plus size={14} aria-hidden="true" />
              Add one
            </button>
          </div>
        </div>
        <ul className="lec-list">
          {lectures.map((t, i) => {
            const watched = isWatched(t);
            const behind = isBehind(t);
            // Only worth offering when it does more than the row's own check.
            const skipsSome = !watched && lectures.slice(0, i).some((l) => !isWatched(l));
            const url = t.recordingUrl || meta.recordingsUrl;
            return (
              <li key={t.id} className={`lec-row${watched ? " is-watched" : ""}`}>
                <button
                  type="button"
                  className={`lec-check${!watched && t.stoppedAt ? " is-partial" : ""}`}
                  aria-pressed={watched}
                  aria-label={`Watched: ${t.name}, ${shortDate(t.dueDate)}`}
                  onClick={() => onSave([markWatched(t, !watched)])}
                >
                  {watched && <Check size={14} strokeWidth={3} aria-hidden="true" />}
                </button>
                <button type="button" className="lec-row-main" onClick={() => onEdit(t)}>
                  <span className="lec-num">{i + 1}</span>
                  <bdi className="lec-row-name">{t.name}</bdi>
                  {!watched && t.stoppedAt ? (
                    <span className="lec-row-tag">at {t.stoppedAt}</span>
                  ) : behind ? (
                    <span className="lec-row-tag is-behind">behind</span>
                  ) : null}
                  <span className="lec-row-date">{shortDate(t.dueDate)}</span>
                </button>
                <span className="lec-row-actions">
                  {skipsSome && (
                    <button
                      type="button"
                      className="lec-icon"
                      title="Watched up to here"
                      aria-label={`Watched up to lecture ${i + 1}`}
                      onClick={() => markThrough(i)}
                    >
                      <CheckCheck size={16} aria-hidden="true" />
                    </button>
                  )}
                  {url && (
                    <a
                      className="lec-icon"
                      href={recordingHref(url, t.stoppedAt)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open recording"
                      aria-label={`Open recording of lecture ${i + 1}`}
                    >
                      <Play size={15} aria-hidden="true" />
                    </a>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      <Linger>{setup}</Linger>
      <Linger>
        {linkOpen && (
          <LinkModal value={meta.recordingsUrl ?? ""} onSave={saveUrl} onClose={() => setLinkOpen(false)} />
        )}
      </Linger>
    </div>
  );
};

export default LecturesPanel;
