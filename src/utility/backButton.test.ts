import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addBackLayer, EXIT_MS, watchBackButton } from "./backButton";

// Android: a press goes to the watcher, or leaves the app when there is none.
let active: FakeWatcher | null = null;
class FakeWatcher {
  onclose: (() => void) | null = null;
  // eslint-disable-next-line @typescript-eslint/no-this-alias
  constructor() { active = this; }
  destroy() { if (active === this) active = null; }
}
const press = () => {
  const watcher = active;
  if (!watcher) return "exits";
  active = null;
  watcher.onclose?.();
  return "stays";
};

const home = vi.fn();
const hide = vi.fn();
const warn = vi.fn(() => hide);
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("CloseWatcher", FakeWatcher);
  vi.clearAllMocks();
  home.mockReturnValue(false);
  stop = watchBackButton(home, warn);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("back button", () => {
  it("closes the newest thing open, one a press", () => {
    const closed: string[] = [];
    const removeDrawer = addBackLayer(() => { closed.push("drawer"); removeDrawer(); });
    const removeModal = addBackLayer(() => { closed.push("modal"); removeModal(); });
    press();
    expect(closed).toEqual(["modal"]);
    press();
    expect(closed).toEqual(["modal", "drawer"]);
    expect(home).not.toHaveBeenCalled();
  });

  it("goes to the first screen before offering to exit", () => {
    home.mockReturnValueOnce(true);
    expect(press()).toBe("stays");
    expect(warn).not.toHaveBeenCalled();
    expect(press()).toBe("stays");
    expect(warn).toHaveBeenCalledOnce();
    expect(press()).toBe("exits");
  });

  it("asks again when the second press is late", () => {
    press();
    vi.advanceTimersByTime(EXIT_MS);
    expect(hide).toHaveBeenCalledOnce();
    expect(press()).toBe("stays");
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("asks again after the app was touched", () => {
    press();
    document.dispatchEvent(new Event("pointerdown"));
    expect(hide).toHaveBeenCalledOnce();
    expect(press()).toBe("stays");
  });

  it("lets go when stopped, or where the browser can't tell", () => {
    stop();
    expect(press()).toBe("exits");
    vi.stubGlobal("CloseWatcher", undefined);
    stop = watchBackButton(home, warn);
    expect(press()).toBe("exits");
  });
});
