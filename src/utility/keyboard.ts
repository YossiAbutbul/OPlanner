// Phones lay the keyboard over the page without resizing it. This publishes
// how much is covered, as --kb on <html>, so sheets, the Assistant and the
// page make room for it. --vvt is how far the browser has pushed the page up
// to show the field.

// Anything smaller is a browser bar moving, not a keyboard.
const MIN_KEYBOARD = 100;
// These take their new place at once and slide there with a transform: laying
// a whole form out again on every frame stutters on a phone.
const RIDERS = ".app-modal, .ne-wrap-expanded .ne-panel-box, .toast-stack";
// Same as --kb-move in index.css.
const MOVE: KeyframeAnimationOptions = { duration: 250, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

const isField = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement &&
  (el.isContentEditable ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && !/^(button|checkbox|radio|range|color|file|submit)$/.test(el.type)));

export const watchKeyboard = (): (() => void) => {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  const root = document.documentElement;
  let open = false;
  let last = "";
  const rides = new Map<Element, Animation>();

  // The room that's left may not show the field.
  const reveal = () => {
    const el = document.activeElement;
    // A long note keeps its own caret in view.
    if (isField(el) && !el.isContentEditable) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const ride = (relayout: () => void) => {
    // Where each is on screen now, even halfway through the last move.
    const from = [...document.querySelectorAll(RIDERS)].map((el) => [el, el.getBoundingClientRect().top] as const);
    rides.forEach((a) => a.cancel());
    rides.clear();
    relayout();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const by = from.map(([el, top]) => [el, Math.round(top - el.getBoundingClientRect().top)] as const);
    for (const [el, dy] of by) {
      // `translate`, so it adds to the dialog's own transform (opening, dragging).
      if (dy) rides.set(el, el.animate({ translate: [`0 ${dy}px`, "0 0"] }, MOVE));
    }
  };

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
    ride(() => {
      root.style.setProperty("--kb", `${kb}px`);
      root.style.setProperty("--vvt", `${vvt}px`);
      root.toggleAttribute("data-keyboard", now);
      if (opening) reveal();
    });
  };

  const onFocus = () => {
    if (open) reveal();
  };

  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  document.addEventListener("focusin", onFocus);
  return () => {
    vv.removeEventListener("resize", update);
    vv.removeEventListener("scroll", update);
    document.removeEventListener("focusin", onFocus);
  };
};
