import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import NotesEditor from "./NotesEditor";

const show = (value: string) => {
  const onChange = vi.fn();
  const { container } = render(<NotesEditor value={value} onChange={onChange} inlineToolbar />);
  return { onChange, doc: container.querySelector(".ProseMirror")! };
};

describe("NotesEditor direction", () => {
  it("gives each paragraph the direction of its first letter, and an empty one the last one's", () => {
    const { doc } = show("<p>1. שלום world</p><p></p><p>Hello עולם</p>");
    expect([...doc.querySelectorAll("p")].map((p) => p.getAttribute("dir"))).toEqual(["rtl", "rtl", "ltr"]);
  });

  it("puts a Hebrew list's bullets on the right", () => {
    const { doc } = show("<ul><li><p>אחד</p></li><li><p>two</p></li></ul>");
    expect(doc.querySelector("ul")).toHaveAttribute("dir", "rtl");
    expect([...doc.querySelectorAll("li")].map((li) => li.getAttribute("dir"))).toEqual(["rtl", "ltr"]);
  });

  it("stores a direction only once it's picked", () => {
    const { onChange } = show("<p>שלום</p>");
    expect(screen.getByRole("button", { name: "Right-to-left" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Left-to-right" }));
    expect(onChange).toHaveBeenLastCalledWith('<p dir="ltr">שלום</p>');
  });
});

describe("NotesEditor toolbar", () => {
  it("sets a paragraph's style and takes it back", () => {
    const { onChange } = show("<p>hi</p>");
    const pick = (name: string) => {
      fireEvent.click(screen.getByRole("button", { name: "Text style" }));
      fireEvent.click(screen.getByRole("option", { name }));
    };
    pick("Heading 3");
    expect(onChange.mock.lastCall![0]).toContain("<h3>hi</h3>");
    pick("Quote");
    expect(onChange.mock.lastCall![0]).toContain("<blockquote><p>hi</p></blockquote>");
    pick("Normal text");
    expect(onChange.mock.lastCall![0]).toMatch(/^<p>hi<\/p>/);
  });

  it("adds a link where the caret is", () => {
    const { onChange } = show("<p></p>");
    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    fireEvent.change(screen.getByLabelText("Link address"), { target: { value: "moodle.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onChange.mock.lastCall![0]).toContain('href="https://moodle.com"');
  });
});
