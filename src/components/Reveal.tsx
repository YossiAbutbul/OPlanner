import React, { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface Props {
  show: boolean;
  // Opens sideways inside a .modal-pair row instead of downward.
  sideways?: boolean;
  children: React.ReactNode;
}

// A form field that comes and goes: it opens up its own space, so the dialog
// around it grows and shrinks smoothly instead of jumping.
const Reveal: React.FC<Props> = ({ show, sideways = false, children }) => {
  const reduceMotion = useReducedMotion();
  // Editors fill their fields just after opening. That settles at once; only
  // what the student changes afterwards moves.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 250);
    return () => window.clearTimeout(t);
  }, []);

  const closed = sideways
    ? { flexGrow: 0, marginLeft: 0, opacity: 0, overflow: "hidden" }
    : { height: 0, opacity: 0, overflow: "hidden" };
  const open = sideways
    ? { flexGrow: 1, marginLeft: 12, opacity: 1, transitionEnd: { overflow: "visible" } }
    : { height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } };

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          className={sideways ? "modal-reveal-side" : "modal-reveal"}
          initial={closed}
          animate={open}
          exit={closed}
          transition={settled && !reduceMotion ? { duration: 0.28, ease: EASE } : { duration: 0 }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default Reveal;
