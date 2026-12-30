import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEYBOARD_MOVED, visibleBottom, watchKeyboard, withKeyboard } from "./keyboard";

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
    expect(animate).toHaveBeenCalledWith({ translate: ["0 340px", "0 0px"] }, expect.anything());
    show(800);
    expect(animate).toHaveBeenLastCalledWith({ translate: ["0 -340px", "0 0px"] }, expect.anything());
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
    expect(content.animate).toHaveBeenLastCalledWith({ translate: ["0 -200px", "0 0px"] }, expect.anything());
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

  describe("on a phone", () => {
    const own = Object.assign(new EventTarget(), { overlaysContent: false, boundingRect: { height: 0 } });
    const ownShow = (height: number) => {
      own.boundingRect = { height };
      own.dispatchEvent(new Event("geometrychange"));
    };
    const start = (virtualKeyboard?: EventTarget) => {
      stop();
      Object.defineProperty(navigator, "virtualKeyboard", { value: virtualKeyboard, configurable: true });
      window.matchMedia = vi.fn((q: string) => ({ matches: q.includes("coarse") })) as never;
      stop = watchKeyboard();
    };
    const tap = (id: string) => {
      const el = document.getElementById(id)!;
      el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      el.focus();
    };
    beforeEach(() => {
      vi.useFakeTimers();
      localStorage.clear();
    });
    afterEach(() => {
      vi.useRealTimers();
      Reflect.deleteProperty(navigator, "virtualKeyboard");
    });

    it("makes room as a field is tapped, as tall as the keyboard was last time", () => {
      start();
      tap("a");
      expect(kb()).toBe("304px");
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
      // Taller than guessed, so the field is brought back into view.
      show(460);
      expect(kb()).toBe("340px");
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
      document.getElementById("a")!.blur();
      show(800);
      expect(kb()).toBe("0px");
      tap("a");
      expect(kb()).toBe("340px");
    });

    it("gives the room back when no keyboard comes, and stops expecting one", () => {
      start();
      tap("a");
      vi.advanceTimersByTime(1000);
      expect(kb()).toBe("0px");
      document.getElementById("a")!.blur();
      tap("a");
      expect(kb()).toBe("0px");
    });

    it("leaves a field focused by the app alone until its keyboard shows", () => {
      start();
      vi.advanceTimersByTime(1000);
      document.getElementById("a")!.focus();
      expect(kb()).toBe("0px");
    });

    it("takes the keyboard over from a browser that allows it", () => {
      start(own);
      expect(own.overlaysContent).toBe(true);
      tap("a");
      // Moves with the keyboard, not before it.
      expect(kb()).toBe("0px");
      ownShow(330);
      expect(kb()).toBe("330px");
      // The field is left first; the keyboard sets off a moment later.
      document.getElementById("a")!.blur();
      ownShow(330);
      expect(kb()).toBe("330px");
      tap("a");
      // Closed with the phone's back button: the field keeps its focus.
      ownShow(0);
      expect(kb()).toBe("0px");
    });

    it("brings a sheet up and takes it down as the keyboard sets off", () => {
      Object.defineProperty(navigator, "userActivation", { value: { isActive: true }, configurable: true });
      document.body.innerHTML = "<div class='app-modal' data-stage='in'><input id='a'></div>";
      const sheet = document.querySelector<HTMLElement>(".app-modal")!;
      const carried = { cancel: vi.fn(), onfinish: null as null | (() => void) };
      sheet.animate = vi.fn(() => carried) as never;
      start(own);
      tap("a");
      // Its room is made below the screen, where nobody sees it.
      expect(kb()).toBe("304px");
      const go = vi.fn();
      withKeyboard(true, go);
      expect(go).not.toHaveBeenCalled();
      ownShow(330);
      expect(kb()).toBe("330px");
      expect(go).toHaveBeenCalledWith(true);
      expect(sheet.animate).toHaveBeenCalledTimes(1);

      sheet.dataset.stage = "leaving";
      const wait = { cancel: vi.fn(), onfinish: null as null | (() => void) };
      sheet.animate = vi.fn(() => wait) as never;
      withKeyboard(false, go);
      expect(go).toHaveBeenCalledTimes(1);
      ownShow(0);
      expect(go).toHaveBeenCalledTimes(2);
      // Laid out again only once it's gone.
      expect(kb()).toBe("330px");
      wait.onfinish!();
      expect(kb()).toBe("0px");
      // No keyboard to wait for.
      withKeyboard(false, go);
      expect(go).toHaveBeenLastCalledWith(false);
      Reflect.deleteProperty(navigator, "userActivation");
    });

    it("rides the keyboard both ways, and lays the page out once it's there", () => {
      const dialog = document.createElement("div");
      dialog.className = "app-modal";
      document.body.append(dialog);
      dialog.getBoundingClientRect = () => ({ top: 500 - parseInt(kb() || "0") }) as DOMRect;
      Object.defineProperty(dialog, "offsetTop", { get: () => 500 - parseInt(kb() || "0") });
      Object.defineProperty(dialog, "offsetHeight", { value: 300 });
      const move = { cancel: vi.fn(), onfinish: null as null | (() => void) };
      dialog.animate = vi.fn(() => move) as never;
      start(own);
      tap("a");
      ownShow(330);
      expect(dialog.animate).toHaveBeenLastCalledWith({ translate: ["0 0px", "0 -330px"] }, expect.anything());
      expect(kb()).toBe("0px");
      move.onfinish!();
      expect(kb()).toBe("330px");
      ownShow(0);
      expect(dialog.animate).toHaveBeenLastCalledWith({ translate: ["0 0px", "0 330px"] }, expect.anything());
      expect(kb()).toBe("330px");
      move.onfinish!();
      expect(kb()).toBe("0px");
      // On to another field halfway up: the room is made at once.
      ownShow(330);
      vi.useRealTimers();
      document.getElementById("a")!.blur();
      document.getElementById("a")!.focus();
      return vi.waitFor(() => expect(kb()).toBe("330px"));
    });
  });
});
