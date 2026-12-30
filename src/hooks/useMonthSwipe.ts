import { useEffect, useRef, useState } from "react";

/** Swipe a month grid sideways to change month. `slideDir` drives the grid's
 *  slide-in and clears itself once that has played. */
export const useMonthSwipe = (goPrev: () => void, goNext: () => void) => {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [slideDir, setSlideDir] = useState<"left" | "right" | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    start.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!start.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.current.x;
    const dy = t.clientY - start.current.y;
    start.current = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    setSlideDir(dx < 0 ? "left" : "right");
    if (dx < 0) goNext();
    else goPrev();
  };

  useEffect(() => {
    if (!slideDir) return;
    const t = setTimeout(() => setSlideDir(null), 220);
    return () => clearTimeout(t);
  }, [slideDir]);

  return { slideDir, setSlideDir, onTouchStart, onTouchEnd };
};
