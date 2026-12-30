import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCourseLink, useCourseLink } from "./useCourseLink";
import type { YearTreeData } from "../types/models";

const tree = (course: string) =>
  [{ year: 2026, semesters: [{ key: "a", name: "Semester A", courses: [{ name: course }] }] }] as unknown as YearTreeData[];

afterEach(() => history.replaceState(null, "", "/"));

describe("course links", () => {
  it("reads only a full link", () => {
    expect(parseCourseLink(`?course=${encodeURIComponent("2026/a/אלגברה 1")}`)).toEqual({ year: 2026, semester: "a", course: "אלגברה 1" });
    for (const bad of ["", "?course=", "?course=2026/a", "?course=x/a/b"]) expect(parseCourseLink(bad)).toBeNull();
  });

  it("opens the course once it's loaded, and clears the address", () => {
    history.replaceState(null, "", "/?course=2026/a/Calculus&keep=1");
    const go = vi.fn();
    const { rerender } = renderHook(({ years }) => useCourseLink(years, go), { initialProps: { years: [] as YearTreeData[] } });
    rerender({ years: tree("Other") });
    expect(go).not.toHaveBeenCalled();
    rerender({ years: tree("Calculus") });
    rerender({ years: tree("Calculus") });
    expect(go).toHaveBeenCalledExactlyOnceWith(2026, "a", "Calculus");
    expect(location.search).toBe("?keep=1");
  });
});
