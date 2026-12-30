import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UpdateRow from "./UpdateRow";

const update = vi.hoisted(() => ({
  version: "1.0.0",
  needRefresh: false,
  nextVersion: null as string | null,
  applyUpdate: vi.fn(),
  checkForUpdates: vi.fn(),
}));
vi.mock("../context/UpdateContext", () => ({ useUpdate: () => update }));

const row = () => screen.getByRole("button");
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  update.needRefresh = false;
});
afterEach(() => vi.useRealTimers());

describe("UpdateRow", () => {
  it("turns at least once, answers, then goes back", async () => {
    update.checkForUpdates.mockResolvedValue("current");
    render(<UpdateRow />);
    fireEvent.click(row());
    fireEvent.click(row());
    await pass(600);
    expect(row()).toHaveAttribute("data-phase", "checking");
    await pass(150);
    expect(row()).toHaveAttribute("data-phase", "ok");
    expect(screen.getByRole("status")).toHaveTextContent("Up to date");
    expect(update.checkForUpdates).toHaveBeenCalledTimes(1);
    await pass(3600);
    expect(row()).toHaveAttribute("data-phase", "idle");
  });

  it("says when it couldn't check", async () => {
    update.checkForUpdates.mockResolvedValue("offline");
    render(<UpdateRow />);
    fireEvent.click(row());
    await pass(800);
    expect(row()).toHaveAttribute("data-phase", "err");
  });

  it("applies an update that's waiting", () => {
    update.needRefresh = true;
    render(<UpdateRow />);
    fireEvent.click(row());
    expect(update.applyUpdate).toHaveBeenCalled();
  });
});
