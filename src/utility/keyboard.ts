// Phones lay the keyboard over the page without resizing it. This publishes
// how much is covered, as --kb on <html>, so sheets, the Assistant and the
// page make room for it (each with a CSS transition). --vvt is how far the
// browser has pushed the page up to show the field.

// Anything smaller is a browser bar moving, not a keyboard.
const MIN_KEYBOARD = 100;
// The transition the layouts use (--kb-move in index.css), plus a frame.
const SETTLE_MS = 280;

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
  let timer = 0;

  // Once the layout has shrunk, the field may have ended up out of view.
  const reveal = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const el = document.activeElement;
      // A long note keeps its own caret in view.
      if (open && isField(el) && !el.isContentEditable) el.scrollIntoView({ block: "center", behavior: "smooth" });
    }, SETTLE_MS);
  };

  const update = () => {
    const covered = Math.round(window.innerHeight - vv.height - vv.offsetTop);
    // Pinch zoom shrinks the visual viewport too.
    const now = vv.scale < 1.05 && window.innerHeight - vv.height > MIN_KEYBOARD && isField(document.activeElement);
    root.style.setProperty("--kb", `${now ? Math.max(0, covered) : 0}px`);
    root.style.setProperty("--vvt", `${now ? Math.round(vv.offsetTop) : 0}px`);
    root.toggleAttribute("data-keyboard", now);
    if (now && !open) {
      open = true;
      reveal();
    }
    open = now;
  };

  const onFocus = () => {
    if (open) reveal();
  };

  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  document.addEventListener("focusin", onFocus);
  return () => {
    window.clearTimeout(timer);
    vv.removeEventListener("resize", update);
    vv.removeEventListener("scroll", update);
    document.removeEventListener("focusin", onFocus);
  };
};
