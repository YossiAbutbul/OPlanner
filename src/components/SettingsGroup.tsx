import React from "react";

// What every settings page is built from: a titled group of rows, with the
// explanation under it instead of inside it.
export const SettingsGroup: React.FC<{ title?: string; note?: React.ReactNode; children: React.ReactNode }> = ({
  title,
  note,
  children,
}) => (
  <section className="stg-group">
    {title && <h4 className="stg-group-title">{title}</h4>}
    <div className="stg-card">{children}</div>
    {note && <div className="stg-note">{note}</div>}
  </section>
);

interface RowProps {
  title: React.ReactNode;
  sub?: React.ReactNode;
  icon?: React.ReactNode;
  // Makes the whole row a label, for a switch.
  asLabel?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
}

export const SettingsRow: React.FC<RowProps> = ({ title, sub, icon, asLabel, disabled, children }) => {
  const Tag = asLabel ? "label" : "div";
  return (
    <Tag className={`stg-row${disabled ? " is-disabled" : ""}`}>
      {icon}
      <span className="stg-row-text">
        <span className="stg-row-title">{title}</span>
        {sub && <span className="stg-row-sub">{sub}</span>}
      </span>
      {children}
    </Tag>
  );
};

export const SettingsSwitch: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}> = ({ checked, disabled, onChange }) => (
  <span className="stg-switch">
    <input
      type="checkbox"
      role="switch"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
    <span className="stg-switch-track" aria-hidden="true">
      <span className="stg-switch-thumb" />
    </span>
  </span>
);
