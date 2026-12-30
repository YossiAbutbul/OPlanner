import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useHomework } from "../context/HomeworkContext";
import { useToast } from "../context/ToastContext";
import { parseIcs, IcsEvent } from "../utility/parseIcs";
import { courseColor } from "../utility/courseColor";
import { FINAL_TASK_ID } from "../services/homework";
import Linger from "./Linger";
import CourseCalendar from "./CourseCalendar";
import DayTasksModal from "./DayTasksModal";
import DeleteModal from "./DeleteModal";

// HomeworkModal is the heaviest — only mounted on first open.
const HomeworkModal = lazy(() => import("./HomeworkModal"));
import OverviewStats from "./SemesterOverview/OverviewStats";
import CoursesPanel from "./SemesterOverview/CoursesPanel";
import RemindersCard from "./SemesterOverview/RemindersCard";
import FinalsCountdown from "./SemesterOverview/FinalsCountdown";
import AddCourseModal from "./SemesterOverview/AddCourseModal";
import OverviewSkeleton from "./SemesterOverview/OverviewSkeleton";
import { useSemesterStats } from "../hooks/useSemesterStats";
import { isLecture } from "../utility/lectures";
import { toIso } from "../utility/dayCalendar";
import type { CourseInfo, HomeworkEntry, LectureFields, LinkedCourse } from "../types/models";
import { BookPlus, Download } from "lucide-react";
import "../css/SemesterOverview.css";

// Id of the stand-in Up next row for a linked course's exam.
const LINK_EXAM_ID = "link-final-exam";

interface Props {
  year: number;
  semester: string;
  semesterKey: string;
  courses: CourseInfo[];
  onSelectCourse: (c: string) => void;
  onImport: (events: IcsEvent[]) => void;
  onUpdateCourseFinalDate: (course: string, date: string | null) => Promise<void>;
  // Courses from other semesters shown here. Their exam date here is
  // this semester's own sitting (usually a retake), kept on
  // the link and separate from the original's final. Their tasks count in
  // their own semester; here they also show in Up next and on the calendar.
  links?: LinkedCourse[];
  onUpdateLinkedFinalDate?: (link: LinkedCourse, date: string | null) => Promise<void>;
  onSetLinkFinalDone?: (link: LinkedCourse, done: boolean) => Promise<void>;
  onYearsChanged: () => void;
  onError: (msg: string) => void;
}

