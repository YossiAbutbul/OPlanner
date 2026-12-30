import { beforeEach, expect, it, vi } from "vitest";

let dark = false;
let changed = () => {};
beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  dark = false;
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("dark") && dark;
    },
    addEventListener: (_: string, cb: () => void) => (changed = cb),
  })) as unknown as typeof window.matchMedia;
});

const shown = () => document.documentElement.dataset.theme;

it("stays Light on a dark system until System is picked, then follows it", async () => {
  dark = true;
  const { setThemePref } = await import("./theme");
  expect(shown()).toBe("light");
  setThemePref("system");
  expect(shown()).toBe("dark");
  dark = false;
  changed();
  expect(shown()).toBe("light");
  setThemePref("dark");
  changed();
  expect(shown()).toBe("dark");
});
