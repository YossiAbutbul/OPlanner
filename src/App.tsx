import React, { useCallback, useMemo, useState } from "react";
import { Loader2, PanelRight } from "lucide-react";
import "./css/App.css";
import Sidebar from "./components/Sidebar";
import MainContent from "./components/MainContent";
import RightSidebar from "./components/RightSidebar";
import SidebarHandle from "./components/SidebarHandle";
import Login from "./components/Login";
import PomodoroPage from "./components/PomodoroPage";

import { useAuth } from "./context/AuthContext";
import { useHomework } from "./context/HomeworkContext";
import { useYearTree } from "./hooks/useYearTree";
import { useSelection, pickSemesterForYear } from "./hooks/useSelection";
import { useCourseLink } from "./hooks/useCourseLink";
import { useOfflineToast } from "./hooks/useOfflineToast";
import { useEdgeSwipe } from "./hooks/useEdgeSwipe";
import { usePwaMobile } from "./hooks/usePwaMobile";
import { useBackButton, useBackLayer } from "./hooks/useBackButton";
import { useReminders } from "./hooks/useReminders";
import type { CourseInfo } from "./types/models";
import { addCourse } from "./utility/initializeDatabase";

// Re-export so existing consumers (Sidebar, MainContent, SemesterOverview,
// RightSidebar) keep importing these from "../App".
export type { CourseInfo, YearTreeData, CourseTab } from "./types/models";

