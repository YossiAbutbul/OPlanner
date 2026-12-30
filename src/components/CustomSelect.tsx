import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { usePopover } from "../hooks/usePopover";
import "../css/CustomSelect.css";

export interface CustomSelectOption {
  value: string;
  label: string;
}

interface Props {
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  // A round icon button instead of a field; the list opens under it with
  // `label` as its heading.
  icon?: React.ReactNode;
  label?: string;
}

const ICON_LIST_WIDTH = 250;

const CustomSelect: React.FC<Props> = ({
  value,
  options,
  onChange,
  placeholder = "Select",
  id,
  disabled = false,
  icon,
  label,
}) => {
  const { open, setOpen, pos, wrapRef, popRef } = usePopover(240, (rect) =>
    icon
      ? { left: Math.max(8, rect.right - ICON_LIST_WIDTH), width: ICON_LIST_WIDTH }
      : { left: rect.left, width: rect.width }
  );

  const selected = options.find((o) => o.value === value);

  // Force-close if the control becomes disabled while open.
  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open, setOpen]);

  return (
    <div className={icon ? "cs-wrap is-icon" : "cs-wrap"} ref={wrapRef}>
      {icon ? (
        <button
          type="button"
          className="cs-icon"
          disabled={disabled}
          aria-label={label}
          aria-expanded={open}
          title={label}
          onClick={() => setOpen((v) => !v)}
        >
          {icon}
        </button>
      ) : (
      <button
        id={id}
        type="button"
        className="cs-trigger"
        disabled={disabled}
        aria-disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
      >
        <span className={`cs-value ${selected ? "" : "cs-value-empty"}`}>
          {selected?.label ?? placeholder}
        </span>
        <svg
          className={`cs-chevron ${open ? "cs-chevron-open" : ""}`}
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="3 5 7 9 11 5" />
        </svg>
      </button>
      )}

      {open && pos && createPortal(
        <div
          ref={popRef}
          className="cs-popover"
          style={{ top: pos.top, left: pos.left, width: pos.width }}
        >
          {icon && label && <span className="cs-heading">{label}</span>}
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              className={`cs-option ${o.value === value ? "cs-option-active" : ""}`}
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

export default CustomSelect;
