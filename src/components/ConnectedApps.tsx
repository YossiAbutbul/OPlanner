import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Copy } from "lucide-react";
import AppLogo from "./AppLogo";
import { NoteOrError } from "./FieldLabel";
import { SettingsGroup, SettingsRow, SettingsSwitch } from "./SettingsGroup";
import {
  disconnectApp,
  lastConnectedApps,
  letAppWrite,
  listConnectedApps,
  undoAppChange,
  type AppChange,
  type ConnectedApp,
} from "../services/connectedApps";
import { ADDRESS, APPS, appName, type AppSetup } from "../utility/connectedApps";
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

const SHOWN = 5;
const DID = { added: "Added", done: "Marked done", reopened: "Marked not done" };

// Holds the place of a change while the list is on its way.
const LoadingChange: React.FC = () => (
  <div role="status" aria-label="Loading recent changes">
    <SettingsRow
      title={<span className="skeleton stg-skel is-title" />}
      sub={<span className="skeleton stg-skel is-sub" />}
    >
      <span className="skeleton stg-skel is-btn" />
    </SettingsRow>
  </div>
);

// What the apps changed lately, each with a way back. Null: still loading.
const RecentChanges: React.FC<{ changes: AppChange[] | null; onUndone: (id: string) => void }> = ({
  changes,
  onUndone,
}) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const undo = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await undoAppChange(id);
      onUndone(id);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsGroup title="Recent changes" note={<NoteOrError error={error}>Changes can be undone for a week.</NoteOrError>}>
      {!changes && <LoadingChange />}
      {changes?.length === 0 && <SettingsRow title={<span className="stg-none">No recent changes</span>} />}
      {changes && (all ? changes : changes.slice(0, SHOWN)).map((c) => (
        <SettingsRow
          key={c.id}
          title={<bdi>{c.names.length === 1 ? c.names[0] : `${c.names.length} tasks`}</bdi>}
          sub={
            <>
              {DID[c.kind]} by {appName(c.app) ?? "an app"}, {shortDay(c.at)}
              {c.course && (
                <>
                  {" · "}
                  <bdi>{c.course}</bdi>
                </>
              )}
            </>
          }
        >
          <button
            type="button"
            className="stg-btn"
            onClick={() => void undo(c.id)}
            disabled={busy !== null}
            aria-label={`Undo: ${DID[c.kind]} ${c.names.join(", ")}`}
          >
            {busy === c.id ? "Undoing…" : "Undo"}
          </button>
        </SettingsRow>
      ))}
      {changes && !all && changes.length > SHOWN && (
        <button type="button" className="stg-row stg-row-btn" onClick={() => setAll(true)}>
          Show all {changes.length}
        </button>
      )}
    </SettingsGroup>
  );
};

// Settings > Connected apps: every app that can use the planner, connected
// or not, in one list.
const ConnectedApps: React.FC = () => {
  // Starts from what was true last time. Null: never loaded on this device.
  const [connected, setConnected] = useState<ConnectedApp[] | null>(lastConnectedApps);
  const [changes, setChanges] = useState<AppChange[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The app whose steps, or whose "are you sure", is showing.
  const [open, setOpen] = useState<string | null>(null);
  // Worth a place while loading, or empty, only once an app is connected.
  const showChanges = changes?.length || (connected?.length && (changes || !error));
  const transition = useReducedMotion() ? { duration: 0 } : SPRING_SNAPPY;

  useEffect(() => {
    let gone = false;
    const load = () =>
      listConnectedApps()
        .then((list) => {
          if (gone) return;
          setConnected(list.apps);
          setChanges(list.changes);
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

  const allowWrite = async (id: string, write: boolean) => {
    const show = (on: boolean) => setConnected((list) => (list ?? []).map((c) => (c.id === id ? { ...c, write: on } : c)));
    setBusy(true);
    setError(null);
    show(write);
    try {
      await letAppWrite(id, write);
    } catch (e) {
      show(!write);
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const action = (app: AppSetup, connection?: ConnectedApp) => {
    // Not known yet: the button is in place, and wakes up with the answer.
    if (!connected && !error) {
      return (
        <button type="button" className="stg-btn is-primary" disabled aria-label={`Connect ${app.name}`}>
          Connect
        </button>
      );
    }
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
    return (
      <button
        type="button"
        className={`stg-btn${open === app.id ? "" : " is-primary"}`}
        onClick={() => setOpen(open === app.id ? null : app.id)}
        aria-expanded={open === app.id}
        aria-label={open === app.id ? undefined : `Connect ${app.name}`}
      >
        {open === app.id ? "Cancel" : "Connect"}
      </button>
    );
  };

  return (
    <>
      <SettingsGroup
        note={
          <NoteOrError error={error}>
            They can read your planner, grades and notes included. They can never delete anything, or change your grades,
            notes or exam dates.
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
                  connection && (
                    <span className="stg-connected">
                      {connection.lastUsedAt
                        ? `Connected, last used ${shortDay(connection.lastUsedAt)}`
                        : `Connected ${shortDay(connection.createdAt)}`}
                    </span>
                  )
                }
              >
                {action(app, connection)}
              </SettingsRow>
              {connection && (
                <SettingsRow asLabel title="Can add tasks" sub="And mark them done" disabled={busy}>
                  <SettingsSwitch
                    checked={connection.write === true}
                    disabled={busy}
                    onChange={(on) => void allowWrite(connection.id, on)}
                  />
                </SettingsRow>
              )}
              <AnimatePresence initial={false}>
                {!connection && open === app.id && (
                  <motion.div initial={CLOSED} animate={OPEN} exit={CLOSED} transition={transition}>
                    {app.needs && <p className="stg-needs">{app.needs}</p>}
                    <ol className="stg-steps">
                      {app.paste && <CopyAddress />}
                      {app.steps.map((step) => (
                        <li key={step}>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                    <a className="stg-btn is-primary stg-open" href={app.open} target="_blank" rel="noopener noreferrer">
                      Open {app.name}
                    </a>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </SettingsGroup>
      {showChanges ? (
        <RecentChanges
          changes={changes}
          onUndone={(id) => setChanges((list) => list && list.filter((c) => c.id !== id))}
        />
      ) : null}
    </>
  );
};

export default ConnectedApps;