const SemesterOverview: React.FC<Props> = ({
  year,
  semester,
  semesterKey,
  courses,
  onSelectCourse,
  onImport,
  onUpdateCourseFinalDate,
  links = [],
  onUpdateLinkedFinalDate,
  onSetLinkFinalDone,
  onYearsChanged,
  onError,
}) => {
  const { getCourseTasks, homework, addHomework, removeHomework, applyEdits } = useHomework();
  const toast = useToast();
  const { byCourse, allTasks, loaded, totals, completionPct } = useSemesterStats(
    year,
    semesterKey,
    courses,
    homework,
    getCourseTasks,
    applyEdits
  );

  // Linked courses' tasks, from their own semester. Shown in Up next
  // and on the calendar; stats and grades still count them only in their own semester.
  const [linkedFetched, setLinkedFetched] = useState<HomeworkEntry[]>([]);
  const linksKey = links.map((l) => `${l.year}|${l.semester}|${l.name}`).sort().join("");
  useEffect(() => {
    let cancelled = false;
    if (links.length === 0) {
      setLinkedFetched([]);
      return;
    }
    const load = async (force: boolean) => {
      const lists = await Promise.all(
        links.map((l) => getCourseTasks(l.year, l.semester, l.name, force).catch(() => []))
      );
      if (!cancelled) setLinkedFetched(lists.flat());
    };
    (async () => {
      await load(false);
      await load(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linksKey, getCourseTasks, homework]);
  const linkedTasks = useMemo(
    () =>
      applyEdits(linkedFetched, (t) =>
        links.some((l) => l.year === t.year && l.name === t.course)
      ).filter((t) => t.id !== FINAL_TASK_ID && links.some((l) => l.name === t.course)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linkedFetched, applyEdits, linksKey]
  );
  const shownTasks = useMemo(() => [...allTasks, ...linkedTasks], [allTasks, linkedTasks]);

  // A linked course's exam here has no task (the date and Done flag live on
  // the link), so Up next gets a stand-in row for it. Not on the calendar:
  // the day list would offer to edit or delete it as a task.
  const linkExams = useMemo<HomeworkEntry[]>(
    () =>
      links
        .filter((l) => l.finalDate)
        .map((l) => ({
          id: LINK_EXAM_ID,
          name: "Final exam",
          dueDate: l.finalDate as string,
          status: l.finalDone ? "COMPLETED" : "PENDING",
          year,
          semester: semesterKey,
          course: l.name,
          color: l.color,
        })),
    [links, year, semesterKey]
  );
  const upNextTasks = useMemo(() => [...shownTasks.filter((t) => !isLecture(t)), ...linkExams], [shownTasks, linkExams]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [calSelected, setCalSelected] = useState<string | null>(null);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskPrefillDate, setTaskPrefillDate] = useState<string | null>(null);
  const [taskEditTask, setTaskEditTask] = useState<HomeworkEntry | null>(null);
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<HomeworkEntry | null>(null);
  const [isLoadingAction, setIsLoadingAction] = useState(false);

  // External "open this day in sidebar" requests sync the highlight here.
  useEffect(() => {
    const onPick = (e: Event) => {
      const detail = (e as CustomEvent<{ date: string }>).detail;
      if (detail?.date) setCalSelected(detail.date);
    };
    window.addEventListener("oplanner:select-day", onPick);
    return () => window.removeEventListener("oplanner:select-day", onPick);
  }, []);

  const handleSaveTask = async (
    id: string | null,
    name: string,
    dueDate: string,
    status: string,
    _year: number,
    _semester: string,
    course: string,
    ignoreOverdue?: boolean,
    startTime?: string,
    endTime?: string,
    notes?: string,
    color?: string,
    lecture?: LectureFields
  ) => {
    try {
      setIsLoadingAction(true);
      const prevLocation = id && taskEditTask
        ? { year: taskEditTask.year, semester: taskEditTask.semester, course: taskEditTask.course }
        : undefined;
      // A linked course's task lives in its own semester: save it there.
      const link = links.find((l) => l.name === course);
      const target = link ? { year: link.year, semester: link.semester } : { year, semester: semesterKey };
      await addHomework(id, name, dueDate, status, target.year, target.semester, course, ignoreOverdue, prevLocation, startTime, endTime, notes, color, undefined, lecture);
      setCalSelected(dueDate);
      setTaskModalOpen(false);
      setTaskEditTask(null);
      setTaskPrefillDate(null);
      toast.success(id ? "Task updated" : "Task added", {
        description: `${name}\nDue ${dueDate} · ${course}`,
      });
    } finally {
      setIsLoadingAction(false);
    }
  };

  const linkOf = (course: string) => links.find((l) => l.name === course);

  const finalTaskOf = (course: string) =>
    linkOf(course) ? undefined : allTasks.find((t) => t.course === course && t.id === FINAL_TASK_ID);

  const handleFinalDateChange = (course: string, value: string) => {
    const next = value ? value : null;
    const link = linkOf(course);
    // A linked course's date belongs to this semester's link: setting or
    // clearing it never touches the original's final, and the row stays.
    if (link) {
      if (!onUpdateLinkedFinalDate) return;
      onUpdateLinkedFinalDate(link, next)
        .then(() => {
          toast.success(next ? "Exam date saved" : "Exam date cleared", {
            description: next
              ? `${course} · ${next}`
              : `${course} keeps its final in ${link.semester}, ${link.year}.`,
          });
        })
        .catch((err: Error) => onError(err.message || "Failed to save the exam date."));
      return;
    }
    const final = finalTaskOf(course);
    // An existing Final Exam task is edited in place (optimistic, keeps its
    // status); the homework context carries the date to the course.
    if (final) {
      if (next) {
        void addHomework(
          final.id, final.name, next, final.status, final.year, final.semester, final.course,
          final.ignoreOverdue, undefined, final.startTime, final.endTime, final.notes, final.color
        );
        toast.success("Final exam date saved", {
          description: `${course} · ${next}`,
        });
      } else {
        void removeHomework(final.id, final.year, final.semester, final.course);
        toast.success("Final exam date cleared", {
          description: `${course} has no final on the calendar.`,
        });
      }
      return;
    }
    onUpdateCourseFinalDate(course, next)
      .then(() => {
        toast.success(next ? "Final exam date saved" : "Final exam date cleared", {
          description: next ? `${course} · ${next}` : `${course} has no final on the calendar.`,
        });
      })
      .catch((err: Error) => {
        onError(err.message || "Failed to save final date.");
      });
  };

  const isEmpty = courses.length === 0;

  // Reminders are the tasks with no course.
  const reminders = allTasks.filter((t) => t.course === "reminders");
  const remindersCard = (visit?: number) => (
    <RemindersCard
      key={`${year}|${semesterKey}`}
      reminders={reminders}
      visit={visit}
      onOpen={(t) => {
        setTaskEditTask(t);
        setTaskModalOpen(true);
      }}
      onSetDone={(t, done) =>
        void addHomework(
          t.id, t.name, t.dueDate, done ? "COMPLETED" : "PENDING", t.year, t.semester, t.course,
          t.ignoreOverdue, undefined, t.startTime, t.endTime, t.notes, t.color
        )
      }
      onAdd={(name) =>
        void addHomework(null, name, toIso(new Date()), "PENDING", year, semesterKey, "reminders", false, undefined, "07:00", "23:00")
      }
    />
  );

  return (
    <div className="overview">
      <header className="overview-header">
        <div className="overview-header-title">
          <h1>{semester}</h1>
          <span className="overview-year">{year}</span>
        </div>
        {!isEmpty && (
          <div className="overview-header-actions">
            <button
              className="overview-import"
              onClick={() => fileInputRef.current?.click()}
              title="Import calendar (.ics)"
            >
              <Download size={16} />
              <span>Import calendar</span>
            </button>
            <button
              className="overview-add-course"
              onClick={() => setAddOpen(true)}
              title="Add course"
            >
              <BookPlus size={16} />
              <span>Add course</span>
            </button>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".ics,text/calendar"
          style={{ display: "none" }}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const text = await f.text();
            onImport(parseIcs(text));
          }}
        />
      </header>

      <AddCourseModal
        isOpen={addOpen}
        year={year}
        semesterKey={semesterKey}
        taken={courses.map((c) => c.name)}
        onClose={() => setAddOpen(false)}
        onAdded={(name) => {
          setAddOpen(false);
          onYearsChanged();
          onSelectCourse(name);
          toast.success(`Course “${name}” added`, {
            description: "Open it to set exams, grades and notes.",
          });
        }}
        onError={onError}
      />

      {isEmpty ? (
        <section className="ov-setup">
          {/* A faint picture of the finished overview, so the empty page
              shows what the two choices below lead to. */}
          <div className="ov-setup-ghost" aria-hidden="true">
            <div className="ov-ghost-row">
              <div className="ov-ghost-card">
                <i className="ov-ghost-line w30 tall" />
                <i className="ov-ghost-bar" />
                <div className="ov-ghost-stats">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
              <div className="ov-ghost-card">
                <i className="ov-ghost-line w20" />
                <i className="ov-ghost-line w70" />
                <i className="ov-ghost-line w55" />
              </div>
            </div>
            <div className="ov-ghost-row">
              <div className="ov-ghost-card ov-ghost-cal">
                {Array.from({ length: 35 }, (_, i) => (
                  <i key={i} />
                ))}
              </div>
              <div className="ov-ghost-card">
                <i className="ov-ghost-line w30" />
                <i className="ov-ghost-line w80" />
                <i className="ov-ghost-line w80" />
                <i className="ov-ghost-line w60" />
              </div>
            </div>
          </div>

          <div className="ov-setup-panel">
            <h2 className="ov-setup-title">Set up {semester}</h2>
            <p className="ov-setup-text">
              Bring in your courses to start tracking assignments, deadlines and finals.
            </p>
            <div className="ov-setup-choices">
              <button
                type="button"
                className="ov-choice ov-choice-primary"
                onClick={() => fileInputRef.current?.click()}
              >
                <span className="ov-choice-icon">
                  <Download size={20} strokeWidth={2} />
                </span>
                <span className="ov-choice-badge">Recommended</span>
                <span className="ov-choice-title">Import your calendar</span>
                <span className="ov-choice-text">
                  Upload the .ics from your university. Courses and deadlines appear in seconds.
                </span>
              </button>
              <button type="button" className="ov-choice" onClick={() => setAddOpen(true)}>
                <span className="ov-choice-icon">
                  <BookPlus size={20} strokeWidth={2} />
                </span>
                <span className="ov-choice-title">Add a course</span>
                <span className="ov-choice-text">Type a course name and add its tasks yourself.</span>
              </button>
            </div>
            <p className="ov-setup-foot">You can add, rename or remove courses anytime.</p>
            {reminders.length > 0 && (
              <div className="ov-setup-reminders">
                <h3>Reminders</h3>
                {remindersCard()}
              </div>
            )}
          </div>
        </section>
      ) : !loaded ? (
        <OverviewSkeleton courses={courses} />
      ) : (
        <>
          <OverviewStats
            totals={totals}
            completionPct={completionPct}
            tasks={upNextTasks}
            colorOf={(t) => {
              if (t.color) return t.color;
              const c = courses.find((co) => co.name === t.course);
              return courseColor(t.course, c?.color ?? linkOf(t.course)?.color);
            }}
            onOpenTask={(t) => {
              // A linked exam's row isn't a task: its date is set in the
              // Finals countdown.
              if (t.id === LINK_EXAM_ID) return;
              setTaskEditTask(t);
              setTaskModalOpen(true);
            }}
          />

          <div className="overview-grid">
            <section className="overview-section overview-calendar-section">
              <CourseCalendar
                hint="Tip: double-click a day to add a task."
                tasks={shownTasks}
                selectedDate={calSelected}
                onSelectDate={(d) => {
                  setCalSelected(d);
                  if (d) window.dispatchEvent(new CustomEvent("oplanner:select-day", { detail: { date: d } }));
                }}
                onCreateOnDate={(date) => {
                  const has = shownTasks.some((t) => t.dueDate === date);
                  if (has) {
                    setDayModalDate(date);
                  } else {
                    setTaskPrefillDate(date);
                    setTaskModalOpen(true);
                  }
                }}
                maxVisibleTasks={2}
                colorOf={(t) => {
                  if (t.color) return t.color; // reminder/task picked color
                  if (t.course === "reminders") return "#7c4dff";
                  const c = courses.find((co) => co.name === t.course);
                  return courseColor(t.course, c?.color ?? linkOf(t.course)?.color);
                }}
              />
            </section>
            <div className="overview-grid-right">
              <CoursesPanel
                year={year}
                semester={semester}
                byCourse={byCourse}
                courses={courses}
                onSelectCourse={onSelectCourse}
                reminders={remindersCard}
                dueReminders={reminders.filter((t) => t.status !== "COMPLETED" && t.dueDate <= toIso(new Date())).length}
              />
              <FinalsCountdown
                courses={[
                  ...courses,
                  // Every linked course is listed, dated or not: this is
                  // where its retake date is set.
                  ...links.map((l) => ({ name: l.name, color: l.color, finalDate: l.finalDate })),
                ]}
                linkedFrom={(course) => {
                  const l = linkOf(course);
                  return l ? `${l.semester}, ${l.year}` : undefined;
                }}
                onChangeFinalDate={handleFinalDateChange}
                finalStatusOf={(course) => {
                  const l = linkOf(course);
                  if (l) return l.finalDone ? "COMPLETED" : "PENDING";
                  return finalTaskOf(course)?.status;
                }}
                badgeLabel={(course) => {
                  const l = linkOf(course);
                  const done = l ? !!l.finalDone : finalTaskOf(course)?.status === "COMPLETED";
                  return done ? "Mark the exam pending" : "Mark the exam done";
                }}
                finalDateOf={(course) => finalTaskOf(course)?.dueDate}
                onOpenFinal={(course) => {
                  // The badge flips the exam between Done and Pending, with
                  // Undo. The task itself still opens from the calendar.
                  const link = linkOf(course);
                  if (!link) {
                    const final = finalTaskOf(course);
                    if (!final) return;
                    const setStatus = (status: string) =>
                      addHomework(
                        final.id, final.name, final.dueDate, status, final.year, final.semester, final.course,
                        final.ignoreOverdue, undefined, final.startTime, final.endTime, final.notes, final.color
                      );
                    const done = final.status !== "COMPLETED";
                    void setStatus(done ? "COMPLETED" : "PENDING");
                    toast.success(done ? "Exam marked done" : "Exam marked pending", {
                      description: course,
                      action: { label: "Undo", onClick: () => void setStatus(final.status) },
                    });
                    return;
                  }
                  // A linked course's exam has no task: the flag lives on
                  // the link.
                  if (!onSetLinkFinalDone) return;
                  {
                    const done = !link.finalDone;
                    onSetLinkFinalDone(link, done)
                      .then(() =>
                        toast.success(done ? "Exam marked done" : "Exam marked pending", {
                          description: course,
                          action: {
                            label: "Undo",
                            onClick: () => {
                              onSetLinkFinalDone(link, !done).catch((err: Error) =>
                                onError(err.message || "Couldn't undo that.")
                              );
                            },
                          },
                        })
                      )
                      .catch((err: Error) => onError(err.message || "Couldn't save that."));
                  }
                }}
              />
            </div>
          </div>
        </>
      )}

      <Linger>
        {taskModalOpen && (
          <Suspense fallback={null}>
            <HomeworkModal
              isOpen={taskModalOpen}
              onClose={() => {
                setTaskModalOpen(false);
                setTaskPrefillDate(null);
                setTaskEditTask(null);
              }}
              onSave={handleSaveTask}
              selectedCourseData={{ year, semester: semesterKey }}
              editHomework={taskEditTask}
              onDelete={
                taskEditTask
                  ? async () => {
                      const t = taskEditTask;
                      await removeHomework(t.id, t.year, t.semester, t.course);
                      toast.success(`Deleted “${t.name}”`, {
                        description: `Removed from ${t.course}.`,
                      });
                    }
                  : undefined
              }
              prefilledDueDate={taskPrefillDate}
              isLoading={isLoadingAction}
              // A linked course's task keeps its course: it can't move into
              // this semester's courses.
              availableCourses={
                taskEditTask && linkOf(taskEditTask.course) ? undefined : courses.map((c) => c.name)
              }
            />
          </Suspense>
        )}
      </Linger>

      <Linger>
        {dayModalDate && (
          <DayTasksModal
            isOpen={!!dayModalDate}
            date={dayModalDate}
            tasks={shownTasks.filter((t) => t.dueDate === dayModalDate)}
            showCourse
            onClose={() => setDayModalDate(null)}
            onAdd={() => {
              setTaskPrefillDate(dayModalDate);
              setDayModalDate(null);
              setTaskModalOpen(true);
            }}
            onEdit={(t) => {
              setTaskEditTask(t);
              setDayModalDate(null);
              setTaskModalOpen(true);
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
              if (dayModalDate) {
                const remaining = shownTasks.filter(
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
    </div>
  );
};

export default SemesterOverview;
