import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { RefreshCw, WifiOff } from "lucide-react";
import { useUpdate } from "../context/UpdateContext";

type Phase = "idle" | "checking" | "ok" | "err";

// One turn of the arrows, as in Sidebar.css.
const TURN_MS = 700;
const ANSWER_MS = 3500;

const LABEL: Record<Exclude<Phase, "idle">, string> = {
  checking: "Checking…",
  ok: "Up to date",
  err: "Couldn't check",
};

// Check for updates, in the settings menu. The row gives its own answer for
// a few seconds: a toast would mean closing the menu to see it.
const UpdateRow: React.FC = () => {
  const update = useUpdate();
  const [phase, setPhase] = useState<Phase>("idle");
  const reduceMotion = useReducedMotion();
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  useEffect(() => {
    if (phase !== "ok" && phase !== "err") return;
    const t = window.setTimeout(() => setPhase("idle"), ANSWER_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  const check = async () => {
    if (phase === "checking") return;
    if (update.needRefresh) {
      update.applyUpdate();
      return;
    }
    setPhase("checking");
    const started = performance.now();
    const result = await update.checkForUpdates();
    // The arrows finish the turn they're in, and always make at least one.
    if (!reduceMotion) {
      const spent = performance.now() - started;
      await new Promise((r) => window.setTimeout(r, Math.max(1, Math.ceil(spent / TURN_MS)) * TURN_MS - spent));
    }
    // "available" needs no answer: the row itself now offers the update.
    if (!gone.current) setPhase(result === "current" ? "ok" : result === "offline" ? "err" : "idle");
  };

  const label =
    phase !== "idle"
      ? LABEL[phase]
      : !update.needRefresh
        ? "Check for updates"
        : update.nextVersion
          ? `Update to ${update.nextVersion}`
          : "Update now";
  const away = { opacity: 0, filter: reduceMotion ? "blur(0px)" : "blur(3px)" };

  return (
    <button type="button" className="settings-update" data-phase={phase} onClick={() => void check()} aria-busy={phase === "checking"}>
      <span className="settings-update-icon" aria-hidden>
        <RefreshCw size={15} />
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12.5 9.5 18 20 6.5" pathLength={1} />
        </svg>
        <WifiOff size={15} />
      </span>
      <span className="settings-update-label">
        <AnimatePresence initial={false}>
          <motion.span
            key={label}
            initial={away}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            exit={away}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            {label}
          </motion.span>
        </AnimatePresence>
      </span>
      <span className="settings-version">v{update.version}</span>
      <span className="sr-only" role="status">
        {phase === "ok" || phase === "err" ? LABEL[phase] : ""}
      </span>
    </button>
  );
};

export default UpdateRow;
