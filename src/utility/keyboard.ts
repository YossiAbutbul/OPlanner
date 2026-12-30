import { isCoarsePointer } from "./pointer";

// The one place that deals with a phone's keyboard, for the whole app.
//
// It lies over the page. This makes room for it: --kb on <html> is how much is
// covered. Sheets, the Assistant and the page go on under it, padded by that
// much. --vvt is how far a browser has pushed the page up by itself.
//
// - Attached to it. Android says so as the keyboard sets off, and everything
//   rides its edge, up and down, at its own pace. iPhones only tell once it's
//   there, so on them the room is made as a field is touched, from the height
//   it had last time.
// - Everything moves with a transform, and the page is laid out once. On Android
//   that comes last (`ride`, then `slide`): touching the layout as the keyboard
//   sets off holds the screen up until the keyboard is already there.
// - Nothing to do per screen: fields just work. A new layer that floats over
//   the page goes in RIDERS, a new full-page scroller in SCROLLERS.

// Anything smaller is a browser bar moving, not a keyboard.
const MIN_KEYBOARD = 100;
// Android's own keyboard animation, measured frame by frame.
const WITH_KEYBOARD: KeyframeAnimationOptions = { duration: 285, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" };
// Ahead of an iPhone's: a field still low when that is up gets pushed up by
// the browser as well.
const BY_ITSELF: KeyframeAnimationOptions = { duration: 250, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
// By the time the page hears of it, the keyboard is about this far in.
const LEAD_MS = 35;

// What moves on the screen...
const RIDERS =
  ".app-modal:not([data-stage=leaving], [data-stage=out]), .ne-wrap-expanded .ne-panel-box, .toast-stack, .rs-agent-form, .rs-agent-intro > *, [data-rides-keyboard]";
// ...and what scrolls inside it: each scroller, and what in it moves along.
const SCROLLERS = [
  [".app-modal:not([data-stage=leaving], [data-stage=out])", ".app-modal-body"],
  [".main-content", "*"],
  [".ne-editor", "*"],
  [".rs-agent-log", "*"],
  [".lp", ":not(.lp-nav)"],
  [".connect", "*"],
];

const isField = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    (el instanceof HTMLTextAreaElement && !el.readOnly) ||
    (el instanceof HTMLInputElement && !el.readOnly && !/^(button|checkbox|radio|range|color|file|submit)$/.test(el.type)));

/** Fired on window when the keyboard changes the layout, and once things have
 *  slid into place. Whatever hangs on a field (usePopover) finds it again. */
export const KEYBOARD_MOVED = "keyboardmoved";
const announce = () => window.dispatchEvent(new Event(KEYBOARD_MOVED));

let height = 0;
/** Where the screen ends for the user: the top of the keyboard, if it's up. */
export const visibleBottom = () => window.innerHeight - height;

// Some air between the field in use and the keyboard (as in index.css).
const AIR = 20;

// In a note that fills its page, the line being written has to show.
const caretBottom = (scroller: Element) => {
  const selection = window.getSelection();
  const at = selection?.focusNode;
  const line = at instanceof Element ? at : at?.parentElement;
  if (!selection || !line || !scroller.contains(line)) return null;
  const caret = selection.getRangeAt(0).getBoundingClientRect();
  return (caret.height ? caret : line.getBoundingClientRect()).bottom;
};
const revealCaret = (scroller: Element) => {
  const bottom = caretBottom(scroller);
  if (bottom === null) return;
  const below = bottom + AIR - scroller.getBoundingClientRect().bottom;
  if (below > 0) scroller.scrollBy({ top: below, behavior: "instant" });
};

// The room that's left may not show the field.
const reveal = () => {
  const el = document.activeElement;
  if (!isField(el)) return;
  const page = el.closest(".ne-editor");
  if (page) revealCaret(page);
  else (el.closest(".ne-collapsed") ?? el).scrollIntoView({ block: "nearest", behavior: "instant" });
};

const topOf = (el: Element) => el.getBoundingClientRect().top;

// A conversation stays on its last lines, and moves with the box under it.
const keepEnd = () => {
  const logs = [...document.querySelectorAll(".rs-agent-log")].map((el) => ({
    el,
    left: el.scrollHeight - el.clientHeight - el.scrollTop,
  }));
  return () => logs.forEach(({ el, left }) => (el.scrollTop = el.scrollHeight - el.clientHeight - left));
};

interface Part {
  el: HTMLElement;
  /** The scroller it moves in; null for what moves on the screen itself. */
  box: HTMLElement | null;
}
const findParts = (): Part[] => [
  ...[...document.querySelectorAll<HTMLElement>(RIDERS)].map((el) => ({ el, box: null })),
  ...SCROLLERS.flatMap(([box, inside]) =>
    [...document.querySelectorAll<HTMLElement>(box)].flatMap((el) =>
      [...el.querySelectorAll<HTMLElement>(`:scope > ${inside}`)].map((part) => ({ el: part, box: el }))
    )
  ),
];
const placeOf = ({ el, box }: Part) => topOf(el) - (box ? topOf(box) : 0);

let moves: Animation[] = [];
let held: HTMLElement[] = [];
/** The layout a ride in progress ends in. */
let pending: (() => void) | null = null;
/** Leaves everything where the layout has it. */
const settle = () => {
  moves.forEach((m) => m.cancel());
  moves = [];
  held.forEach((el) => {
    el.style.removeProperty("--kb-hold");
    el.removeAttribute("data-kb-hold");
  });
  held = [];
};

interface Step extends Part {
  /** Distances from its place in the layout. */
  start: number;
  end: number;
}
const move = (steps: Step[], then: () => void, since?: number) => {
  for (const { el, box, start, end } of steps) {
    // Drawn higher than it is, the content may end early and the browser
    // would scroll it back: hold the room it leaves.
    const at = box?.scrollTop ?? 0;
    const lift = -Math.min(start, end);
    if (box && lift > 0 && at > box.scrollHeight - box.clientHeight - lift && !held.includes(box)) {
      box.style.setProperty("--kb-hold", `${lift}px`);
      box.setAttribute("data-kb-hold", "");
      // With that room back, browsers return to where it was scrolled before.
      box.scrollTop = at;
      held.push(box);
    }
    // The buttons at the end of a dialog's form go with it.
    const along = start > end && el.matches(".app-modal-body") ? el.nextElementSibling : null;
    for (const part of along ? [el, along] : [el]) {
      // On top of an element's own movement: a dialog coming in, or dragged.
      const animation = part.animate(
        { translate: [`0 ${start}px`, `0 ${end}px`] },
        { ...(since === undefined ? BY_ITSELF : WITH_KEYBOARD), composite: "add" }
      );
      if (since !== undefined) animation.startTime = since;
      moves.push(animation);
    }
  }
  const last = moves.at(-1);
  if (last) last.onfinish = then;
};
const moving = (s: Step) => s.start !== s.end;
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Runs `change`, then slides everything it moved from where it was on screen,
 *  even halfway through the last slide. */
const slide = (change: () => void) => {
  const parts = findParts();
  const from = parts.map(placeOf);
  settle();
  pending?.();
  pending = null;
  change();
  if (still()) return;
  // Measure it all before moving any of it.
  const steps = parts.map((part, i) => ({ ...part, start: Math.round(from[i] - placeOf(part)), end: 0 }));
  move(steps.filter(moving), () => {
    settle();
    announce();
  });
};

// How far each part went up with the keyboard, to come down the same way.
const lifted = new WeakMap<Element, number>();

/** Where the keyboard, `by` taller than what the layout has room for (or
 *  shorter), will take each part. Close is enough: `slide` does the rest. */
const foresee = (parts: Part[], by: number) => {
  const edge = visibleBottom();
  const ends = new Map<Element, number>();
  if (!by) return ends;
  for (const { el, box } of parts) {
    if (box) continue;
    if (by < 0) ends.set(el, lifted.get(el) ?? 0);
    else if (el.matches(".rs-agent-form, .toast-stack")) ends.set(el, -by);
    else if (el.matches(".rs-agent-intro > *")) ends.set(el, -by / 2);
    else if (el.matches(".app-modal, .ne-panel-box")) {
      // Its place in the layout: it may still be on its way in.
      const top = el.offsetTop;
      const onEdge = top + el.offsetHeight >= window.innerHeight - 1;
      ends.set(el, -Math.max(0, Math.min(onEdge ? by : by / 2, top - 8)));
    }
  }
  const field = document.activeElement;
  for (const { el, box } of parts) {
    if (!box) continue;
    const room = box.scrollHeight - box.clientHeight;
    // The greeting's own lines go up (above), not the box they're centred in.
    if (el.matches(".rs-agent-intro")) continue;
    if (box.matches(".rs-agent-log")) {
      const spare = Math.max(0, topOf(box) + box.clientHeight - (box.lastElementChild?.getBoundingClientRect().bottom ?? 0));
      ends.set(el, by > 0 ? -Math.max(0, by - spare) : Math.min(-by, box.scrollTop));
    } else if (by < 0) {
      ends.set(el, Math.min(-by, Math.max(0, box.scrollTop - (room + by))));
    } else if (isField(field) && box.contains(field)) {
      const inUse = box.matches(".ne-editor")
        ? caretBottom(box)
        : (field.closest(".ne-collapsed") ?? field).getBoundingClientRect().bottom;
      if (inUse === null) continue;
      const air = AIR + (parseFloat(getComputedStyle(box).scrollPaddingBottom) || 0);
      const sheet = box.closest<HTMLElement>(".app-modal, .ne-panel-box");
      const top = sheet ? sheet.offsetTop + topOf(box) - topOf(sheet) + (ends.get(sheet) ?? 0) : topOf(box);
      const bottom = top + inUse - topOf(box);
      ends.set(el, -Math.max(0, bottom + air - edge));
    }
  }
  return ends;
};

// See useSheet.
const at = (stage: "in" | "leaving" | "out") => document.querySelector<HTMLElement>(`.app-modal[data-stage=${stage}]`);

/** Takes a sheet all the way up or down with the keyboard, in place of the
 *  transition in Modal.css, which would start a frame or more later. */
const carry = (sheet: HTMLElement, up: boolean, since: number, then?: () => void) => {
  sheet.style.transition = "none";
  const below = `0 ${sheet.offsetHeight}px`;
  const animation = sheet.animate({ translate: up ? [below, "0 0"] : ["0 0", below] }, WITH_KEYBOARD);
  animation.startTime = since;
  animation.onfinish = () => {
    animation.cancel();
    then?.();
    // Where Modal.css has it by now is where it got to.
    void sheet.offsetTop;
    sheet.style.transition = "";
  };
};

// Whoever waits for the keyboard to set off, up or down.
let waiting: { up: boolean; go: (rides: boolean) => void }[] = [];
// A field was just focused that brings one up.
let coming = false;
// The browser tells as it sets off (Android).
let tells = false;
const WAIT_MS = 350;
const setOff = (up: boolean) => {
  const now = waiting.filter((w) => w.up === up);
  waiting = waiting.filter((w) => w.up !== up);
  now.forEach((w) => w.go(true));
};

/** Runs `go(true)` as the keyboard sets off (at once where the browser doesn't
 *  tell), or `go(false)` if none is about to. Returns a way to call it off. */
export const withKeyboard = (up: boolean, go: (rides: boolean) => void): (() => void) => {
  const expected = up ? coming : height > 0;
  if (!tells || !expected) {
    go(expected);
    return () => {};
  }
  const entry = { up, go };
  const drop = () => (waiting = waiting.filter((w) => w !== entry));
  const timer = window.setTimeout(() => {
    drop();
    go(false);
  }, WAIT_MS);
  entry.go = (rides) => {
    window.clearTimeout(timer);
    go(rides);
  };
  waiting.push(entry);
  return () => {
    window.clearTimeout(timer);
    drop();
  };
};

/** Moves everything with the keyboard, which set off at `since`, and runs
 *  `change`, the layout it ends in, once they're there. */
const ride = (by: number, since: number, change: () => void) => {
  pending = null;
  if (still()) return change();
  const parts = findParts();
  const from = parts.map(placeOf);
  settle();
  const ends = foresee(parts, by);
  const steps = parts.map((part, i) => ({
    ...part,
    start: Math.round(from[i] - placeOf(part)),
    end: Math.round(ends.get(part.el) ?? 0),
  }));
  const arrive = () => {
    if (by > 0) steps.forEach(({ el, box, end }) => !box && lifted.set(el, -end));
    pending = null;
    slide(change);
  };
  const going = steps.filter(moving);
  // A sheet on its way out keeps the layout it has.
  const leaving = at("leaving") ?? at("out");
  if (!going.length && !leaving) return arrive();
  pending = change;
  if (going.length) move(going, arrive, since);
  if (leaving) {
    moves.forEach((m) => (m.onfinish = null));
    carry(leaving, false, since, () => pending === change && arrive());
  }
};

// Chrome on Android leaves the keyboard to the page if asked, and tells as it
// sets off.
interface VirtualKeyboard extends EventTarget {
  overlaysContent: boolean;
  readonly boundingRect: DOMRect;
}

// How tall the keyboard was, to make room for it before it's there. 0: focusing
// a field didn't bring one up (a real keyboard is attached).
const MEMORY = "keyboardHeight";
const remember = (kb: number) => {
  try {
    localStorage.setItem(MEMORY, `${window.innerWidth} ${kb}`);
  } catch {
    // Private mode: guess again next time.
  }
};
const usualHeight = () => {
  try {
    const [width, kb] = (localStorage.getItem(MEMORY) ?? "").split(" ").map(Number);
    if (width === window.innerWidth) return kb;
  } catch {
    // As above.
  }
  return Math.round(window.innerHeight * 0.38);
};
// A keyboard that isn't up by now isn't coming.
const EXPECT_MS = 900;

export const watchKeyboard = (): (() => void) => {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const root = document.documentElement;
  const touch = isCoarsePointer();
  const own = touch ? (navigator as { virtualKeyboard?: VirtualKeyboard }).virtualKeyboard : undefined;
  if (own) own.overlaysContent = true;
  tells = !!own;

  let open = false;
  let covered = 0;
  let last = "";
  let frame = 0;
  let expecting = 0;
  let touched: { at: number; on: EventTarget | null } = { at: -Infinity, on: null };

  const measure = () => {
    // Told outright: it stays up for a moment after its field is left, and
    // everything stays on it.
    if (own) {
      const tall = Math.round(own.boundingRect.height);
      return { kb: tall > MIN_KEYBOARD ? tall : 0, vvt: 0 };
    }
    // Pinch zoom shrinks the visual viewport too.
    const tall = vv.scale < 1.05 ? window.innerHeight - vv.height : 0;
    if (tall <= MIN_KEYBOARD || !isField(document.activeElement)) return { kb: 0, vvt: 0 };
    const vvt = Math.round(vv.offsetTop);
    return { kb: Math.max(0, Math.round(tall) - vvt), vvt };
  };

  let laid = 0;
  const lay = (kb: number, vvt: number) => {
    root.style.setProperty("--kb", `${kb}px`);
    root.style.setProperty("--vvt", `${vvt}px`);
    root.toggleAttribute("data-keyboard", kb + vvt > 0);
    laid = kb;
  };

  const place = ({ kb, vvt }: { kb: number; vvt: number }) => {
    const now = kb + vvt > 0;
    // Browsers repeat these events; the same place again would restart the move.
    const next = `${kb} ${vvt}`;
    if (next === last) return;
    last = next;
    // Opening, or taller than guessed: it may cover the field now.
    const grew = kb + vvt > covered;
    covered = kb + vvt;
    open = now;
    height = kb;
    const change = () => {
      const restore = keepEnd();
      lay(kb, vvt);
      restore();
      if (grew && !at("in")) reveal();
      announce();
    };
    // A sheet still below the screen takes its place there, and comes up to it.
    const since = performance.now() - LEAD_MS;
    const entering = at("in");
    if (own && entering) {
      slide(change);
      if (kb && waiting.length) carry(entering, true, since);
    } else if (own) ride(kb - laid, since, change);
    else slide(change);
  };

  const stopExpecting = () => {
    window.clearTimeout(expecting);
    expecting = 0;
    coming = false;
  };

  const update = () => {
    const real = measure();
    if (real.kb + real.vvt > 0) {
      stopExpecting();
      remember(real.kb + real.vvt);
    } else if (expecting) return;
    place(real);
    if (own) setOff(real.kb > 0);
  };

  // Browsers bring the keyboard up only for something the user just did.
  const willOpen = (field: EventTarget | null) =>
    performance.now() - touched.at < 80 ||
    (field instanceof Node && touched.on instanceof Node && field.contains(touched.on));

  const onFocus = (e: FocusEvent) => {
    cancelAnimationFrame(frame);
    if (!touch || !isField(e.target as Element)) return;
    // On to another field with the keyboard already up.
    if (open) {
      frame = requestAnimationFrame(() => slide(reveal));
      return;
    }
    // Only a sheet still below the screen can have its room made unseen.
    if (own && !at("in")?.contains(e.target as Element)) return;
    const kb = usualHeight();
    if (kb <= MIN_KEYBOARD || !(own ? navigator.userActivation?.isActive : willOpen(e.target))) return;
    coming = true;
    expecting = window.setTimeout(() => {
      stopExpecting();
      const real = measure();
      if (!real.kb) remember(0);
      place(real);
    }, EXPECT_MS);
    place({ kb, vvt: 0 });
  };

  // Left before the keyboard came: give the room back.
  const onBlur = () => {
    if (!expecting) return;
    requestAnimationFrame(() => {
      if (!expecting || isField(document.activeElement)) return;
      stopExpecting();
      place(measure());
    });
  };

  const onTouch = (e: Event) => {
    touched = { at: performance.now(), on: e.target };
  };

  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  own?.addEventListener("geometrychange", update);
  document.addEventListener("focusin", onFocus);
  document.addEventListener("focusout", onBlur);
  document.addEventListener("pointerdown", onTouch, true);
  document.addEventListener("click", onTouch, true);
  return () => {
    cancelAnimationFrame(frame);
    stopExpecting();
    vv.removeEventListener("resize", update);
    vv.removeEventListener("scroll", update);
    own?.removeEventListener("geometrychange", update);
    document.removeEventListener("focusin", onFocus);
    document.removeEventListener("focusout", onBlur);
    document.removeEventListener("pointerdown", onTouch, true);
    document.removeEventListener("click", onTouch, true);
  };
};
