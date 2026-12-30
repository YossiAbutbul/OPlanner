import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import ToastList from "./ToastList";
import { ToastProvider, useToast, useToastQueue } from "../context/ToastContext";

// Every environment the app runs in. The screen is what usePhoneToasts reads;
// the window and the installed-PWA flag are set too, to prove neither one
// changes the answer.
interface Env {
  name: string;
  // Device screen, in CSS pixels, as held when the test runs.
  screen: [number, number];
  // Browser window; can differ from the screen (a small desktop window).
  window: [number, number];
  standalone: boolean;
  // Whether transient toasts show; a phone drops them.
  transient: boolean;
}

const ENVS: Env[] = [
  { name: "desktop browser tab", screen: [1920, 1080], window: [1440, 900], standalone: false, transient: true },
  { name: "small desktop window", screen: [1920, 1080], window: [420, 380], standalone: false, transient: true },
  { name: "installed PWA on a desktop", screen: [1920, 1080], window: [1440, 900], standalone: true, transient: true },
  { name: "tablet browser tab", screen: [768, 1024], window: [768, 1024], standalone: false, transient: true },
  { name: "installed PWA on a tablet", screen: [768, 1024], window: [768, 1024], standalone: true, transient: true },
  { name: "phone browser tab", screen: [390, 844], window: [390, 664], standalone: false, transient: false },
  { name: "phone browser tab in landscape", screen: [844, 390], window: [844, 300], standalone: false, transient: false },
  { name: "installed PWA on a phone", screen: [390, 844], window: [390, 844], standalone: true, transient: false },
  { name: "installed PWA on a phone in landscape", screen: [844, 390], window: [844, 390], standalone: true, transient: false },
];

const setDim = (target: object, key: string, value: number | boolean | undefined) =>
  Object.defineProperty(target, key, { value, configurable: true });

