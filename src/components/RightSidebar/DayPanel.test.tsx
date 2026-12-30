import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import DayPanel from "./DayPanel";

const show = () => {
  const props = {
    dayDate: "2026-12-30",
    onChangeDayDate: vi.fn(),
    dayTasks: [],
    dayBlocks: [{ id: "a", date: "2026-12-30", startTime: "10:00", endTime: "11:00", title: "Study" }],
    colorForTask: () => "#7c4dff",
    colorForBlock: () => "#7c4dff",
    onTaskClick: vi.fn(),
    onBlockClick: vi.fn(),
    onSlotDblClick: vi.fn(),
    onCommitTaskDrag: vi.fn(),
    onCommitBlockDrag: vi.fn(),
  };
  render(<DayPanel {...props} />);
  return { ...props, block: screen.getByText("Study").closest<HTMLElement>(".rs-day-event")! };
};

const at = (pointerType: string, clientY: number) => ({ pointerType, clientY, pointerId: 1, button: 0 });
const tap = (el: HTMLElement) => {
  fireEvent.pointerDown(el, at("touch", 0));
  fireEvent.pointerUp(el, at("touch", 0));
  fireEvent.click(el);
};
const drag = (el: Element, pointerType: string, by: number, end: "pointerUp" | "pointerCancel" = "pointerUp") => {
  fireEvent.pointerDown(el, at(pointerType, 0));
  fireEvent.pointerMove(window, at(pointerType, by));
  fireEvent[end](window, at(pointerType, by));
};

describe("DayPanel on touch", () => {
  it("selects a block on a tap, stretches it by its edge, and opens it on a second tap", () => {
    const { block, onCommitBlockDrag, onBlockClick } = show();
    const edge = block.querySelector(".rs-day-event-resize-bottom")!;

    // Not selected yet: this could be the start of a scroll.
    drag(edge, "touch", 64);
    drag(block, "touch", 64);
    expect(onCommitBlockDrag).not.toHaveBeenCalled();

    tap(block);
    expect(block).toHaveClass("is-selected");
    expect(onBlockClick).not.toHaveBeenCalled();

    drag(edge, "touch", 64);
    expect(onCommitBlockDrag).toHaveBeenCalledWith(expect.objectContaining({ newStart: "10:00", newEnd: "12:00" }));

    tap(block);
    expect(onBlockClick).toHaveBeenCalledOnce();
  });

  it("saves nothing when the drag is cut off, and lets go of the block on a tap elsewhere", () => {
    const { block, onCommitBlockDrag } = show();
    tap(block);
    drag(block, "touch", 64, "pointerCancel");
    expect(onCommitBlockDrag).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body, at("touch", 0));
    expect(block).not.toHaveClass("is-selected");
  });
});

describe("DayPanel with a mouse", () => {
  it("still moves a block right away", () => {
    const { block, onCommitBlockDrag } = show();
    drag(block, "mouse", 64);
    expect(onCommitBlockDrag).toHaveBeenCalledWith(expect.objectContaining({ newStart: "11:00", newEnd: "12:00" }));
  });
});
