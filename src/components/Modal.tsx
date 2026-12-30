import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useDragControls,
  useReducedMotion,
  type PanInfo,
} from "framer-motion";
import { ChevronLeft, X } from "lucide-react";
import { SPRING_DEFAULT, SPRING_SHEET, project } from "../utility/motion";
import { useBackLayer } from "../hooks/useBackButton";
import { useLinger } from "../hooks/useLinger";
import { useSheet } from "../hooks/useSheet";
import "../css/Modal.css";

const SHEET_QUERY = "(max-width: 480px)";

// Phones get a bottom sheet; track the breakpoint so the motion matches.
const useIsSheet = () => {
  const [isSheet, setIsSheet] = useState(
    () => typeof window !== "undefined" && window.matchMedia(SHEET_QUERY).matches
  );
  useEffect(() => {
    const mq = window.matchMedia(SHEET_QUERY);
    const handle = (e: MediaQueryListEvent) => setIsSheet(e.matches);
    mq.addEventListener("change", handle);
    return () => mq.removeEventListener("change", handle);
  }, []);
  return isSheet;
};

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  closeOnOverlay?: boolean;
  // Set while a page inside the dialog is open: a back button joins the
  // title, and Escape or a click outside steps back instead of closing.
  onBack?: () => void;
}

// What a closing dialog showed: whoever opened it may have moved on already.
const Frozen = React.memo(
  ({ children }: { frozen: boolean; children: React.ReactNode }) => <>{children}</>,
  (_, next) => next.frozen
);

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const Modal: React.FC<ModalProps> = ({
  isOpen: asked,
  onClose,
  title,
  children,
  footer,
  closeOnOverlay = true,
  onBack,
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const linger = useLinger();
  const isOpen = asked && linger.open;
  const isSheet = useIsSheet();
  const reduceMotion = useReducedMotion();
  const { stage, riding, thrown, opener, throwOut } = useSheet(isOpen, isSheet && !reduceMotion);

  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  });

  useBackLayer(isOpen, onBack ?? onClose);

  // Escape closes, Tab traps focus inside the modal.
  useEffect(() => {
    if (!isOpen) return;

    // Lock body scroll while modal is open.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        (onBackRef.current ?? onClose)();
        return;
      }
      if (e.key !== "Tab") return;

      const root = modalRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => !el.hasAttribute("data-focus-skip"));
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey && (active === first || !root.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    // Focus the first focusable element inside the modal (skip the close
    // button if there's anything else interactive: close button focus on
    // open is jarring).
    requestAnimationFrame(() => {
      const root = modalRef.current;
      // A field with autoFocus already has it.
      if (!root || root.contains(document.activeElement)) return;
      const focusables = root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const first = focusables.length > 1 ? focusables[1] : focusables[0];
      // Still on its way in: scrolling to it would throw the page about.
      first?.focus({ preventScroll: true });
    });
    return () => {
      // Off the field at once, so the keyboard leaves with the dialog, and
      // back to the button that opened it.
      (document.activeElement as HTMLElement | null)?.blur();
      (opener as HTMLElement | null)?.focus?.({ preventScroll: true });
    };
  }, [isOpen, opener]);

  // Close only when both mousedown AND click happen on the overlay (not when
  // a text selection drag started inside the modal and released on overlay).
  const downOnOverlayRef = useRef(false);
  const dragControls = useDragControls();

  // Swipe-to-dismiss: decide from where the flick would come to rest, not
  // from where the finger let go, so a short fast flick still closes.
  const onSheetDragEnd = (_: unknown, info: PanInfo) => {
    const height = modalRef.current?.offsetHeight ?? 400;
    const restingY = info.offset.y + project(info.velocity.y);
    if (restingY > height * 0.5) {
      throwOut();
      onClose();
    }
  };

  const panel = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : isSheet
      ? {
          // Only a drag: Modal.css brings it in and takes it out.
          initial: { y: 0 },
          animate: { y: 0 },
          exit: thrown ? { y: "100%" } : { y: 0, transition: { duration: 0 } },
        }
      : {
          initial: { opacity: 0, scale: 0.94, y: 12 },
          animate: { opacity: 1, scale: 1, y: 0 },
          exit: { opacity: 0, scale: 0.97, y: 6 },
        };

  return createPortal(
    <AnimatePresence onExitComplete={() => !linger.open && linger.gone()}>
      {stage !== "closed" && (
    <motion.div
      key="overlay"
      className="app-modal-overlay"
      initial={{ opacity: 0 }}
      // It takes the sheet with it, so it goes last.
      animate={stage === "out" ? { opacity: 0, transition: { duration: 0.28, ease: "easeIn" } } : { opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      onMouseDown={(e) => {
        downOnOverlayRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (closeOnOverlay && downOnOverlayRef.current && e.target === e.currentTarget) {
          (onBack ?? onClose)();
        }
        downOnOverlayRef.current = false;
      }}
    >
      <motion.div
        ref={modalRef}
        className="app-modal"
        data-stage={stage}
        data-riding={riding || undefined}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        {...panel}
        transition={isSheet ? SPRING_SHEET : SPRING_DEFAULT}
        // Sheet tracks the finger 1:1 downward and rubber-bands upward. Only
        // the header starts a drag, so the body still scrolls normally.
        drag={isSheet && !reduceMotion ? "y" : false}
        dragListener={false}
        dragControls={dragControls}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.06, bottom: 1 }}
        dragMomentum={false}
        onDragEnd={onSheetDragEnd}
      >
        <Frozen frozen={stage === "leaving" || stage === "out"}>
        {/* Header wraps title + close so they stick together at the top of
            the sheet on mobile (where the body scrolls). Empty title still
            renders the bar so the close button is always present. */}
        <div
          className="app-modal-header"
          onPointerDown={(e) => {
            if (isSheet && !(e.target as HTMLElement).closest("button")) dragControls.start(e);
          }}
        >
          {isSheet && <span className="app-modal-grabber" aria-hidden />}
          {onBack && (
            <button className="app-modal-close app-modal-back" onClick={onBack} aria-label="Back" type="button">
              <ChevronLeft size={16} strokeWidth={2.6} />
            </button>
          )}
          {title ? <h3 className="app-modal-title">{title}</h3> : <span />}
          <button
            className="app-modal-close"
            onClick={onClose}
            aria-label="Close"
            type="button"
          >
            <X size={14} strokeWidth={2.6} />
          </button>
        </div>
        <div className="app-modal-body">{children}</div>
        {footer && <div className="app-modal-actions">{footer}</div>}
        </Frozen>
      </motion.div>
    </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export default Modal;
