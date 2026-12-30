import React, { useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import AuthPanel from "./AuthPanel";
import { SettingsSwitch } from "./SettingsGroup";
import { useAuth } from "../context/AuthContext";
import { answerApp, ConnectError, whoIsAsking } from "../services/connectedApps";
import { messageOf } from "../utility/settingsText";
import "../css/Login.css";
import "../css/Settings.css";
import "../css/ConnectPage.css";

const CAN = ["See your tasks, schedule and lectures", "See your grades, exam dates and course notes"];

// Where an app such as Claude sends the student to let it use the planner:
// /connect, with the app's request in the address.
const ConnectPage: React.FC = () => {
  const { user, loading, logout } = useAuth();
  const [query] = useState(() => location.search);
  const [asking, setAsking] = useState<{ name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Nothing can be allowed here: a broken link, or an app we don't know.
  const [refused, setRefused] = useState(false);
  // Off until the student turns it on, whatever the app asked for.
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);

  useEffect(() => {
    if (!user) return;
    let gone = false;
    whoIsAsking(query)
      .then((who) => !gone && setAsking(who))
      .catch((e: unknown) => {
        if (gone) return;
        if (e instanceof ConnectError && e.redirect) {
          location.replace(e.redirect);
          return;
        }
        setRefused(true);
        setError(messageOf(e));
      });
    return () => {
      gone = true;
    };
  }, [user, query]);

  const answer = async (decision: "allow" | "deny") => {
    setBusy(decision);
    setError(null);
    try {
      location.replace(await answerApp(query, decision, decision === "allow" && write));
    } catch (e) {
      setError(messageOf(e));
      setBusy(null);
    }
  };

  const waiting = loading || (user && !asking && !refused);

  return (
    <main className={`connect${user || loading ? "" : " lp"}`}>
      <section className="connect-card" aria-busy={!!waiting}>
        <img src="./pwa-icon.svg" alt="" className="connect-logo" />
        {waiting ? (
          <Loader2 className="app-loading-spin" size={24} aria-label="Loading" />
        ) : !user ? (
          <>
            <h1>Sign in to connect</h1>
            <p>An app wants to read your planner. Sign in to OPlanner first, then decide.</p>
            <AuthPanel />
          </>
        ) : refused || !asking ? (
          <>
            <h1>Can't connect</h1>
            <p role="alert">{error}</p>
            <a className="connect-btn" href={import.meta.env.BASE_URL}>
              Open OPlanner
            </a>
          </>
        ) : (
          <>
            <h1>Let {asking.name} read your planner?</h1>
            <p className="connect-as">
              <span>{user.email}</span>
              <button type="button" onClick={() => void logout().catch((e: unknown) => setError(messageOf(e)))} disabled={!!busy}>
                Not you?
              </button>
            </p>
            <ul>
              {CAN.map((line) => (
                <li key={line}>
                  <Check size={17} strokeWidth={2.6} aria-hidden />
                  {line}
                </li>
              ))}
              <li className="is-no">
                <X size={17} strokeWidth={2.6} aria-hidden />
                {write ? "Can't delete anything, or change grades, notes or exam dates" : "Can't change or delete anything"}
              </li>
            </ul>
            <label className="connect-write">
              <span>
                Let it add tasks too
                <small>And mark them done. You can undo it in Settings.</small>
              </span>
              <SettingsSwitch checked={write} disabled={!!busy} onChange={setWrite} />
            </label>
            {error && (
              <p className="connect-error" role="alert">
                {error}
              </p>
            )}
            <div className="connect-actions">
              <button type="button" className="connect-btn" onClick={() => void answer("deny")} disabled={!!busy}>
                Cancel
              </button>
              <button type="button" className="connect-btn is-primary" onClick={() => void answer("allow")} disabled={!!busy}>
                {busy === "allow" ? "Connecting…" : "Allow"}
              </button>
            </div>
            <p className="connect-foot">You can change this or disconnect it any time in Settings.</p>
          </>
        )}
      </section>
    </main>
  );
};

export default ConnectPage;