const App: React.FC = () => {
  const { user, loading } = useAuth();
  const { fetchHomework } = useHomework();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Pomodoro is a standalone page that overlays the planner main area.
  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  // Surface online/offline transitions via toasts.
  useOfflineToast();

  // Edge-swipe gestures — installed PWA on mobile only. In a regular tab the
  // edge gesture often collides with the browser's back/forward swipe.
  // Open: swipe inward from the matching edge.
  // Close: swipe outward (any start position) when the drawer is open.
  const pwaMobile = usePwaMobile();
  useEdgeSwipe({
    enabled: pwaMobile,
    leftOpen: mobileNavOpen,
    rightOpen: mobileRightOpen,
    onOpenLeft: () => {
      setMobileRightOpen(false);
      setMobileNavOpen(true);
    },
    onOpenRight: () => {
      setMobileNavOpen(false);
      setMobileRightOpen(true);
    },
    onCloseLeft: () => setMobileNavOpen(false),
    onCloseRight: () => setMobileRightOpen(false),
  });

  useBackLayer(mobileNavOpen, () => setMobileNavOpen(false));
  useBackLayer(mobileRightOpen, () => setMobileRightOpen(false));

  const bustHomeworkCache = useCallback(
    async (year: number, semester: string, course: string) => {
      await fetchHomework(year, semester, course, true);
    },
    [fetchHomework]
  );

  const tree = useYearTree(user, bustHomeworkCache);
  const sel = useSelection(user, tree.years);

  useBackButton(() => {
    if (pomodoroOpen) setPomodoroOpen(false);
    else if (sel.selectedCourse) sel.setSelectedCourse(null);
    else return false;
    return true;
  });

  // Desktop reminder engine: scans the selected semester for upcoming exams
  // and tasks, firing OS notifications while the app is open.
  useReminders({
    years: tree.years,
    selectedYear: sel.selectedYear,
    selectedSemester: sel.selectedSemester,
  });
  const handleDeleteYear = useCallback(
    async (year: number) => {
      const ok = await tree.handleDeleteYear(year);
      if (!ok) return;
      if (sel.selectedYear === year) {
        const remaining = tree.years.filter((y) => y.year !== year);
        if (remaining.length > 0) {
          const next = remaining.reduce((a, b) => (a.year > b.year ? a : b));
          sel.setSelectedYear(next.year);
          sel.setSelectedSemester(pickSemesterForYear(user?.uid ?? null, next));
          sel.setSelectedCourse(null);
        } else {
          sel.setSelectedYear(null);
          sel.setSelectedSemester(null);
          sel.setSelectedCourse(null);
        }
      }
    },
    [tree, sel, user]
  );

  const { setSelectedYear, setSelectedSemester, setSelectedCourse } = sel;
  const goToCourse = useCallback(
    (year: number, semesterKey: string, course: string) => {
      const target = tree.years.find((y) => y.year === year);
      const sem = target?.semesters.find((s) => s.key === semesterKey);
      if (!sem) return;
      setPomodoroOpen(false);
      setSelectedYear(year);
      setSelectedSemester(sem.name);
      setSelectedCourse(course);
    },
    [tree.years, setSelectedYear, setSelectedSemester, setSelectedCourse]
  );
  useCourseLink(tree.years, goToCourse);

  const currentYear = tree.years.find((y) => y.year === sel.selectedYear) || null;
  const currentSemester =
    currentYear?.semesters.find((s) => s.name === sel.selectedSemester) || null;
  const semesterCourses: CourseInfo[] = currentSemester?.courses ?? [];
  const semesterLinks = useMemo(() => currentSemester?.links ?? [], [currentSemester]);

  // A linked course opens the original: every read and write goes to the
  // semester that owns the data.
  const activeTab = useMemo(() => {
    if (sel.selectedYear === null || !sel.selectedSemester || !sel.selectedCourse) return null;
    const link = semesterLinks.find((l) => l.name === sel.selectedCourse);
    return link
      ? { year: link.year, semester: link.semester, course: link.name }
      : { year: sel.selectedYear, semester: sel.selectedSemester, course: sel.selectedCourse };
  }, [sel.selectedYear, sel.selectedSemester, sel.selectedCourse, semesterLinks]);

  if (loading) {
    return (
      <div className="app-loading">
        <img src="./Logo.svg" alt="" className="app-loading-logo" />
        <div className="app-loading-text">OPlanner</div>
        <div className="app-loading-spinner">
          <Loader2 className="app-loading-spin" size={28} />
        </div>
      </div>
    );
  }

  // Dev only: ?preview=login shows the landing page while signed in.
  const previewLogin = import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "login";
  if (!user || previewLogin) return <Login />;

  return (
    <div className="app-container">
      <div className="mobile-topbar">
        <button
          className="mobile-nav-toggle"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open menu"
        >
          <span /><span /><span />
        </button>
        <img src="./Logo.svg" alt="" className="mobile-topbar-logo" />
        <span className="mobile-topbar-name">OPlanner</span>
        <button
          className="mobile-right-toggle"
          onClick={() => setMobileRightOpen(true)}
          aria-label="Open day panel"
        >
          <PanelRight size={22} />
        </button>
      </div>
      {(mobileNavOpen || mobileRightOpen) && (
        <div
          className="mobile-nav-backdrop"
          onClick={() => {
            setMobileNavOpen(false);
            setMobileRightOpen(false);
          }}
        />
      )}
      <Sidebar
        selectedYear={sel.selectedYear}
        selectedSemester={sel.selectedSemester}
        selectedCourse={sel.selectedCourse}
        courses={semesterCourses}
        links={semesterLinks}
        years={tree.years}
        onLinkCourse={tree.handleLinkCourse}
        onUnlinkCourse={tree.handleUnlinkCourse}
        onGoToCourse={goToCourse}
        onSelectCourse={(c) => { setPomodoroOpen(false); sel.setSelectedCourse(c); }}
        onReorderCourses={tree.handleReorderCourses}
        onYearsChanged={tree.refreshYears}
        onAddYear={tree.handleAddYear}
        addingYear={tree.addingYear}
        treeLoading={tree.treeLoading}
        onUpdateCourseColor={tree.handleUpdateCourseColor}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        pomodoroActive={pomodoroOpen}
        onOpenPomodoro={() => setPomodoroOpen((o) => !o)}
      />
      <SidebarHandle side="left" />
      {pomodoroOpen ? (
        <div className="main-layout">
          <div className="main-content">
            <PomodoroPage />
          </div>
        </div>
      ) : (
      <MainContent
        years={tree.years}
        addingYear={tree.addingYear}
        treeLoading={tree.treeLoading}
        loadError={tree.loadError}
        onAddYear={tree.handleAddYear}
        selectedYear={sel.selectedYear}
        selectedSemester={sel.selectedSemester}
        onSelectYear={sel.selectYear}
        onSelectSemester={sel.selectSemester}
        onSelectCourse={sel.setSelectedCourse}
        onYearsChanged={tree.refreshYears}
        onDeleteYear={handleDeleteYear}
        onUpdateYearColor={tree.handleUpdateYearColor}
        onUpdateSemesterColor={tree.handleUpdateSemesterColor}
        onUpdateCourseColor={tree.handleUpdateCourseColor}
        onUpdateCourseFinalDate={tree.handleUpdateCourseFinalDate}
        onUpdateLinkFinalDate={tree.handleUpdateLinkFinalDate}
        onSetLinkFinalDone={tree.handleSetLinkFinalDone}
        activeTab={activeTab}
        onCloseMobile={() => setMobileNavOpen(false)}
      />
      )}
      <SidebarHandle side="right" />
      <RightSidebar
        years={tree.years}
        selectedYear={sel.selectedYear}
        selectedSemester={sel.selectedSemester}
        selectedCourse={sel.selectedCourse}
        mobileOpen={mobileRightOpen}
        onAddCourse={async (year, semesterKey, name, finalDate) => {
          if (!(await addCourse(year, semesterKey, name))) throw new Error("Couldn't add the course");
          await tree.refreshYears();
          // Same path as setting the date in the app, so the Final Exam task
          // and the finals countdown follow.
          if (finalDate) await tree.handleUpdateCourseFinalDate(year, semesterKey, name, finalDate);
        }}
      />
    </div>
  );
};

export default App;
