import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEYBOARD_MOVED, visibleBottom, watchKeyboard } from "./keyboard";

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
    Element.prototype.scrollIntoView = vi.fn();
    window.matchMedia = vi.fn(() => ({ matches: false })) as never;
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

  it("slides an open dialog from where it was, once per change", () => {
    const dialog = document.createElement("div");
    dialog.className = "app-modal";
    document.body.append(dialog);
    dialog.getBoundingClientRect = () => ({ top: 500 - parseInt(kb() || "0") }) as DOMRect;
    const animate = vi.fn(() => ({ cancel: vi.fn() }));
    dialog.animate = animate as never;
    document.getElementById("a")!.focus();
    show(460);
    show(460);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledWith({ translate: ["0 340px", "0 0"] }, expect.anything());
    show(800);
    expect(animate).toHaveBeenLastCalledWith({ translate: ["0 -340px", "0 0"] }, expect.anything());
  });

  it("brings notes inside a form into view as a whole box", () => {
    document.body.innerHTML = "<div class='ne-collapsed'><div contenteditable tabindex='0'></div></div>";
    const [box, field] = [...document.querySelectorAll<HTMLElement>("div")];
    Object.defineProperty(field, "isContentEditable", { value: true });
    field.focus();
    show(460);
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toEqual([box]);
  });

  it("tells popovers, which end above the keyboard", () => {
    const moved = vi.fn(() => visibleBottom());
    window.addEventListener(KEYBOARD_MOVED, moved);
    document.getElementById("a")!.focus();
    show(460);
    expect(moved).toHaveReturnedWith(460);
    show(800);
    expect(moved).toHaveLastReturnedWith(800);
    window.removeEventListener(KEYBOARD_MOVED, moved);
  });

  it("slides a scrolled page back down, with room held until it lands", () => {
    document.body.innerHTML = "<div class='main-content'><div><input id='a'></div></div>";
    const page = document.querySelector<HTMLElement>(".main-content")!;
    const content = page.firstElementChild as HTMLElement;
    // Scrolled 200 further than the page allows once the keyboard is gone.
    page.scrollTop = 200;
    const up = () => document.documentElement.hasAttribute("data-keyboard");
    page.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    content.getBoundingClientRect = () => ({ top: up() ? -400 : -200 }) as DOMRect;
    const move = { cancel: vi.fn(), onfinish: null as null | (() => void) };
    document.getElementById("a")!.focus();
    content.animate = vi.fn(() => move) as never;
    show(460);
    show(800);
    expect(content.animate).toHaveBeenLastCalledWith({ translate: ["0 -200px", "0 0"] }, expect.anything());
    expect(page.style.getPropertyValue("--kb-hold")).toBe("200px");
    move.onfinish!();
    expect(page.hasAttribute("data-kb-hold")).toBe(false);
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
