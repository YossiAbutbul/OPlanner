// Phones lay the keyboard over the page without resizing it. This publishes
// how much is covered, as --kb on <html>, so sheets, the Assistant and the
// page make room for it. --vvt is how far the browser has pushed the page up
// to show the field.
//
// Everything takes its new place at once and slides there with a transform:
// laying a form out again on every frame stutters on a phone. One movement,
// the scrolling to the field included.

// Anything smaller is a browser bar moving, not a keyboard.
const MIN_KEYBOARD = 100;
const MOVE: KeyframeAnimationOptions = { duration: 250, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

// What moves on the screen...
const RIDERS =
  ".app-modal, .ne-wrap-expanded .ne-panel-box, .toast-stack, .rs-agent-form, .rs-agent-intro > *, [data-rides-keyboard]";
// ...and what scrolls inside it: each scroller, and what in it moves along.
const SCROLLERS = [
  [".app-modal", ".app-modal-body"],
  [".main-content", "*"],
  [".ne-editor", "*"],
  [".lp", ":not(.lp-nav)"],
  [".connect", "*"],
];

const isField = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && !/^(button|checkbox|radio|range|color|file|submit)$/.test(el.type)));

/** Fired on window when the keyboard changes the layout, and once things have
 *  slid into place. Whatever hangs on a field (usePopover) finds it again. */
export const KEYBOARD_MOVED = "keyboardmoved";
const announce = () => window.dispatchEvent(new Event(KEYBOARD_MOVED));

let height = 0;
/** Where the screen ends for the user: the top of the keyboard, if it's up. */
export const visibleBottom = () => window.innerHeight - height;

// In a note that fills its page, the line being written has to show.
const revealCaret = (scroller: Element) => {
  const selection = window.getSelection();
  const at = selection?.focusNode;
  const line = at instanceof Element ? at : at?.parentElement;
  if (!selection || !line || !scroller.contains(line)) return;
  const caret = selection.getRangeAt(0).getBoundingClientRect();
  const { bottom } = caret.height ? caret : line.getBoundingClientRect();
  const below = bottom + 20 - scroller.getBoundingClientRect().bottom;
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

let moves: Animation[] = [];
let held: HTMLElement[] = [];
const release = () => {
  held.forEach((el) => {
    el.style.removeProperty("--kb-hold");
    el.removeAttribute("data-kb-hold");
  });
  held = [];
};

/** Runs `change`, then slides everything it moved from where it was on screen,
 *  even halfway through the last slide. */
const slide = (change: () => void) => {
  const riders = [...document.querySelectorAll(RIDERS)].map((el) => ({ el, from: topOf(el) }));
  const scrolled = SCROLLERS.flatMap(([box, inside]) =>
    [...document.querySelectorAll<HTMLElement>(box)].flatMap((el) =>
      [...el.querySelectorAll(`:scope > ${inside}`)].map((part) => ({ el: part, box: el, from: topOf(part) - topOf(el) }))
    )
  );
  moves.forEach((m) => m.cancel());
  moves = [];
  release();
  change();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  // Measure it all before moving any of it.
  const steps = [
    ...riders.map(({ el, from }) => ({ el, by: Math.round(from - topOf(el)), box: null })),
    ...scrolled.map(({ el, box, from }) => ({ el, by: Math.round(from - (topOf(el) - topOf(box))), box })),
  ].filter((s) => s.by);
  for (const { el, by, box } of steps) {
    // Drawn higher than it is, the content would end early and the browser
    // would scroll it back: hold the room it leaves.
    const at = box?.scrollTop ?? 0;
    if (box && by < 0 && at > 0 && !held.includes(box)) {
      box.style.setProperty("--kb-hold", `${-by}px`);
      box.setAttribute("data-kb-hold", "");
      // With that room back, browsers return to where it was scrolled before.
      box.scrollTop = at;
      held.push(box);
    }
    // The buttons at the end of a dialog's form go with it.
    const along = by > 0 && el.matches(".app-modal-body") ? el.nextElementSibling : null;
    for (const part of along ? [el, along] : [el]) {
      // `translate`, so it adds to an element's own transform (a dialog
      // opening, or being dragged).
      moves.push(part.animate({ translate: [`0 ${by}px`, "0 0"] }, MOVE));
    }
  }
  const last = moves.at(-1);
  if (last) {
    last.onfinish = () => {
      release();
      announce();
    };
  }
};

export const watchKeyboard = (): (() => void) => {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const root = document.documentElement;
  let open = false;
  let last = "";
  let frame = 0;

  const update = () => {
    const covered = Math.round(window.innerHeight - vv.height - vv.offsetTop);
    // Pinch zoom shrinks the visual viewport too.
    const now = vv.scale < 1.05 && window.innerHeight - vv.height > MIN_KEYBOARD && isField(document.activeElement);
    const kb = now ? Math.max(0, covered) : 0;
    const vvt = now ? Math.round(vv.offsetTop) : 0;
    // Browsers repeat these events; the same place again would restart the move.
    const next = `${now} ${kb} ${vvt}`;
    if (next === last) return;
    last = next;
    const opening = now && !open;
    open = now;
    height = kb;
    slide(() => {
      root.style.setProperty("--kb", `${kb}px`);
      root.style.setProperty("--vvt", `${vvt}px`);
      root.toggleAttribute("data-keyboard", now);
      if (opening) reveal();
      announce();
    });
  };

  // On to another field with the keyboard already up.
  const onFocus = () => {
    cancelAnimationFrame(frame);
    if (open) frame = requestAnimationFrame(() => slide(reveal));
  };

  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  document.addEventListener("focusin", onFocus);
  return () => {
    cancelAnimationFrame(frame);
    vv.removeEventListener("resize", update);
    vv.removeEventListener("scroll", update);
    document.removeEventListener("focusin", onFocus);
  };
};
