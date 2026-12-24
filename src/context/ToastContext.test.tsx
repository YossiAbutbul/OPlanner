import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { ToastProvider, useToast, useToastQueue } from "./ToastContext";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <ToastProvider>{children}</ToastProvider>
);

// The API and the queue come from separate contexts.
const renderToast = () =>
  renderHook(() => ({ api: useToast(), toasts: useToastQueue() }), { wrapper });

describe("ToastContext", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("throws if useToast used outside provider", () => {
    expect(() => renderHook(() => useToast())).toThrow(/within ToastProvider/);
  });

  it("queues success/error/info with their kind, message and description", () => {
    const { result } = renderToast();

    act(() => void result.current.api.success("yay", { description: "line" }));
    act(() => void result.current.api.error("oh no"));
    act(() => void result.current.api.info("fyi"));

    expect(result.current.toasts.map((t) => [t.kind, t.message])).toEqual([
      ["success", "yay"],
      ["error", "oh no"],
      ["info", "fyi"],
    ]);
    expect(result.current.toasts[0].description).toBe("line");
  });

  it("auto-dismisses after 4.5s, errors after 6s, sticky toasts never", () => {
    const { result } = renderToast();

    act(() => void result.current.api.success("a"));
    act(() => void result.current.api.error("b"));
    act(() => void result.current.api.info("c", { sticky: true }));

    act(() => void vi.advanceTimersByTime(4600));
    expect(result.current.toasts.map((t) => t.message)).toEqual(["b", "c"]);
    act(() => void vi.advanceTimersByTime(1500));
    expect(result.current.toasts.map((t) => t.message)).toEqual(["c"]);
    act(() => void vi.advanceTimersByTime(60_000));
    expect(result.current.toasts.map((t) => t.message)).toEqual(["c"]);
  });

  it("pause freezes every countdown and resume runs out the time left", () => {
    const { result } = renderToast();

    act(() => void result.current.api.success("a"));
    act(() => void vi.advanceTimersByTime(3000));
    act(() => result.current.api.pause());
    // Pushed while paused: it waits too, with its full time ahead of it.
    act(() => void result.current.api.success("b"));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(result.current.toasts.map((t) => t.message)).toEqual(["a", "b"]);

    act(() => result.current.api.resume());
    act(() => void vi.advanceTimersByTime(1400));
    expect(result.current.toasts.map((t) => t.message)).toEqual(["a", "b"]);
    act(() => void vi.advanceTimersByTime(200));
    expect(result.current.toasts.map((t) => t.message)).toEqual(["b"]);
    act(() => void vi.advanceTimersByTime(3000));
    expect(result.current.toasts).toEqual([]);
  });

  it("keeps an action on the toast", () => {
    const { result } = renderToast();
    const onClick = vi.fn();

    act(() => void result.current.api.info("Chat cleared", { action: { label: "Undo", onClick } }));

    const action = result.current.toasts[0].action!;
    expect(action.label).toBe("Undo");
    action.onClick();
    expect(onClick).toHaveBeenCalled();
  });

  it("coalesces an identical toast instead of stacking a second one", () => {
    const { result } = renderToast();

    act(() => void result.current.api.success("Notes saved"));
    act(() => void result.current.api.success("Notes saved"));
    expect(result.current.toasts).toHaveLength(1);

    // A different message is its own toast, not a replacement.
    act(() => void result.current.api.success("Links saved"));
    expect(result.current.toasts).toHaveLength(2);
  });

  it("a coalesced toast gets a fresh timer, not its twin's", () => {
    const { result } = renderToast();

    act(() => void result.current.api.success("Notes saved"));
    act(() => void vi.advanceTimersByTime(3000));
    act(() => void result.current.api.success("Notes saved"));
    act(() => void vi.advanceTimersByTime(3000));
    expect(result.current.toasts).toHaveLength(1);
  });

  it("caps the stack at three, evicting the oldest transient toast first", () => {
    const { result } = renderToast();

    act(() => void result.current.api.info("prompt", { sticky: true }));
    act(() => void result.current.api.success("1"));
    act(() => void result.current.api.success("2"));
    act(() => void result.current.api.success("3"));

    expect(result.current.toasts.map((t) => t.message)).toEqual(["prompt", "2", "3"]);
  });

  it("dismiss removes a toast by id", () => {
    const { result } = renderToast();
    let id = "";
    act(() => {
      id = result.current.api.success("Notes saved");
    });
    act(() => result.current.api.dismiss(id));
    expect(result.current.toasts).toEqual([]);
  });

  // Callers pass success/error/info into effect dependency arrays. If a queued
  // toast reshaped the API, PwaReloadPrompt's effect would re-run, dismiss its
  // prompt and push it again without end (React error #185).
  it("keeps the API identical across a push", () => {
    const { result } = renderToast();
    const before = result.current.api;

    act(() => void result.current.api.success("Task updated"));

    expect(result.current.toasts).toHaveLength(1);
    expect(result.current.api).toBe(before);
  });
});

// Phone, tab or installed PWA: transient toasts are dropped, and only
// prompts that wait for an answer reach the list.
describe("ToastContext on a phone", () => {
  const realScreen = { width: window.screen.width, height: window.screen.height };
  const setScreen = (width: number, height: number) => {
    Object.defineProperty(window.screen, "width", { value: width, configurable: true });
    Object.defineProperty(window.screen, "height", { value: height, configurable: true });
  };

  beforeEach(() => {
    // A phone's screen: its shorter side is what makes it a phone.
    setScreen(390, 844);
  });

  afterEach(() => {
    setScreen(realScreen.width, realScreen.height);
  });

  it("drops transient toasts instead of showing them", () => {
    const { result } = renderToast();

    let id = "x";
    act(() => {
      id = result.current.api.success("Task updated", { description: "Due tomorrow" });
    });
    act(() => void result.current.api.error("Couldn't save"));

    expect(id).toBe("");
    expect(result.current.toasts).toEqual([]);
  });

  it("keeps a sticky prompt in its own list and dismisses it by id", () => {
    const { result } = renderToast();
    const onClick = vi.fn();

    let id = "";
    act(() => {
      id = result.current.api.info("Update available", {
        description: "Version 9.9.9 is ready.",
        sticky: true,
        action: { label: "Update", onClick },
      });
    });

    expect(result.current.toasts).toHaveLength(1);
    expect(result.current.toasts[0]).toMatchObject({
      id,
      kind: "info",
      message: "Update available",
      description: "Version 9.9.9 is ready.",
      sticky: true,
    });

    act(() => result.current.api.dismiss(id));
    expect(result.current.toasts).toEqual([]);
  });

  it("replaces an identical prompt rather than stacking a second one", () => {
    const { result } = renderToast();

    act(() => void result.current.api.info("Update available", { sticky: true }));
    act(() => void result.current.api.info("Update available", { sticky: true }));

    expect(result.current.toasts).toHaveLength(1);
  });

  // Callers pass success/error/info into effect dependency arrays. If a queued
  // toast reshaped the API, PwaReloadPrompt's effect would re-run, dismiss its
  // prompt and push it again without end (React error #185).
  it("keeps the API identical across a push, so effects that depend on it don't re-run", () => {
    const { result } = renderToast();
    const before = result.current.api;

    act(() => void result.current.api.info("Update available", { sticky: true }));

    expect(result.current.toasts).toHaveLength(1);
    expect(result.current.api).toBe(before);
    expect(result.current.api.info).toBe(before.info);
  });
});
