import React, { useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Plus } from "lucide-react";
import type { HomeworkEntry } from "../../types/models";
import { isAllDay, isOverdue, timeLeft } from "../../utility/dayCalendar";
import { SPRING_SNAPPY } from "../../utility/motion";

interface Props {
  reminders: HomeworkEntry[];
  visit?: number; // changes each time the card is left
  onOpen: (t: HomeworkEntry) => void;
  onSetDone: (t: HomeworkEntry, done: boolean) => void;
  onAdd: (name: string) => void; // for today
}

const ROW_PX = 60;

const byDate = (a: HomeworkEntry, b: HomeworkEntry) =>
  a.dueDate.localeCompare(b.dueDate) || (a.startTime ?? "").localeCompare(b.startTime ?? "");

const isDone = (t: HomeworkEntry) => t.status === "COMPLETED";

// The semester's reminders in the same card and rows as Courses, finished
// ones last. Ticking changes a row where it is and nothing moves: a second
// tap takes it back, and it joins its new place once the card is left.
const RemindersCard: React.FC<Props> = ({ reminders, visit = 0, onOpen, onSetDone, onAdd }) => {
  const reduce = useReducedMotion();
  const [draft, setDraft] = useState("");
  // What each row ticked on this visit was before, which keeps its place.
  const [held, setHeld] = useState({ visit, was: new Map<string, boolean>() });
  if (held.visit !== visit) setHeld({ visit, was: new Map() });

  const sorted = [...reminders].sort(byDate);
  const sitsWithDone = (t: HomeworkEntry) => held.was.get(t.id) ?? isDone(t);
  const rows = [...sorted.filter((t) => !sitsWithDone(t)), ...sorted.filter(sitsWithDone).reverse()];

  const toggle = (t: HomeworkEntry) => {
    if (!held.was.has(t.id)) setHeld({ visit, was: new Map(held.was).set(t.id, isDone(t)) });
    onSetDone(t, !isDone(t));
  };

  // A reminder just added may land out of view: bring it in.
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const adding = useRef<Set<string> | null>(null); // the ids before it
  useLayoutEffect(() => {
    const box = scroller.current;
    const at = adding.current ? rows.findIndex((t) => !adding.current?.has(t.id)) : -1;
    const li = box?.querySelectorAll<HTMLElement>(".rem-row")[at];
    if (!box || !li) return;
    adding.current = null;
    const above = li.offsetTop < box.scrollTop;
    const below = li.offsetTop + ROW_PX > box.scrollTop + box.clientHeight;
    if (above || below)
      box.scrollTo({
        top: above ? li.offsetTop : li.offsetTop + ROW_PX - box.clientHeight,
        behavior: reduce ? "auto" : "smooth",
      });
  });

  const row = (t: HomeworkEntry) => {
    const ticked = isDone(t);
    const end = t.endTime ?? t.startTime;
    const late = isOverdue(t.dueDate, end);
    // A row ticked just now keeps its badge's room, so the name stays put.
    const left = ticked && !held.was.has(t.id) ? null : timeLeft(t.dueDate, end);
    const tone = !left ? "" : late || left.days <= 1 ? "soon" : left.days <= 3 ? "near" : "far";
    const date = new Date(`${t.dueDate}T00:00:00`).toLocaleDateString("en-GB", {
      weekday: "short", day: "numeric", month: "short",
    });
    return (
      <motion.li
        key={t.id}
        className={`rem-row${ticked ? " is-done" : ""}`}
        // The first one has nothing to push down, so it only fades in.
        initial={reduce || rows.length === 1 ? { opacity: 0 } : { opacity: 0, height: 0 }}
        animate={reduce ? { opacity: 1 } : { opacity: 1, height: "auto" }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
        transition={SPRING_SNAPPY}
      >
        <div className="rem-row-in">
          <button
            type="button"
            role="checkbox"
            aria-checked={ticked}
            aria-label={`Done: ${t.name}`}
            className="rem-check"
            onClick={() => toggle(t)}
          >
            <span><Check size={13} strokeWidth={3.2} /></span>
          </button>
          <button type="button" className="rem-main" onClick={() => onOpen(t)}>
            <span className="course-stat-text">
              <span className="course-stat-name" dir="auto">{t.name}</span>
              <span className="course-stat-meta">
                {isAllDay(t.startTime, t.endTime) ? date : `${date} · ${t.startTime}`}
              </span>
            </span>
            {left && <span aria-hidden={ticked} className={`finals-badge finals-badge-${tone}`}>{late ? "Overdue" : left.short}</span>}
          </button>
        </div>
      </motion.li>
    );
  };

  return (
    <div className="rem-card">
      <div className="rem-scroll" ref={scroller}>
        <p className={`rem-empty${rows.length === 0 ? " is-on" : ""}`} aria-hidden={rows.length > 0}>
          No reminders yet
        </p>
        <ul>
          <AnimatePresence initial={false}>{rows.map(row)}</AnimatePresence>
        </ul>
      </div>
      <form
        className="rem-add"
        onSubmit={(e) => {
          e.preventDefault();
          const name = draft.trim();
          if (!name) {
            input.current?.focus();
            return;
          }
          adding.current = new Set(reminders.map((t) => t.id));
          onAdd(name);
          setDraft("");
        }}
      >
        <button
          type="submit"
          className={`rem-plus${draft.trim() ? " is-ready" : ""}`}
          aria-label="Add reminder"
          // Keeps the cursor, and a phone's keyboard, where they are.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
        >
          <span><Plus size={18} strokeWidth={2.2} aria-hidden="true" /></span>
        </button>
        <input
          ref={input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="New reminder for today"
          aria-label="New reminder for today"
          maxLength={200}
          dir="auto"
          enterKeyHint="done"
        />
      </form>
    </div>
  );
};

export default RemindersCard;
