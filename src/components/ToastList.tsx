import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from "framer-motion";
import { useToast, useToastQueue } from "../context/ToastContext";
import { SPRING_DEFAULT, project } from "../utility/motion";

const ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
};

// Mirrors the TTL logic in ToastContext so the progress-bar countdown
// stays in sync with auto-dismiss timing.
const ttlFor = (kind: keyof typeof ICONS) =>
  kind === "error" ? 6000 : 4500;

const ToastList: React.FC = () => {
  const toasts = useToastQueue();
  const { dismiss, pause, resume } = useToast();
  const reduceMotion = useReducedMotion();

  // While the pointer is on a toast, nothing auto-dismisses. The whole stack
  // holds, not just that toast: a neighbour expiring would slide the one being
  // read out from under the pointer. Checked against the queue, because a
  // toast removed under the pointer never reports it leaving.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const held = toasts.some((t) => t.id === hoveredId);
  useEffect(() => {
    if (!held) return;
    pause();
    return resume;
  }, [held, pause, resume]);

  // Flick sideways to dismiss: judged on where the flick would land.
  const onDragEnd = (id: string) => (e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const width = (e.target as HTMLElement | null)?.closest?.(".toast")?.clientWidth ?? 320;
    if (Math.abs(info.offset.x + project(info.velocity.x)) > width / 2) dismiss(id);
  };

  return createPortal(
    <div className={`toast-stack${held ? " toast-stack-held" : ""}`} role="region" aria-label="Notifications">
      <AnimatePresence initial={false}>
      {toasts.map((t) => {
        const Icon = ICONS[t.kind];
        return (
          <motion.div
            key={t.id}
            layout={!reduceMotion}
            className={`toast toast-${t.kind}${t.sticky ? " toast-sticky" : ""}`}
            role={t.kind === "error" ? "alert" : "status"}
            style={{ ["--toast-ttl" as string]: `${ttlFor(t.kind)}ms` }}
            // Rises in from the corner and leaves the way it came.
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
            transition={SPRING_DEFAULT}
            drag={reduceMotion ? false : "x"}
            dragSnapToOrigin
            dragElastic={0.6}
            onDragEnd={onDragEnd(t.id)}
            onPointerEnter={() => setHoveredId(t.id)}
            onPointerLeave={() => setHoveredId((cur) => (cur === t.id ? null : cur))}
          >
            <span className="toast-icon">
              <Icon size={18} strokeWidth={2.4} />
            </span>
            <span className="toast-text">
              <span className="toast-msg" dir="auto">{t.message}</span>
              {/* One line per "\n", each with its own direction, so a
                  Hebrew name reads right-to-left without scrambling the
                  English around it. */}
              {t.description?.split("\n").map((line, i) => (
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
          </motion.div>
        );
      })}
      </AnimatePresence>
    </div>,
    document.body
  );
};

export default ToastList;
