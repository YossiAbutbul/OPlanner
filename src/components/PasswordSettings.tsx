import React, { useState } from "react";
import FieldLabel, { fieldProps } from "./FieldLabel";
import Reveal from "./Reveal";
import { SettingsGroup, SettingsRow } from "./SettingsGroup";
import { useFieldErrors } from "../hooks/useFieldErrors";
import { changePassword } from "../services/account";
import { messageOf } from "../utility/settingsText";

const NOW = "password-now";
const NEXT = "password-next";

// Settings > Security, for accounts that sign in with a password.
const PasswordSettings: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // The server's answer, said beside the current password.
  const [refused, setRefused] = useState<string | null>(null);
  const { errorOf, show, check } = useFieldErrors(
    {
      [NOW]: !now ? "Enter your password" : refused,
      [NEXT]: next.length < 6 ? "At least 6 characters" : next === now && "Pick a different one",
    },
    open
  );

  const toggle = () => {
    setOpen(!open);
    setNow("");
    setNext("");
    setRefused(null);
    setDone(false);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || (!refused && !check())) return;
    setBusy(true);
    setRefused(null);
    try {
      await changePassword(now, next);
      toggle();
      setDone(true);
    } catch (err) {
      setRefused(messageOf(err));
      show(NOW);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsGroup>
      <SettingsRow title="Password" sub={done && <span role="status">Changed. Other devices need to sign in again.</span>}>
        <button type="button" className="stg-btn" onClick={toggle} disabled={busy} aria-expanded={open}>
          {open ? "Cancel" : "Change…"}
        </button>
      </SettingsRow>
      <Reveal show={open}>
        <form className="stg-field" onSubmit={(e) => void save(e)}>
          <FieldLabel htmlFor={NOW} error={errorOf(NOW)}>
            Current password
          </FieldLabel>
          <input
            {...fieldProps(NOW, errorOf(NOW))}
            type="password"
            autoComplete="current-password"
            value={now}
            onChange={(e) => {
              setNow(e.target.value);
              setRefused(null);
            }}
          />
          <FieldLabel htmlFor={NEXT} error={errorOf(NEXT)}>
            New password
          </FieldLabel>
          <input
            {...fieldProps(NEXT, errorOf(NEXT))}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
          <button type="submit" className="stg-btn is-primary" disabled={busy}>
            {busy ? "Saving…" : "Save password"}
          </button>
        </form>
      </Reveal>
    </SettingsGroup>
  );
};

export default PasswordSettings;