const applyEnv = (env: Env) => {
  setDim(window.screen, "width", env.screen[0]);
  setDim(window.screen, "height", env.screen[1]);
  setDim(window, "innerWidth", env.window[0]);
  setDim(window, "innerHeight", env.window[1]);
  setDim(window.navigator, "standalone", env.standalone || undefined);
  window.matchMedia = ((query: string) => ({
    matches: query === "(display-mode: standalone)" ? env.standalone : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
};

// Fires toasts from inside the provider, driven by clicks so nothing is
// assigned to module scope during render.
const TRANSIENT = "fire transient";
const PROMPT = "fire prompt";
const Pusher: React.FC = () => {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast.success("Task updated", { description: "Due tomorrow" })}>
        {TRANSIENT}
      </button>
      <button
        onClick={() =>
          toast.info("Update available", {
            description: "Version 9.9.9 is ready. Reload to get it.",
            sticky: true,
            action: { label: "Update", onClick: () => {} },
          })
        }
      >
        {PROMPT}
      </button>
    </>
  );
};

const mount = () =>
  render(
    <ToastProvider>
      <ToastList />
      <Pusher />
    </ToastProvider>
  );

// The list portals into document.body, so it is queried there.
const plainToasts = () => document.body.querySelectorAll(".toast");

describe("toasts in each environment", () => {
  const realMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  for (const env of ENVS) {
    it(`${env.name} ${env.transient ? "shows" : "drops"} a transient toast`, () => {
      applyEnv(env);
      mount();

      fireEvent.click(screen.getByText(TRANSIENT));

      if (env.transient) {
        expect(plainToasts()).toHaveLength(1);
        expect(screen.getByText("Task updated")).toBeInTheDocument();
        expect(screen.getByText("Due tomorrow")).toBeInTheDocument();
      } else {
        expect(plainToasts()).toHaveLength(0);
      }
    });

    it(`${env.name} shows the update prompt`, () => {
      applyEnv(env);
      mount();

      fireEvent.click(screen.getByText(PROMPT));

      expect(plainToasts()).toHaveLength(1);
      expect(screen.getByText("Update available")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Update" })).toBeInTheDocument();
    });
  }
});

describe("ToastList", () => {
  const realMatchMedia = window.matchMedia;
  // A desktop, so transient toasts show.
  beforeEach(() => applyEnv(ENVS[0]));
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  it("puts each description line on its own line, with its own direction", () => {
    render(
      <ToastProvider>
        <ToastList />
        <Multi />
      </ToastProvider>
    );
    fireEvent.click(screen.getByText("fire multi"));
    const lines = document.body.querySelectorAll(".toast-desc");
    expect(Array.from(lines, (l) => l.textContent)).toEqual(["מפגש", "Due 2026-12-13 · Course"]);
    lines.forEach((l) => expect(l.getAttribute("dir")).toBe("auto"));
  });

  it("closes a toast from its close button", async () => {
    render(
      <ToastProvider>
        <ToastList />
        <Multi />
      </ToastProvider>
    );
    fireEvent.click(screen.getByText("fire multi"));
    expect(plainToasts()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
    // The node goes once its exit animation has run.
    await waitFor(() => expect(screen.queryByText("Task added")).toBeNull());
  });
});

// The queue is what auto-dismiss empties; the node itself outlives it by an
// exit animation, so these read the queue.
describe("hovering a toast", () => {
  const realMatchMedia = window.matchMedia;
  beforeEach(() => {
    applyEnv(ENVS[0]);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = realMatchMedia;
  });

  const mountQueue = () =>
    render(
      <ToastProvider>
        <ToastList />
        <Multi />
        <Pusher />
        <Queue />
      </ToastProvider>
    );
  const queued = () => screen.getByTestId("queue").textContent;
  const toastOf = (text: string) => screen.getByText(text, { selector: ".toast-msg" }).closest(".toast")!;
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  it("stops the countdown, and finishes it once the pointer leaves", () => {
    mountQueue();
    fireEvent.click(screen.getByText("fire multi"));
    wait(3000);

    fireEvent.pointerEnter(toastOf("Task added"));
    expect(document.body.querySelector(".toast-stack-held")).not.toBeNull();
    wait(60_000);
    expect(queued()).toBe("Task added");

    fireEvent.pointerLeave(toastOf("Task added"));
    expect(document.body.querySelector(".toast-stack-held")).toBeNull();
    wait(1400);
    expect(queued()).toBe("Task added");
    wait(200);
    expect(queued()).toBe("");
  });

  it("holds the toasts next to it too", () => {
    mountQueue();
    fireEvent.click(screen.getByText("fire multi"));
    fireEvent.click(screen.getByText(TRANSIENT));

    fireEvent.pointerEnter(toastOf("Task updated"));
    wait(60_000);
    expect(queued()).toBe("Task added,Task updated");
  });

  it("shows only the newest, with a count, until the stack is held", () => {
    mountQueue();
    fireEvent.click(screen.getByText("fire multi"));
    fireEvent.click(screen.getByText(TRANSIENT));
    expect(toastOf("Task added")).toHaveClass("toast-behind");
    expect(toastOf("Task updated")).not.toHaveClass("toast-behind");
    expect(screen.getByLabelText("1 more")).toHaveTextContent("+1");

    fireEvent.pointerEnter(toastOf("Task updated"));
    expect(toastOf("Task added")).not.toHaveClass("toast-behind");
    expect(screen.getByLabelText("1 more")).toHaveClass("is-off");

    fireEvent.pointerLeave(toastOf("Task updated"));
    expect(toastOf("Task added")).toHaveClass("toast-behind");
  });

  it("stays open when one is closed, until the pointer leaves", () => {
    mountQueue();
    fireEvent.click(screen.getByText(PROMPT));
    fireEvent.click(screen.getByText("fire multi"));
    fireEvent.click(screen.getByText(TRANSIENT));

    const hovered = toastOf("Task updated");
    fireEvent.pointerEnter(hovered);
    fireEvent.click(hovered.querySelector(".toast-close")!);
    expect(queued()).toBe("Update available,Task added");
    expect(document.body.querySelector(".toast-behind")).toBeNull();
    wait(10000);
    expect(queued()).toBe("Update available,Task added");

    // The closed one reports no leave: the next move outside does.
    fireEvent.pointerMove(document.body, { clientX: 500, clientY: 500 });
    expect(document.body.querySelectorAll(".toast-behind")).toHaveLength(1);
    wait(4600);
    expect(queued()).toBe("Update available");
  });
});

const Queue: React.FC = () => (
  <output data-testid="queue">{useToastQueue().map((t) => t.message).join(",")}</output>
);

const Multi: React.FC = () => {
  const toast = useToast();
  return (
    <button onClick={() => toast.success("Task added", { description: "מפגש\nDue 2026-12-13 · Course" })}>
      fire multi
    </button>
  );
};
