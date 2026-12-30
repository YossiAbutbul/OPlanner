import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CourseEditModal from "./CourseEditModal";
import TimeBlockModal from "./TimeBlockModal";

vi.mock("../firebase", () => ({ db: {}, auth: {}, requireUid: () => "u1" }));

describe("field errors", () => {
  const course = {
    isOpen: true, currentName: "Algebra", currentColor: "#7c4dff", hasExplicitColor: true,
    taken: ["Physics"], onClose: vi.fn(),
  };

  it("says what's wrong only on save, puts the cursor there, and clears once fixed", async () => {
    const onSave = vi.fn();
    render(<CourseEditModal {...course} onSave={onSave} />);
    const name = screen.getByLabelText("Name");
    fireEvent.change(name, { target: { value: "" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name");
    expect(name).toHaveFocus();
    expect(name).toHaveAccessibleDescription("Enter a name");
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(name, { target: { value: "Calculus" } });
    expect(name).not.toHaveAttribute("aria-invalid");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("Calculus", "#7c4dff"));
  });

  it.each([
    ["physics", "Already in this semester"],
    ["a/b", "Can't contain /"],
    ["x".repeat(101), "Up to 100 characters"],
  ])("refuses the course name %s", (value, error) => {
    const onSave = vi.fn();
    render(<CourseEditModal {...course} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent(error);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("points at every missing field at once, and starts clean next time", () => {
    const onSave = vi.fn();
    const props = { onClose: vi.fn(), onSave };
    const { rerender } = render(<TimeBlockModal isOpen {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getAllByRole("alert").map((e) => e.textContent)).toEqual(["Enter a title", "Pick a date"]);
    expect(onSave).not.toHaveBeenCalled();

    rerender(<TimeBlockModal isOpen={false} {...props} />);
    rerender(<TimeBlockModal isOpen {...props} />);
    expect(screen.getByLabelText("Title")).not.toHaveAttribute("aria-invalid");
  });
});
