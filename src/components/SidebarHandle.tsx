import React, { useRef, useState } from "react";
import { saveWidth, showWidth, widthRange, type Side } from "../utility/sidebarWidth";
import "../css/SidebarHandle.css";

const STEP = 16;

// The edge between a sidebar and the page: drag it to resize, double-click
// for the default. Sits right beside its sidebar in App. The width moves
// without rendering, so a drag costs only layout.
const SidebarHandle: React.FC<{ side: Side }> = ({ side }) => {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; from: number; width: number | null } | null>(null);
  const [now, setNow] = useState<number>();

  // The variable's own value: padding outside it doesn't count.
  const current = () => {
    const bar = side === "left" ? ref.current?.previousElementSibling : ref.current?.nextElementSibling;
    return bar ? Math.round(parseFloat(getComputedStyle(bar).width)) : 0;
  };
  // Away from the window's edge is wider.
  const out = side === "left" ? 1 : -1;

  const set = (px: number | null) => {
    const width = showWidth(side, px);
    saveWidth(side, width);
    setNow(width ?? current());
  };

  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    delete document.documentElement.dataset.resizing;
    // A click that never moved keeps the default fluid.
    if (d.width !== null) set(d.width);
  };

  const { min, max } = widthRange(side);
  return (
    <div
      ref={ref}
      className={`side-handle is-${side}`}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={side === "left" ? "Resize the course list" : "Resize the side panel"}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={now ?? min}
      onFocus={() => setNow(current())}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // No text selection, and no focus ring from a mouse.
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, from: current(), width: null };
        document.documentElement.dataset.resizing = "";
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || (d.width === null && e.clientX === d.x)) return;
        d.width = showWidth(side, d.from + (e.clientX - d.x) * out);
      }}
      onLostPointerCapture={end}
      onDoubleClick={() => set(null)}
      onKeyDown={(e) => {
        const move = e.key === "ArrowRight" ? STEP * out : e.key === "ArrowLeft" ? -STEP * out : 0;
        if (move) set(current() + move);
        else if (e.key === "Home") set(min);
        else if (e.key === "End") set(max);
        else if (e.key === "Enter") set(null);
        else return;
        e.preventDefault();
      }}
    />
  );
};

export default SidebarHandle;
