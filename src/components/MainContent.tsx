import React, { Suspense, lazy, useState, useEffect, useMemo } from "react";
import Linger from "./Linger";
import OverviewStats from "./SemesterOverview/OverviewStats";
import HomeworkTable from "./HomeworkTable";
import SemesterOverview from "./SemesterOverview";
import OverviewSkeleton from "./SemesterOverview/OverviewSkeleton";
import { ListPlus } from "lucide-react";
import { motion } from "framer-motion";
import { SPRING_SNAPPY } from "../utility/motion";

// Lazy so the HomeworkModal + NotesEditor chunk only loads on first open.
// Static imports here would cancel the lazy() in RightSidebar/SemesterOverview.
const HomeworkModal = lazy(() => import("./HomeworkModal"));
import ImportCalendarModal from "./ImportCalendarModal";
import CourseCalendar from "./CourseCalendar";
import CourseInfoPanel from "./CourseInfoPanel";
import ExamsPanel from "./ExamsPanel";
import GradesPanel from "./GradesPanel";
import LectureCard from "./LectureCard";
import LecturesPanel from "./LecturesPanel";
import DayTasksModal from "./DayTasksModal";
import DeleteModal from "./DeleteModal";
import TabSettingsModal from "./TabSettingsModal";
import "../css/Tabs.css";
import "../css/MainContent.css";
import { useHomework, HomeworkEntry } from "../context/HomeworkContext";
import { useToast } from "../context/ToastContext";
import { CourseTab, YearTreeData } from "../App";
import { IcsEvent } from "../utility/parseIcs";
import { courseColor } from "../utility/courseColor";
import { isOverdue, toIso } from "../utility/dayCalendar";
import { isLecture, sortLectures } from "../utility/lectures";
import { FINAL_TASK_ID } from "../services/homework";
import type { LectureFields } from "../types/models";

interface MainContentProps {
  years: YearTreeData[];
  addingYear: boolean;
  // Nothing to show yet (first load or new-account setup): show a skeleton.
  treeLoading?: boolean;
  // The tree couldn't be read: say so instead of a blank page.
  loadError?: boolean;
  selectedYear: number | null;
  selectedSemester: string | null;
  onSelectYear: (y: number) => void;
  onSelectSemester: (s: string) => void;
  onSelectCourse: (c: string) => void;
  onYearsChanged: () => void;
  // Creates the next year; offered when the account has none.
  onAddYear?: () => void;
  onDeleteYear: (year: number) => Promise<void>;
  onUpdateYearColor: (year: number, color: string | null) => Promise<void>;
  onUpdateSemesterColor: (year: number, semesterKey: string, color: string | null) => Promise<void>;
  onUpdateCourseColor: (
    year: number,
    semesterKey: string,
    course: string,
    color: string | null
  ) => Promise<void>;
  onUpdateCourseFinalDate: (
    year: number,
    semesterKey: string,
    course: string,
    date: string | null
  ) => Promise<void>;
  // A linked course's own exam date in the semester it's linked into.
  onUpdateLinkFinalDate: (
    year: number,
    semesterKey: string,
    course: string,
    date: string | null
  ) => Promise<void>;
  onSetLinkFinalDone: (
    year: number,
    semesterKey: string,
    course: string,
    done: boolean
  ) => Promise<void>;
  activeTab: CourseTab | null;
  onCloseMobile: () => void;
}

const capitalizeWords = (str: string) =>
  str.replace(/\b\w/g, (char) => char.toUpperCase());

