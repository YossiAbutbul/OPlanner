import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePopover } from "../hooks/usePopover";
import { useMonthSwipe } from "../hooks/useMonthSwipe";
import { MONTHS, WEEKDAYS, toIso } from "../utility/dayCalendar";
import "../css/DatePicker.css";

interface Props {
  value: string | null; // YYYY-MM-DD
  onChange: (value: string | null) => void;
  children: (open: () => void) => React.ReactNode;
  block?: boolean;
}

const parseIso = (s: string): Date => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const POPOVER_WIDTH = 260;

const DatePicker: React.FC<Props> = ({ value, onChange, children, block }) => {
  const { open, setOpen, pos, wrapRef, popRef } = usePopover(290, (rect, pop, wrap) => {
    // Left-align popover with trigger (popover left edge = field left edge)
    // so it reads as attached to the input. Flip to right-align only if a
    // left-aligned popover would overflow the viewport's right edge. The
    // width is measured, not assumed: on a phone the popover is wider than
    // POPOVER_WIDTH, and the assumption used to leave it hanging off the
    // right edge with the last column cut off.
    const popW = pop?.offsetWidth ?? POPOVER_WIDTH;
    const wanted = rect.left + popW > window.innerWidth - 8 ? rect.right - popW : rect.left;
    // Whatever the alignment asked for, it stays on screen.
    const left = Math.min(Math.max(8, wanted), Math.max(8, window.innerWidth - popW - 8));
    // `dark`: opened from the always-dark right sidebar, so the popover uses
    // the dark material and reads as part of that surface.
    return { left, dark: !!wrap.closest(".rs") };
  });
  const [view, setView] = useState<Date>(() => (value ? parseIso(value) : new Date()));

  useEffect(() => {
    if (value) setView(parseIso(value));
  }, [value]);

  const grid = useMemo(() => {
    const year = view.getFullYear();
    const month = view.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: { date: Date; inMonth: boolean }[] = [];
    for (let i = 0; i < startOffset; i++) {
      const d = new Date(year, month, -startOffset + i + 1);
      cells.push({ date: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ date: new Date(year, month, d), inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const last = cells[cells.length - 1].date;
      const next = new Date(last);
      next.setDate(last.getDate() + 1);
      cells.push({ date: next, inMonth: false });
    }
    return cells;
  }, [view]);

  const today = useMemo(() => toIso(new Date()), []);
  const selectedIso = value;

  const goPrev = () => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1));
  const goNext = () => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1));

  const { slideDir, setSlideDir, onTouchStart, onTouchEnd } = useMonthSwipe(goPrev, goNext);
  const goToday = () => {
    const t = new Date();
    setView(new Date(t.getFullYear(), t.getMonth(), 1));
    onChange(toIso(t));
    setOpen(false);
  };

  return (
    <div className={`dp-wrap ${block ? "dp-wrap-block" : ""}`} ref={wrapRef}>
      {children(() => setOpen((v) => !v))}
      {open && pos && createPortal(
        <div
          ref={popRef}
          className={`dp-popover ${pos.dark ? "dp-popover-dark" : ""}`}
          role="dialog"
          aria-label="Pick date"
          style={{ top: pos.top, left: pos.left }}
        >
          <div className="dp-head">
            <button type="button" className="dp-nav" onClick={() => { setSlideDir("right"); goPrev(); }} aria-label="Previous month">
              <ChevronLeft size={18} strokeWidth={2.5} />
            </button>
            {/* Same title treatment as the month calendar: bold month, quiet year. */}
            <div className="dp-title">
              <span className="dp-title-month">{MONTHS[view.getMonth()]}</span>{" "}
              <span className="dp-title-year">{view.getFullYear()}</span>
            </div>
            <button type="button" className="dp-nav" onClick={() => { setSlideDir("left"); goNext(); }} aria-label="Next month">
              <ChevronRight size={18} strokeWidth={2.5} />
            </button>
          </div>
          <div className="dp-weekdays">
            {WEEKDAYS.map((w) => (
              <span key={w} className="dp-weekday">{w}</span>
            ))}
          </div>
          <div
            className="dp-grid"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
            key={`${view.getFullYear()}-${view.getMonth()}`}
            data-slide={slideDir || undefined}
          >
            {grid.map(({ date, inMonth }, i) => {
              const iso = toIso(date);
              const isSelected = iso === selectedIso;
              const isToday = iso === today;
              return (
                <button
                  key={i}
                  type="button"
                  className={`dp-cell ${inMonth ? "" : "dp-cell-out"} ${
                    isSelected ? "dp-cell-selected" : ""
                  } ${isToday ? "dp-cell-today" : ""}`}
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                >
                  <span className="dp-cell-num">{date.getDate()}</span>
                </button>
              );
            })}
          </div>
          <div className="dp-foot">
            <button
              type="button"
              className="dp-foot-btn dp-foot-clear"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
              disabled={!value}
            >
              Clear
            </button>
            <button
              type="button"
              className="dp-foot-btn dp-foot-today"
              onClick={goToday}
            >
              Today
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default DatePicker;
