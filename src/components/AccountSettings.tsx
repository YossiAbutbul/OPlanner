import React, { useState } from "react";
import { Download } from "lucide-react";
import FieldLabel, { fieldProps } from "./FieldLabel";
import { SettingsGroup, SettingsRow } from "./SettingsGroup";
import { useAuth } from "../context/AuthContext";
import { usesPassword } from "../services/account";
import { exportData } from "../services/exportData";
import { messageOf } from "../utility/settingsText";

const MAX_NAME = 60;

interface Props {
  name: string;
  email: string | null;
  onDelete: () => void;
}

// Settings > Account: who they are, and what happens to their data.
const AccountSettings: React.FC<Props> = ({ name, email, onDelete }) => {
  const { rename } = useAuth();
  const [typed, setTyped] = useState(name);
  const [busy, setBusy] = useState<"name" | "export" | null>(null);
  const [error, setError] = useState<{ in: "name" | "export"; text: string } | null>(null);
  const next = typed.trim();
  const changed = next !== name;

  const run = async (what: "name" | "export", job: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError({ in: what, text: messageOf(e) });
    } finally {
      setBusy(null);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!next) setError({ in: "name", text: "Enter a name" });
    else if (changed) void run("name", () => rename(next));
  };

  const nameError = error?.in === "name" ? error.text : undefined;
  return (
    <>
      <SettingsGroup>
        <form className="stg-field" onSubmit={save}>
          <FieldLabel htmlFor="account-name" error={nameError}>
            Name
          </FieldLabel>
          <div className="stg-field-row">
            <input
              {...fieldProps("account-name", nameError)}
              type="text"
              dir="auto"
              autoComplete="name"
              maxLength={MAX_NAME}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setError(null);
              }}
            />
            <button type="submit" className="stg-btn is-primary" disabled={!changed || busy === "name"}>
              {busy === "name" ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
        <SettingsRow title={email ?? "No email"} sub={usesPassword() ? "Signs in with a password" : "Signs in with Google"} />
      </SettingsGroup>
      <SettingsGroup title="Your data">
        <SettingsRow
          title="Export"
          sub={
            error?.in === "export" ? (
              <span className="stg-row-error" role="alert">
                {error.text}
              </span>
            ) : (
              "Courses, tasks, grades and notes in one file"
            )
          }
        >
          <button type="button" className="stg-btn" onClick={() => void run("export", exportData)} disabled={busy === "export"}>
            <Download size={14} aria-hidden />
            {busy === "export" ? "Exporting…" : "Export"}
          </button>
        </SettingsRow>
        <button type="button" className="stg-row stg-row-btn is-danger" onClick={onDelete}>
          Delete account…
        </button>
      </SettingsGroup>
    </>
  );
};

export default AccountSettings;
