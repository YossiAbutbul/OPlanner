import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SidebarHandle from "./SidebarHandle";
import type { Side } from "../utility/sidebarWidth";

const root = document.documentElement;
const shown = (side: Side) => root.style.getPropertyValue(`--sidebar-${side}-set`);
const saved = (side: Side) => localStorage.getItem(`oplanner:sidebar-${side}`);

beforeEach(() => {
  localStorage.clear();
  root.removeAttribute("style");
  window.innerWidth = 1600;
  Element.prototype.setPointerCapture = vi.fn();
});

const show = (side: Side) => {
  const bar = <aside style={{ width: 250 }} />;
  render(
    <div>
      {side === "left" && bar}
      <SidebarHandle side={side} />
      {side === "right" && bar}
    </div>
  );
  return screen.getByRole("separator");
};
const pull = (handle: HTMLElement, by: number) => {
  fireEvent.pointerDown(handle, { button: 0, clientX: 500 });
  if (by) fireEvent.pointerMove(handle, { clientX: 500 + by });
  fireEvent.lostPointerCapture(handle);
};

describe("SidebarHandle", () => {
  it("follows the pointer, and keeps the width", () => {
    pull(show("left"), 40);
    expect(shown("left")).toBe("290px");
    expect(saved("left")).toBe("290");
    expect(root.dataset.resizing).toBeUndefined();
  });

  it("grows the right one towards the page", () => {
    pull(show("right"), -100);
    expect(shown("right")).toBe("350px");
  });

  it("stops at the limits, tighter in a small window", () => {
    const handle = show("left");
    pull(handle, 900);
    expect(shown("left")).toBe("360px");
    pull(handle, -900);
    expect(shown("left")).toBe("200px");
    window.innerWidth = 1100;
    pull(handle, 900);
    expect(shown("left")).toBe("264px");
  });

  it("changes nothing on a plain click, and resets on a double click", () => {
    const handle = show("left");
    pull(handle, 0);
    expect(saved("left")).toBeNull();
    pull(handle, 40);
    fireEvent.doubleClick(handle);
    expect(shown("left")).toBe("");
    expect(saved("left")).toBeNull();
  });

  it("works from the keyboard", () => {
    const handle = show("right");
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(shown("right")).toBe("266px");
    expect(handle).toHaveAttribute("aria-valuenow", "266");
  });

  it("starts at the saved width, unless it's nonsense", async () => {
    localStorage.setItem("oplanner:sidebar-left", "300");
    localStorage.setItem("oplanner:sidebar-right", "9000");
    vi.resetModules();
    await import("../utility/sidebarWidth");
    expect(shown("left")).toBe("300px");
    expect(shown("right")).toBe("");
  });
});
