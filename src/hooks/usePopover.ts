import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { KEYBOARD_MOVED, visibleBottom } from "../utility/keyboard";
import { useBackLayer } from "./useBackButton";

/** A popover hung on a field: placed under it (or over it when there's no
 *  room), kept in place on scroll, on resize and as a phone's keyboard moves,
 *  closed by Escape or a press outside. `place` turns the field's box and the
 *  popover's measured element into the rest of the position. */
export const usePopover = <P extends object>(
  fallbackHeight: number,
  place: (rect: DOMRect, pop: HTMLDivElement | null, wrap: HTMLDivElement) => P
): {
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pos: (P & { top: number }) | null;
  wrapRef: RefObject<HTMLDivElement | null>;
  popRef: RefObject<HTMLDivElement | null>;
} => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<(P & { top: number }) | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const placeRef = useRef(place);
  useLayoutEffect(() => { placeRef.current = place; });

  useBackLayer(open, () => setOpen(false));

  // Fixed coordinates, so the popover escapes overflow:auto containers.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      const popH = popRef.current?.offsetHeight ?? fallbackHeight;
      const bottom = visibleBottom();
      const below = bottom - rect.bottom;
      const openUp = below < popH + 12 && rect.top > below;
      const top = openUp ? rect.top - popH - 6 : rect.bottom + 6;
      // The field itself may be under the keyboard.
      setPos({ ...placeRef.current(rect, popRef.current, wrap), top: Math.max(8, Math.min(top, bottom - popH - 8)) });
      popRef.current?.setAttribute("data-rides-keyboard", "");
    };
    // At once, so it slides along with the field.
    const onKeyboard = () => flushSync(update);
    update();
    // Again once it has rendered and can be measured.
    const raf = requestAnimationFrame(update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    window.addEventListener(KEYBOARD_MOVED, onKeyboard);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener(KEYBOARD_MOVED, onKeyboard);
    };
  }, [open, fallbackHeight]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!wrapRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return { open, setOpen, pos, wrapRef, popRef };
};