const MainContent: React.FC<MainContentProps> = ({
  years,
  addingYear,
  treeLoading = false,
  loadError = false,
  onAddYear,
  selectedYear,
  selectedSemester,
  onSelectYear,
  onSelectSemester,
  onSelectCourse,
  onYearsChanged,
  onDeleteYear,
  onUpdateYearColor,
  onUpdateSemesterColor,
  onUpdateCourseColor,
  onUpdateCourseFinalDate,
  onUpdateLinkFinalDate,
  onSetLinkFinalDone,
  activeTab,
  onCloseMobile,
}) => {
  const { homework, fetchHomework, addHomework, saveMany, removeHomework } = useHomework();
  const [filteredHomework, setFilteredHomework] = useState<HomeworkEntry[]>([]);
  const [isHomeworkModalOpen, setHomeworkModalOpen] = useState(false);
  const [isLoadingAction, setIsLoadingAction] = useState(false);
  const [icsEvents, setIcsEvents] = useState<IcsEvent[] | null>(null);
  const [calDate, setCalDate] = useState<string | null>(null);

  // Sync calendar with day-tab selections (e.g. sidebar Today button).
  useEffect(() => {
    const onPick = (e: Event) => {
      const detail = (e as CustomEvent<{ date: string }>).detail;
      if (detail?.date) setCalDate(detail.date);
    };
    window.addEventListener("oplanner:select-day", onPick);
    return () => window.removeEventListener("oplanner:select-day", onPick);
  }, []);
  const toast = useToast();
  const [prefillDate, setPrefillDate] = useState<string | null>(null);
  const [prefillLecture, setPrefillLecture] = useState<string | null>(null);
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [editTask, setEditTask] = useState<HomeworkEntry | null>(null);

  // Course summary for the Overview tab: the same figures the semester
  // overview shows, scoped to this course.
  // Lectures have their own tab and count: they're watched, not handed in.
  const lectures = useMemo(() => sortLectures(filteredHomework.filter(isLecture)), [filteredHomework]);
  const tableTasks = useMemo(() => filteredHomework.filter((t) => !isLecture(t)), [filteredHomework]);
  const courseTotals = useMemo(() => {
    const completed = tableTasks.filter((t) => t.status === "COMPLETED").length;
    const overdue = tableTasks.filter(
      (t) => t.status === "PENDING" && !t.ignoreOverdue && isOverdue(t.dueDate, t.endTime ?? t.startTime)
    ).length;
    const pending = tableTasks.filter((t) => t.status === "PENDING").length - overdue;
    return { total: tableTasks.length, completed, pending, overdue };
  }, [tableTasks]);
  const courseCompletionPct =
    courseTotals.total > 0 ? Math.round((courseTotals.completed / courseTotals.total) * 100) : 0;
  const [confirmDelete, setConfirmDelete] = useState<HomeworkEntry | null>(null);
  const [confirmDeleteYear, setConfirmDeleteYear] = useState<number | null>(null);
  const [tabSettings, setTabSettings] = useState<
    | { kind: "year"; year: number; color?: string }
    | { kind: "semester"; year: number; semester: string; color?: string }
    | { kind: "course"; year: number; semester: string; course: string; color?: string }
    | null
  >(null);

  const [tableLoading, setTableLoading] = useState(false);

  useEffect(() => {
    if (activeTab) {
      setTableLoading(true);
      fetchHomework(activeTab.year, activeTab.semester, activeTab.course).finally(
        () => setTableLoading(false)
      );
    }
  }, [activeTab, fetchHomework]);

  useEffect(() => {
    if (activeTab) {
      setFilteredHomework(homework.filter((hw) => hw.course === activeTab.course));
    } else {
      setFilteredHomework([]);
    }
  }, [activeTab, homework]);

  useEffect(() => {
    setCalDate(null);
    const el = document.querySelector(".main-content") as HTMLElement | null;
    if (el) el.scrollTop = 0;
  }, [activeTab]);

  // Inner tab inside the course view: Tasks (chart + calendar + table)
  // vs. Course info (links table + notes). Reset to "tasks" whenever the
  // user switches courses so they don't land on the info tab unexpectedly.
  type CourseInnerTab = "overview" | "lectures" | "exams" | "grades" | "info";
  const [courseInnerTab, setCourseInnerTab] = useState<CourseInnerTab>("overview");
  useEffect(() => { setCourseInnerTab("overview"); }, [activeTab?.course, activeTab?.semester, activeTab?.year]);

  const sortedYears = [...years].sort((a, b) => a.year - b.year);
  const currentYear = years.find((y) => y.year === selectedYear) || null;
  const currentSemester =
    currentYear?.semesters.find((s) => s.name === selectedSemester) || null;

  const activeCourseInfo = activeTab
    ? years
        .find((y) => y.year === activeTab.year)
        ?.semesters.find((s) => s.key === activeTab.semester || s.name === activeTab.semester)
        ?.courses.find((c) => c.name === activeTab.course)
    : undefined;
  const finalDate =
    filteredHomework.find((t) => t.id === FINAL_TASK_ID)?.dueDate ?? activeCourseInfo?.finalDate;

  const openEditor = (t: HomeworkEntry) => {
    setEditTask(t);
    setHomeworkModalOpen(true);
  };

  // The next in line: a week after the last one, numbered on.
  const addLecture = () => {
    const last = lectures[lectures.length - 1];
    const d = last ? new Date(`${last.dueDate}T00:00:00`) : new Date();
    if (last) d.setDate(d.getDate() + 7);
    setPrefillDate(toIso(d));
    setPrefillLecture(`Lecture ${lectures.length + 1}`);
    setHomeworkModalOpen(true);
  };

  const handleSaveHomework = async (
    id: string | null,
    name: string,
    dueDate: string,
    status: string,
    _year: number,
    _semester: string,
    _course: string,
    ignoreOverdue?: boolean,
    startTime?: string,
    endTime?: string,
    notes?: string,
    color?: string,
    lecture?: LectureFields
  ) => {
    if (!activeTab) return;
    const { year, semester } = activeTab;
    // Use the course chosen in the dropdown (passed from modal) — fall back to active course.
    const course = _course || activeTab.course;
    try {
      setIsLoadingAction(true);
      await addHomework(
        id,
        name,
        dueDate,
        status,
        year,
        semester,
        course,
        ignoreOverdue,
        undefined,
        startTime,
        endTime,
        notes,
        color,
        undefined,
        lecture
      );
      setCalDate(dueDate);
      setHomeworkModalOpen(false);
      const isLec = lecture?.kind === "lecture";
      toast.success(`${isLec ? "Lecture" : "Task"} ${id ? "updated" : "added"}`, {
        description: `${name}\n${isLec ? "" : "Due "}${dueDate} · ${course}`,
      });
    } finally {
      setIsLoadingAction(false);
    }
  };

  return (
    <div className="main-layout">
      {/* Year tabs */}
      <div className="tab-bar tab-bar-year">
        {sortedYears.map((y) => {
          let pressTimer: ReturnType<typeof setTimeout> | null = null;
          let pressFired = false;
          const startPress = () => {
            pressFired = false;
            pressTimer = setTimeout(() => {
              pressFired = true;
              setTabSettings({ kind: "year", year: y.year, color: y.color });
            }, 500);
          };
          const cancelPress = () => {
            if (pressTimer) clearTimeout(pressTimer);
            pressTimer = null;
          };
          return (
          <div
            key={y.year}
            className={`tab year-tab ${selectedYear === y.year ? "active" : ""}`}
            style={y.color ? ({ "--tab-color": y.color } as React.CSSProperties) : undefined}
            onClick={() => { if (!pressFired) onSelectYear(y.year); }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setTabSettings({ kind: "year", year: y.year, color: y.color });
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setTabSettings({ kind: "year", year: y.year, color: y.color });
            }}
            onTouchStart={startPress}
            onTouchEnd={cancelPress}
            onTouchMove={cancelPress}
            onTouchCancel={cancelPress}
          >
            {y.color && <span className="tab-color-dot" style={{ background: y.color }} />}
            <span>{y.year}</span>
            {selectedYear === y.year && (
              // Shared layoutId: the underline slides to the new tab.
              <motion.span
                layoutId="year-tab-indicator"
                className="tab-indicator"
                initial={false}
                animate={{ backgroundColor: y.color ?? "#1db954" }}
                transition={SPRING_SNAPPY}
              />
            )}
            <button
              type="button"
              className="year-tab-delete"
              title="Delete year"
              aria-label={`Delete year ${y.year}`}
              onClick={(e) => {
                e.stopPropagation();
                setConfirmDeleteYear(y.year);
                onCloseMobile();
              }}
            >
              ×
            </button>
          </div>
          );
        })}
        {addingYear && (
          <span className="year-adding" title="Adding year…" aria-label="Adding year">
            <span className="year-adding-spinner" />
            <span className="year-adding-label">Adding…</span>
          </span>
        )}
      </div>

      {/* Semester tabs */}
      <div className="tab-bar tab-bar-semester">
        {currentYear &&
          currentYear.semesters.map((s) => (
            <button
              key={s.key}
              className={`tab semester-tab ${selectedSemester === s.name ? "active" : ""}`}
              style={s.color ? ({ "--tab-color": s.color } as React.CSSProperties) : undefined}
              onClick={() => onSelectSemester(s.name)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (currentYear) {
                  setTabSettings({
                    kind: "semester",
                    year: currentYear.year,
                    semester: s.key,
                    color: s.color,
                  });
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (currentYear) {
                  setTabSettings({
                    kind: "semester",
                    year: currentYear.year,
                    semester: s.key,
                    color: s.color,
                  });
                }
              }}
            >
              {s.color && <span className="tab-color-dot" style={{ background: s.color }} />}
              {s.name}
              {selectedSemester === s.name && (
                <motion.span
                  layoutId="semester-tab-indicator"
                  className="tab-indicator"
                  initial={false}
                  animate={{ backgroundColor: s.color ?? "#1db954" }}
                  transition={SPRING_SNAPPY}
                />
              )}
            </button>
          ))}
      </div>

      {/* Content */}
      <div className="main-content">
        {activeTab ? (
          <>
            <header className="course-header">
              <div className="course-header-text">
                <h1>{capitalizeWords(activeTab.course)}</h1>
                <h2>{activeTab.semester}, {activeTab.year}</h2>
              </div>
              <button
                className="course-add-task"
                onClick={() => setHomeworkModalOpen(true)}
              >
                <ListPlus size={16} />
                <span>New task</span>
              </button>
            </header>
            {/* Segmented control; the highlight slides between segments. */}
            <div className="course-inner-tabs" role="tablist" data-active={courseInnerTab}>
              {([
                ["overview", "Overview"],
                ["lectures", "Lectures"],
                ["info", "Info"],
                ["exams", "Exams"],
                ["grades", "Grades"],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={courseInnerTab === key}
                  className={`course-inner-tab ${courseInnerTab === key ? "course-inner-tab-active" : ""}`}
                  onClick={() => setCourseInnerTab(key)}
                >
                  {courseInnerTab === key && (
                    <motion.span
                      layoutId="course-inner-thumb"
                      className="course-inner-thumb"
                      transition={SPRING_SNAPPY}
                    />
                  )}
                  <span className="course-inner-label">{label}</span>
                </button>
              ))}
            </div>
            <div className="course-tab-panel">
            <div className="course-tab-anim" key={courseInnerTab}>
            {courseInnerTab === "overview" ? (
              <div className="course-overview">
                {lectures.length > 0 && (
                  <div className="course-lectures">
                    <LectureCard
                      activeTab={activeTab}
                      lectures={lectures}
                      finalDate={finalDate}
                      onSave={saveMany}
                      onEdit={openEditor}
                      onOpenAll={() => setCourseInnerTab("lectures")}
                    />
                  </div>
                )}
                <OverviewStats
                  totals={courseTotals}
                  completionPct={courseCompletionPct}
                  tasks={tableTasks}
                  colorOf={(t) => {
                    if (t.color) return t.color;
                    const c = currentSemester?.courses.find((co) => co.name === t.course);
                    return courseColor(t.course, c?.color);
                  }}
                  onOpenTask={(t) => {
                    setEditTask(t);
                    setHomeworkModalOpen(true);
                  }}
                  showCourse={false}
                  upNextCount={5}
                />
                <div className="course-calendar">
                  <CourseCalendar
                    hint="Tip: double-click a day to add a task."
                    maxVisibleTasks={3}
                    tasks={filteredHomework}
                    colorOf={(t) => {
                      if (t.color) return t.color; // reminder/task picked color
                      if (t.course === "reminders") return "#7c4dff";
                      const c = currentSemester?.courses.find((co) => co.name === t.course);
                      return courseColor(t.course, c?.color);
                    }}
                    selectedDate={calDate}
                    onSelectDate={(d) => {
                      setCalDate(d);
                      if (d) window.dispatchEvent(new CustomEvent("oplanner:select-day", { detail: { date: d } }));
                    }}
                    onCreateOnDate={(date) => {
                      const has = filteredHomework.some((t) => t.dueDate === date);
                      if (has) {
                        setDayModalDate(date);
                      } else {
                        setPrefillDate(date);
                        setHomeworkModalOpen(true);
                      }
                    }}
                  />
                </div>
              </div>
            ) : courseInnerTab === "lectures" ? (
              <LecturesPanel
                key={`${activeTab.year}|${activeTab.semester}|${activeTab.course}`}
                activeTab={activeTab}
                lectures={lectures}
                loading={tableLoading}
                finalDate={finalDate}
                onSave={saveMany}
                onEdit={openEditor}
                onAdd={addLecture}
              />
            ) : courseInnerTab === "exams" ? (
              <ExamsPanel activeTab={activeTab} />
            ) : courseInnerTab === "grades" ? (
              <GradesPanel activeTab={activeTab} tasks={tableTasks} />
            ) : (
              <CourseInfoPanel
                activeTab={activeTab}
                assignments={
                  <div className="homework-table-container">
                    <HomeworkTable
                      tasks={tableTasks}
                      onAddTask={() => setHomeworkModalOpen(true)}
                      loading={tableLoading}
                    />
                  </div>
                }
              />
            )}
            </div>
            </div>
          </>
        ) : selectedYear !== null && selectedSemester && currentSemester ? (
          <SemesterOverview
            year={selectedYear}
            semester={selectedSemester}
            semesterKey={currentSemester.key}
            courses={currentSemester.courses}
            onSelectCourse={onSelectCourse}
            onImport={setIcsEvents}
            onUpdateCourseFinalDate={(course, date) =>
              onUpdateCourseFinalDate(selectedYear, currentSemester.key, course, date)
            }
            links={currentSemester.links}
            onUpdateLinkedFinalDate={(link, date) =>
              onUpdateLinkFinalDate(selectedYear, currentSemester.key, link.name, date)
            }
            onSetLinkFinalDone={(link, done) =>
              onSetLinkFinalDone(selectedYear, currentSemester.key, link.name, done)
            }
            onYearsChanged={onYearsChanged}
            // The panels report failures as a sentence; it reads better as the
            // card's second line than as its heading.
            onError={(msg) => toast.error("That didn't go through", { description: msg })}
          />
        ) : loadError ? (
          <div className="load-error" role="alert">
            <p className="load-error-title">Couldn't load your planner</p>
            <p className="load-error-text">
              Check your connection. If this site is open in another tab or window signed in to a different
              account, close it, then try again.
            </p>
            <button type="button" className="load-error-btn" onClick={() => window.location.reload()}>
              Try again
            </button>
          </div>
        ) : !treeLoading && years.length === 0 && onAddYear ? (
          // No years (a first-run setup that never finished, or the user
          // deleted them all): offer the way forward instead of a blank page.
          <div className="load-error">
            <p className="load-error-title">Start your first year</p>
            <p className="load-error-text">A year comes with three semesters. Add your courses after that.</p>
            <button type="button" className="load-error-btn" onClick={onAddYear} disabled={addingYear}>
              {addingYear ? "Adding…" : "Add year"}
            </button>
          </div>
        ) : treeLoading ? (
          <div className="overview">
            <OverviewSkeleton courses={[]} />
          </div>
        ) : (
          <div className="empty-state" />
        )}
      </div>

      <Linger>
        {icsEvents && (
          <ImportCalendarModal
            isOpen={!!icsEvents}
            onClose={() => setIcsEvents(null)}
            events={icsEvents}
            onDone={onYearsChanged}
          />
        )}
      </Linger>

      <Linger>
        {isHomeworkModalOpen && (
          <Suspense fallback={null}>
            <HomeworkModal
              isOpen={isHomeworkModalOpen}
              onClose={() => {
                setHomeworkModalOpen(false);
                setPrefillDate(null);
                setPrefillLecture(null);
                setEditTask(null);
              }}
              onSave={handleSaveHomework}
              selectedCourseData={activeTab}
              editHomework={editTask}
              prefilledDueDate={prefillDate}
              prefilledLecture={prefillLecture}
              isLoading={isLoadingAction}
              availableCourses={(activeTab
                // Tasks save to the active course's own semester, which for a
                // linked course isn't the one on screen: offer its courses.
                ? years
                    .find((y) => y.year === activeTab.year)
                    ?.semesters.find((s) => s.key === activeTab.semester || s.name === activeTab.semester)
                : currentSemester
              )?.courses.map((c) => c.name)}
            />
          </Suspense>
        )}
      </Linger>

      <Linger>
        {dayModalDate && activeTab && (
          <DayTasksModal
            isOpen={!!dayModalDate}
            date={dayModalDate}
            tasks={filteredHomework.filter((t) => t.dueDate === dayModalDate)}
            onClose={() => setDayModalDate(null)}
            onAdd={() => {
              setPrefillDate(dayModalDate);
              setDayModalDate(null);
              setHomeworkModalOpen(true);
            }}
            onEdit={(t) => {
              setEditTask(t);
              setDayModalDate(null);
              setHomeworkModalOpen(true);
            }}
            onDelete={(t) => setConfirmDelete(t)}
          />
        )}
      </Linger>

      <Linger>
        {confirmDelete && (
          <DeleteModal
            isOpen={!!confirmDelete}
            onClose={() => setConfirmDelete(null)}
            onConfirm={async () => {
              const t = confirmDelete;
              await removeHomework(t.id, t.year, t.semester, t.course);
              setConfirmDelete(null);
              toast.success(`Deleted “${t.name}”`, {
                description: `Removed from ${t.course}.`,
              });
              // if the day has no more tasks, close the day modal
              if (dayModalDate) {
                const remaining = filteredHomework.filter(
                  (x) => x.dueDate === dayModalDate && x.id !== t.id
                );
                if (remaining.length === 0) setDayModalDate(null);
              }
            }}
            title="Confirm Delete"
            message={`Delete "${confirmDelete.name}"? This cannot be undone.`}
          />
        )}
      </Linger>

      <Linger>
        {tabSettings && (
          <TabSettingsModal
            isOpen={!!tabSettings}
            title={
              tabSettings.kind === "year"
                ? "Year settings"
                : tabSettings.kind === "semester"
                ? "Semester settings"
                : "Course settings"
            }
            label={
              tabSettings.kind === "year"
                ? String(tabSettings.year)
                : tabSettings.kind === "semester"
                ? tabSettings.semester
                : capitalizeWords(tabSettings.course)
            }
            currentColor={tabSettings.color}
            onClose={() => setTabSettings(null)}
            onSave={async (color) => {
              try {
                if (tabSettings.kind === "year") {
                  await onUpdateYearColor(tabSettings.year, color);
                } else if (tabSettings.kind === "semester") {
                  await onUpdateSemesterColor(
                    tabSettings.year,
                    tabSettings.semester,
                    color
                  );
                } else {
                  await onUpdateCourseColor(
                    tabSettings.year,
                    tabSettings.semester,
                    tabSettings.course,
                    color
                  );
                }
                toast.success(color ? "Color updated" : "Color reset", {
                  description: color
                    ? "This tab now uses the colour you picked."
                    : "This tab is back to its default colour.",
                });
              } catch (err) {
                toast.error("Couldn't change the colour", {
                  description: err instanceof Error ? err.message : "Something went wrong.",
                });
                throw err;
              }
            }}
          />
        )}
      </Linger>


      <Linger>
        {confirmDeleteYear !== null && (
          <DeleteModal
            isOpen={confirmDeleteYear !== null}
            onClose={() => setConfirmDeleteYear(null)}
            onConfirm={async () => {
              const y = confirmDeleteYear;
              if (y !== null) await onDeleteYear(y);
              setConfirmDeleteYear(null);
            }}
            title="Delete year"
            message={`Delete year ${confirmDeleteYear} and all its semesters, courses, and tasks? This cannot be undone.`}
          />
        )}
      </Linger>
    </div>
  );
};

export default MainContent;
