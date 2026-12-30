import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from "framer-motion";
import { useToast, useToastQueue } from "../context/ToastContext";
import { SPRING_DEFAULT, SPRING_SNAPPY, project } from "../utility/motion";

// White on a filled circle, like a ticked reminder.
const MARKS = {
  success: <Check size={12} strokeWidth={3.4} />,
  error: "!",
  info: "i",
};

// Between toasts once the stack is fanned out (.toast::before fills it).
const GAP = 8;
// Seconds an older toast takes to turn solid as it comes out, and to fade as
// it gets back.
const FADE_S = 0.1;

const ToastList: React.FC = () => {
  const toasts = useToastQueue();
  const { dismiss, pause, resume } = useToast();
  const reduceMotion = useReducedMotion();

  // While the pointer is over the toasts, nothing auto-dismisses: a neighbour
  // expiring would slide the one being read out from under it.
  const [hovered, setHovered] = useState(false);
  // Keyboard focus holds them the same way.
  const [focusedId, setFocusedId] = useState<string | null>(null);
  if (hovered && toasts.length === 0) setHovered(false);
  const held = hovered || toasts.some((t) => t.id === focusedId);
  useEffect(() => {
    if (!held) return;
    pause();
    return resume;
  }, [held, pause, resume]);

  // Held, every toast shows; otherwise only the newest.
  const many = toasts.length > 1;
  const open = held && many;

  // Each toast is as tall as its text; measured, to know how far apart to put
  // them once they open.
  const stack = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    const next: Record<string, number> = {};
    stack.current?.querySelectorAll<HTMLElement>("[data-toast]").forEach((el) => {
      next[el.dataset.toast!] = el.offsetHeight;
    });
    setHeights(next);
  }, [toasts]);
  const heightOf = (i: number) => heights[toasts[i]?.id] ?? 0;

  // Leaving is judged by where the pointer is, over the most room the toasts
  // have taken since it came: closing one of them moves the rest, and that
  // must not count as leaving. A closed one never reports the pointer leaving.
  const reach = useRef(0);
  useEffect(() => {
    const tall = toasts.reduce((sum, t) => sum + (heights[t.id] ?? 0) + GAP, 0);
    reach.current = hovered ? Math.max(reach.current, tall) : tall;
  }, [toasts, heights, hovered]);
  const leaveIfOut = (e: { clientX: number; clientY: number }) => {
    const box = stack.current?.getBoundingClientRect();
    const over =
      box && e.clientX > box.left && e.clientX < box.right &&
      e.clientY < box.bottom && e.clientY > box.bottom - reach.current;
    if (!over) setHovered(false);
  };
  useEffect(() => {
    if (!hovered) return;
    const gone = () => setHovered(false);
    document.addEventListener("pointermove", leaveIfOut);
    document.documentElement.addEventListener("pointerleave", gone);
    return () => {
      document.removeEventListener("pointermove", leaveIfOut);
      document.documentElement.removeEventListener("pointerleave", gone);
    };
  }, [hovered]);

  // Closed, the others wait unseen behind the newest. Opened, they come out
  // from behind it and spread upward, and they go back the same way.
  const place = (i: number) => {
    let y = 0;
    if (open) for (let j = i + 1; j < toasts.length; j++) y -= heightOf(j) + GAP;
    return { y, scale: 1, opacity: open || i === toasts.length - 1 ? 1 : 0 };
  };

  // Solid for nearly all of the way, so it is the movement that shows. With
  // reduced motion they only fade, in place.
  const olderMove = {
    ...(reduceMotion ? { duration: 0, delay: open ? 0 : FADE_S } : open ? SPRING_DEFAULT : SPRING_SNAPPY),
    opacity: { duration: FADE_S, delay: open || reduceMotion ? 0 : FADE_S, ease: "linear" as const },
  };

  // Flick sideways to dismiss: judged on where the flick would land.
  const onDragEnd = (id: string) => (e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const width = (e.target as HTMLElement | null)?.closest?.(".toast")?.clientWidth ?? 320;
    if (Math.abs(info.offset.x + project(info.velocity.x)) > width / 2) dismiss(id);
  };

  return createPortal(
    <div ref={stack} className={`toast-stack${held ? " toast-stack-held" : ""}`} role="region" aria-label="Notifications">
      <AnimatePresence initial={false}>
      {toasts.map((t, i) => {
        const depth = toasts.length - 1 - i;
        const at = place(i);
        const lines = t.description?.split("\n") ?? [];
        const behind = depth > 0 && !open;
        return (
          <motion.div
            key={t.id}
            className={`toast toast-${t.kind}${t.sticky ? " toast-sticky" : ""}${behind ? " toast-behind" : ""}`}
            role={t.kind === "error" ? "alert" : "status"}
            style={{ zIndex: toasts.length - depth }}
            // Rises in from the corner and leaves the way it came.
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
            animate={at}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: at.y + 12, scale: 0.96 }}
            transition={depth > 0 ? olderMove : reduceMotion ? { duration: 0 } : SPRING_DEFAULT}
            drag={reduceMotion ? false : "x"}
            dragSnapToOrigin
            dragElastic={0.6}
            onDragEnd={onDragEnd(t.id)}
            onPointerEnter={() => setHovered(true)}
            // A finger leaves as it lifts, wherever that is.
            onPointerLeave={(e) => (e.pointerType === "touch" ? setHovered(false) : leaveIfOut(e))}
            // Not after a click: that focus would hold the stack for good.
            onFocus={(e) => { if (e.target.matches(":focus-visible")) setFocusedId(t.id); }}
            onBlur={() => setFocusedId((cur) => (cur === t.id ? null : cur))}
          >
            <div className="toast-card">
            <div className="toast-body" data-toast={t.id} inert={behind}>
            <span className="toast-mark" aria-hidden="true">{MARKS[t.kind]}</span>
            {/* Long text is cut; the tooltip has it all. */}
            <span
              className="toast-text"
              title={[t.message, ...lines].join("\n")}
            >
              <span className="toast-msg" dir="auto">{t.message}</span>
              {/* One line per "\n", each with its own direction, so a
                  Hebrew name reads right-to-left without scrambling the
                  English around it. */}
              {lines.map((line, i) => (
                <span key={i} className="toast-desc" dir="auto">{line}</span>
              ))}
            </span>
            {t.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  t.action!.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button
              type="button"
              className="toast-close"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
            >
              <X size={14} strokeWidth={2.5} />
            </button>
            </div>
            </div>
            {depth === 0 && many && (
              <span className={`toast-more${open ? " is-off" : ""}`} aria-label={`${toasts.length - 1} more`}>
                +{toasts.length - 1}
              </span>
            )}
          </motion.div>
        );
      })}
      </AnimatePresence>
    </div>,
    document.body
  );
};

export default ToastList;
