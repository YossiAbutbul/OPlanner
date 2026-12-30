import React from "react";
import { createPortal } from "react-dom";
import { Highlighter } from "lucide-react";
import { usePopover } from "../../hooks/usePopover";

const HIGHLIGHT_COLORS: { label: string; value: string; swatch: string }[] = [
  { label: "None", value: "transparent", swatch: "transparent" },
  { label: "Yellow", value: "#fff59d", swatch: "#fff59d" },
  { label: "Green", value: "#a5d6a7", swatch: "#a5d6a7" },
  { label: "Blue", value: "#90caf9", swatch: "#90caf9" },
  { label: "Pink", value: "#f48fb1", swatch: "#f48fb1" },
  { label: "Orange", value: "#ffcc80", swatch: "#ffcc80" },
];

interface Props {
  onPick: (color: string) => void;
}

const HighlightPicker: React.FC<Props> = ({ onPick }) => {
  const { open, setOpen, pos, wrapRef, popRef } = usePopover(50, (rect) => ({
    left: Math.max(8, Math.min(rect.left, window.innerWidth - 218)),
  }));

  return (
    <div className="ne-hl-wrap" ref={wrapRef}>
      <button
        type="button"
        className="ne-btn"
        title="Highlight"
        aria-label="Highlight"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <Highlighter size={14} strokeWidth={2.5} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div ref={popRef} className="ne-hl-pop" style={pos}>
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                className={`ne-hl-swatch ${c.value === "transparent" ? "ne-hl-swatch-none" : ""}`}
                style={{ background: c.swatch }}
                title={c.label}
                aria-label={c.label}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep editor selection
                  onPick(c.value);
                  setOpen(false);
                }}
              />
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};

export default HighlightPicker;
