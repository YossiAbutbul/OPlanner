import "../../css/Tabs.css";
import React, { useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "framer-motion";
import type { PanInfo } from "framer-motion";
import type { CourseInfo } from "../../types/models";
import type { CourseStats } from "../../hooks/useSemesterStats";
import { useSemesterGrades } from "../../hooks/useSemesterGrades";
import { courseColor } from "../../utility/courseColor";
import { capitalizeWords } from "../../utility/dayCalendar";
import { lsCache } from "../../hooks/useLocalStorageCache";
import { SPRING_SNAPPY } from "../../utility/motion";
import RollingNumber from "../RollingNumber";
import SemesterGrades from "./SemesterGrades";
import { ringDash } from "../../utility/ring";

interface Props {
  year: number;
  semester: string;
  byCourse: CourseStats[];
  courses: CourseInfo[];
  onSelectCourse: (course: string) => void;
  // The Reminders card; the number changes each time it is left.
  reminders: (visit: number) => React.ReactNode;
  dueReminders: number; // open ones for today or overdue
}

// One card with three lists: the courses' task progress, their grades, and
// the semester's reminders. Pick one above it, swipe or drag the card, or
// two-finger swipe on a trackpad. Swiping wraps around at either end, and
// the choice is remembered per browser.
//
// The card itself never moves or changes size. All three lists stay mounted
// on top of each other, so a switch only fades the new one in and the rings
// don't sweep again.
const VIEWS = [
  { key: "courses", title: "Courses" },
  { key: "grades", title: "Grades" },
  { key: "reminders", title: "Reminders" },
] as const;
type View = (typeof VIEWS)[number]["key"];
const VIEW_KEY = "oplanner.overview.courseView";

// After a swipe the new list settles in from the side it was pulled from.
const SWIPE_ENTER = 24;

// A drag pages over once it has gone this far, or was flicked this fast.
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 400;
// Trackpad swipes arrive as a burst of wheel events; one burst is one page.
const WHEEL_THRESHOLD = 40;
const WHEEL_COOLDOWN_MS = 450;

// Checkmark that draws itself in once the ring has closed, and fades back
// out if the course drops below 100%.
const RingCheck: React.FC = () => {
  const reduce = useReducedMotion();
  return (
    <motion.svg
      className="course-ring-check"
      viewBox="0 0 24 24"
      width={14}
      height={14}
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
      transition={{ type: "spring", bounce: 0, visualDuration: 0.3, delay: reduce ? 0 : 0.45 }}
    >
      <motion.path
        d="M5 12.5l4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: reduce ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1], delay: reduce ? 0 : 0.55 }}
      />
    </motion.svg>
  );
};

// Activity-style ring in the course colour. pathLength=100 lets the dash
// array read as a plain percentage; CSS transitions it when the value moves.
export const CourseRing: React.FC<{ pct: number; done: boolean }> = ({ pct, done }) => (
  <span className="course-ring" aria-hidden="true">
    <svg className="course-ring-svg" viewBox="0 0 36 36">
      <circle className="course-ring-track" cx="18" cy="18" r="15" />
      <circle
        className="course-ring-fill"
        cx="18"
        cy="18"
        r="15"
        pathLength={100}
        style={{ strokeDasharray: ringDash(pct, 4, 15) }}
      />
    </svg>
    <AnimatePresence initial={true}>{done && <RingCheck key="check" />}</AnimatePresence>
  </span>
);

const CourseList: React.FC<Pick<Props, "byCourse" | "courses" | "onSelectCourse">> = ({ byCourse, courses, onSelectCourse }) => (
  <ul className="course-stats">
    {byCourse.map((s) => {
      const pct = s.total > 0 ? Math.round((s.completed / s.total) * 100) : 0;
      const courseInfo = courses.find((c) => c.name === s.course);
      const color = courseColor(s.course, courseInfo?.color);
      const done = s.total > 0 && s.completed === s.total;
      return (
        <li
          key={s.course}
          className={`course-stat${done ? " is-done" : ""}`}
          style={{ "--course-color": color } as React.CSSProperties}
          onClick={() => onSelectCourse(s.course)}
        >
          <CourseRing pct={pct} done={done} />
          <span className="course-stat-text">
            <span className="course-stat-name" dir="auto">{capitalizeWords(s.course)}</span>
            <span className="course-stat-meta">
              {s.total === 0
                ? "No tasks yet"
                : done
                  ? `All ${s.total} done`
                  : `${s.completed} of ${s.total} done`}
              {s.overdue > 0 && (
                <span className="course-stat-overdue"> · {s.overdue} overdue</span>
              )}
            </span>
          </span>
          <span className="course-stat-pct">
            <RollingNumber value={pct} suffix="%" />
          </span>
        </li>
      );
    })}
  </ul>
);

const CoursesPanel: React.FC<Props> = ({ year, semester, byCourse, courses, onSelectCourse, reminders, dueReminders }) => {
  const reduce = useReducedMotion();
  const [view, setView] = useState<View>(() =>
    VIEWS.find((v) => v.key === lsCache.read<View>(VIEW_KEY))?.key ?? "courses"
  );
  const x = useMotionValue(0);
  const { byCourse: grades } = useSemesterGrades(year, semester, courses);

  const index = VIEWS.findIndex((v) => v.key === view);
  const [visit, setVisit] = useState(0);
  const show = (next: View) => {
    if (view === "reminders" && next !== view) setVisit((n) => n + 1);
    setView(next);
    lsCache.write(VIEW_KEY, next);
  };
  const go = (step: number) => {
    show(VIEWS[(index + step + VIEWS.length) % VIEWS.length].key);
    x.stop();
    x.set(reduce ? 0 : step * SWIPE_ENTER);
    if (!reduce) animate(x, 0, SPRING_SNAPPY);
  };

  // A drag that ends on a row must not also open that course.
  const dragged = useRef(false);
  const onDragEnd = (_: unknown, info: PanInfo) => {
    const { offset, velocity } = info;
    if (offset.x < -SWIPE_DISTANCE || velocity.x < -SWIPE_VELOCITY) go(1);
    else if (offset.x > SWIPE_DISTANCE || velocity.x > SWIPE_VELOCITY) go(-1);
  };

  const wheel = useRef({ sum: 0, lockedUntil: 0 });
  const onWheel = (e: React.WheelEvent) => {
    // Only a clearly sideways gesture; vertical scrolling passes through.
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const w = wheel.current;
    const now = e.timeStamp;
    if (now < w.lockedUntil) return;
    w.sum += e.deltaX;
    if (Math.abs(w.sum) < WHEEL_THRESHOLD) return;
    go(w.sum > 0 ? 1 : -1);
    w.sum = 0;
    w.lockedUntil = now + WHEEL_COOLDOWN_MS;
  };

  return (
    <section className="overview-section">
      <div className="course-inner-tabs ovc-tabs" role="group" aria-label="Show">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            aria-pressed={v.key === view}
            className={`course-inner-tab${v.key === view ? " course-inner-tab-active" : ""}`}
            onClick={() => show(v.key)}
          >
            {v.key === view && (
              <motion.span
                layoutId="ovc-thumb"
                className="course-inner-thumb"
                transition={reduce ? { duration: 0 } : SPRING_SNAPPY}
              />
            )}
            <span className="course-inner-label">
              {v.title}
              {v.key === "reminders" && dueReminders > 0 && (
                <span className="ovc-count" aria-label={`${dueReminders} due`}>{dueReminders}</span>
              )}
            </span>
          </button>
        ))}
      </div>

      <div className="ovc-body" onWheel={onWheel}>
        <motion.div
          className="ovc-pages"
          style={{ x }}
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.35}
          dragMomentum={false}
          onDragStart={() => { dragged.current = true; }}
          onDragEnd={onDragEnd}
          onClickCapture={(e) => {
            if (!dragged.current) return;
            dragged.current = false;
            e.stopPropagation();
          }}
          onPointerDown={() => { dragged.current = false; }}
        >
          {VIEWS.map((v) => (
            <div key={v.key} className={`ovc-page${v.key === view ? " is-on" : ""}`} inert={v.key !== view}>
              {v.key === "courses" ? (
                <CourseList byCourse={byCourse} courses={courses} onSelectCourse={onSelectCourse} />
              ) : v.key === "grades" ? (
                <SemesterGrades byCourse={grades} courses={courses} onSelectCourse={onSelectCourse} />
              ) : (
                reminders(visit)
              )}
            </div>
          ))}
        </motion.div>
      </div>
    </section>
  );
};

export default CoursesPanel;
