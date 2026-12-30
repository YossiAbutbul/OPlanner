import { useEffect, useState } from "react";
import { withKeyboard } from "../utility/keyboard";

/** How long a sheet takes to leave (Modal.css). */
const OUT_MS = 300;

/** Steps a bottom sheet through its life, so that it comes and goes in one
 *  movement with the phone's keyboard instead of before it:
 *  "in" waits below the screen, "up" rises and stays, "leaving" waits where it
 *  is, "out" goes down. With no keyboard about to move, nothing waits.
 *  Modal.css moves it: a transition, which a busy page doesn't hold up. */
export const useSheet = (isOpen: boolean, isSheet: boolean) => {
  const [stage, setStage] = useState<"closed" | "in" | "up" | "leaving" | "out">("closed");
  // It moves with the keyboard, at its pace.
  const [riding, setRiding] = useState(false);
  // Swiped away: it goes on from the finger, without waiting for anything.
  const [thrown, setThrown] = useState(false);
  // What had the focus before.
  const [opener, setOpener] = useState<Element | null>(null);

  if (isOpen && stage === "closed") {
    setStage(isSheet ? "in" : "up");
    setThrown(false);
    setOpener(document.activeElement);
  }
  if (isOpen && (stage === "leaving" || stage === "out")) setStage("up");
  if (!isOpen && (stage === "in" || stage === "up")) setStage(isSheet && !thrown ? "leaving" : "closed");

  useEffect(() => {
    if (stage === "out") {
      const timer = window.setTimeout(() => setStage("closed"), OUT_MS);
      return () => window.clearTimeout(timer);
    }
    if (stage !== "in" && stage !== "leaving") return;
    let stop = () => {};
    // The dialog focuses its first field on the next frame.
    const frame = requestAnimationFrame(() => {
      stop = withKeyboard(stage === "in", (rides) => {
        setRiding(rides);
        setStage(stage === "in" ? "up" : "out");
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, [stage]);

  return { stage, riding, thrown, opener, throwOut: () => setThrown(true) };
};
