import { useEffect } from "react";
import type { YearTreeData } from "../types/models";

// Links into the app, as Claude gives them (server/mcp.ts):
// ?course=2026/Semester A/Calculus opens that course.
const PARAM = "course";

export const parseCourseLink = (search: string): { year: number; semester: string; course: string } | null => {
  const [year, semester, ...course] = (new URLSearchParams(search).get(PARAM) ?? "").split("/");
  return /^\d{4}$/.test(year) && semester && course.length ? { year: Number(year), semester, course: course.join("/") } : null;
};

// Opens the linked course once it's in the tree, then drops it from the
// address so a reload doesn't jump back.
export const useCourseLink = (
  years: YearTreeData[],
  goToCourse: (year: number, semesterKey: string, course: string) => void
) => {
  useEffect(() => {
    const link = parseCourseLink(location.search);
    const found =
      link &&
      years
        .find((y) => y.year === link.year)
        ?.semesters.find((s) => s.key === link.semester)
        ?.courses.some((c) => c.name === link.course);
    if (!link || !found) return;
    const url = new URL(location.href);
    url.searchParams.delete(PARAM);
    history.replaceState(history.state, "", url);
    goToCourse(link.year, link.semester, link.course);
  }, [years, goToCourse]);
};
