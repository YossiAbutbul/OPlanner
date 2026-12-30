import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Copy } from "lucide-react";
import AppLogo from "./AppLogo";
import { NoteOrError } from "./FieldLabel";
import { SettingsGroup, SettingsRow } from "./SettingsGroup";
import { disconnectApp, listConnectedApps, type ConnectedApp } from "../services/connectedApps";
import { ADDRESS, APPS, type AppSetup } from "../utility/connectedApps";
import { SPRING_SNAPPY } from "../utility/motion";
import { messageOf, shortDay } from "../utility/settingsText";

const CopyAddress: React.FC = () => {
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ADDRESS);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard here: select it, to copy by hand.
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
    }
  };

  return (
    <li>
      <span>
        Copy the address
        <code ref={code} className="stg-code">
          {ADDRESS}
        </code>
      </span>
      <button type="button" className="stg-btn" onClick={() => void copy()} aria-label="Copy the address">
        {copied ? <Check size={14} strokeWidth={2.6} aria-hidden /> : <Copy size={14} aria-hidden />}
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </li>
  );
};

const CLOSED = { height: 0, opacity: 0, overflow: "hidden" };
const OPEN = { height: "auto", opacity: 1, overflow: "hidden" };

// Settings > Connected apps: every app that can read the planner, connected
// or not, in one list.
const ConnectedApps: React.FC = () => {
  // Null until the list has loaded.
  const [connected, setConnected] = useState<ConnectedApp[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The app whose steps, or whose "are you sure", is showing.
  const [open, setOpen] = useState<string | null>(null);
  const transition = useReducedMotion() ? { duration: 0 } : SPRING_SNAPPY;

  useEffect(() => {
    let gone = false;
    const load = () =>
      listConnectedApps()
        .then((list) => {
          if (gone) return;
          setConnected(list);
          setError(null);
        })
        .catch((e: unknown) => !gone && setError(messageOf(e)));
    void load();
    // Back from allowing one in another window.
    window.addEventListener("focus", load);
    return () => {
      gone = true;
      window.removeEventListener("focus", load);
    };
  }, []);

  const disconnect = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await disconnectApp(id);
      setConnected((list) => (list ?? []).filter((c) => c.id !== id));
      setOpen(null);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const action = (app: AppSetup, connection?: ConnectedApp) => {
    // Not known yet: no button, rather than one that changes.
    if (!connected && !error) return null;
    if (connection) {
      return open === app.id ? (
        <span className="stg-actions">
          <button type="button" className="stg-btn" onClick={() => setOpen(null)} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="stg-btn is-danger" onClick={() => void disconnect(connection.id)} disabled={busy}>
            {busy ? "Removing…" : "Disconnect"}
          </button>
        </span>
      ) : (
        <button type="button" className="stg-btn" onClick={() => setOpen(app.id)} aria-label={`Remove ${app.name}`}>
          Remove
        </button>
      );
    }
    return app.steps ? (
      <button
        type="button"
        className={`stg-btn${open === app.id ? "" : " is-primary"}`}
        onClick={() => setOpen(open === app.id ? null : app.id)}
        aria-expanded={open === app.id}
        aria-label={open === app.id ? undefined : `Connect ${app.name}`}
      >
        {open === app.id ? "Cancel" : "Connect"}
      </button>
    ) : (
      <a
        className="stg-btn is-primary"
        href={app.open}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Connect ${app.name}`}
      >
        Connect
      </a>
    );
  };

  return (
    <SettingsGroup
      note={
        <NoteOrError error={error}>
          They can read your planner, grades and notes included, but not change it.
        </NoteOrError>
      }
    >
      {APPS.map((app) => {
        const connection = connected?.find((c) => c.app === app.id);
        return (
          <div key={app.id} className="stg-app">
            <SettingsRow
              icon={<AppLogo id={app.id} />}
              title={app.name}
              sub={
                connection ? (
                  <span className="stg-connected">
                    {connection.lastUsedAt
                      ? `Connected, last used ${shortDay(connection.lastUsedAt)}`
                      : `Connected ${shortDay(connection.createdAt)}`}
                  </span>
                ) : (
                  app.about
                )
              }
            >
              {action(app, connection)}
            </SettingsRow>
            <AnimatePresence initial={false}>
              {app.steps && !connection && open === app.id && (
                <motion.div initial={CLOSED} animate={OPEN} exit={CLOSED} transition={transition}>
                  <ol className="stg-steps">
                    <CopyAddress />
                    <li>
                      <span>{app.steps}</span>
                      <a
                        className="stg-btn is-primary"
                        href={app.open}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${app.name}`}
                      >
                        Open
                      </a>
                    </li>
                  </ol>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </SettingsGroup>
  );
};

export default ConnectedApps;
