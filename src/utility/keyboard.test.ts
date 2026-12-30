import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { watchKeyboard } from "./keyboard";

const kb = () => document.documentElement.style.getPropertyValue("--kb");

describe("watchKeyboard", () => {
  const vv = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
  const show = (height: number, extra = {}) => {
    Object.assign(vv, { height, offsetTop: 0, scale: 1 }, extra);
    vv.dispatchEvent(new Event("resize"));
  };
  let stop: () => void;

  beforeEach(() => {
    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
    document.body.innerHTML = "<input id='a'><button id='b'></button>";
    stop = watchKeyboard();
  });
  afterEach(() => {
    show(800);
    stop();
  });

  it("makes room while the keyboard is up, and gives it back", () => {
    document.getElementById("a")!.focus();
    show(460);
    expect(kb()).toBe("340px");
    expect(document.documentElement.hasAttribute("data-keyboard")).toBe(true);
    // Part of it already made by the browser pushing the page up.
    show(460, { offsetTop: 100 });
    expect(kb()).toBe("240px");
    show(800);
    expect(kb()).toBe("0px");
  });

  it("ignores browser bars, pinch zoom, and a shrink with no field in use", () => {
    document.getElementById("a")!.focus();
    show(740);
    expect(kb()).toBe("0px");
    show(400, { scale: 2 });
    expect(kb()).toBe("0px");
    document.getElementById("b")!.focus();
    show(460);
    expect(kb()).toBe("0px");
  });
});
