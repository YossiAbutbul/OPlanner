import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { usePopover } from "../../hooks/usePopover";

interface Props<T extends string | number> {
  title: string;
  value: T;
  options: readonly { value: T; label: string; className?: string }[];
  // What the button says, when that isn't the picked option's label.
  text?: string;
  onChange: (value: T) => void;
}

// A dropdown in the toolbar. Presses are kept from taking the focus, so the
// text selected in the editor stays selected.
const ToolbarSelect = <T extends string | number>({ title, value, options, text, onChange }: Props<T>) => {
  const { open, setOpen, pos, wrapRef, popRef } = usePopover(260, (rect) => ({ left: rect.left, minWidth: rect.width }));

  return (
    <div className="ne-fs-wrap" ref={wrapRef}>
      <button
        type="button"
        className="ne-fs-trigger"
        title={title}
        aria-label={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="ne-fs-value">{text ?? options.find((o) => o.value === value)?.label}</span>
        <ChevronDown className="ne-fs-caret" size={12} strokeWidth={2.5} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div ref={popRef} className="ne-fs-pop" role="listbox" aria-label={title} style={pos}>
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                className={`ne-fs-item ${o.className ?? ""} ${o.value === value ? "ne-fs-item-active" : ""}`}
                role="option"
                aria-selected={o.value === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                {o.label}
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};

export default ToolbarSelect;
