import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RemindersCard from "./RemindersCard";
import type { HomeworkEntry } from "../../types/models";

const r = (id: string, dueDate: string, status = "PENDING"): HomeworkEntry => ({
  id, name: id, dueDate, status, year: 2027, semester: "Semester A", course: "reminders",
  startTime: "07:00", endTime: "23:00",
});
const onOpen = vi.fn(), onSetDone = vi.fn(), onAdd = vi.fn();
const card = (list: HomeworkEntry[], visit = 0) => <RemindersCard visit={visit} reminders={list} onOpen={onOpen} onSetDone={onSetDone} onAdd={onAdd} />;
const boxes = () => screen.getAllByRole("checkbox").map((b) => b.getAttribute("aria-label"));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 12), toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RemindersCard", () => {
  it("lists open reminders by date, then the finished ones", () => {
    render(card([r("later", "2027-01-09"), r("late", "2026-12-28"), r("old", "2026-12-01", "COMPLETED")]));
    expect(boxes()).toEqual(["Done: late", "Done: later", "Done: old"]);
    expect(screen.getByText("Overdue")).toBeTruthy();
  });

  it("ticks and unticks in place, and re-sorts once the card is left", () => {
    const { rerender } = render(card([r("a", "2027-01-01"), r("b", "2027-01-02")]));
    fireEvent.click(screen.getByLabelText("Done: a"));
    expect(onSetDone).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), true);
    const after = [r("a", "2027-01-01", "COMPLETED"), r("b", "2027-01-02")];
    rerender(card(after));
    expect(boxes()).toEqual(["Done: a", "Done: b"]);
    fireEvent.click(screen.getByLabelText("Done: a"));
    expect(onSetDone).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a" }), false);
    rerender(card(after, 1));
    expect(boxes()).toEqual(["Done: b", "Done: a"]);
  });

  it("adds by name and ignores an empty one", () => {
    render(card([]));
    const input = screen.getByLabelText("New reminder for today");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.submit(input.closest("form")!);
    expect(onAdd).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: " Call the library " } });
    fireEvent.click(screen.getByRole("button", { name: "Add reminder" }));
    expect(onAdd).toHaveBeenCalledWith("Call the library");
    expect((input as HTMLInputElement).value).toBe("");
  });

  it("opens a reminder for editing", () => {
    render(card([r("a", "2027-01-01")]));
    fireEvent.click(screen.getByText("a"));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });
});
