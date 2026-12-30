import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Bell, Check, ChevronRight, KeyRound, Settings2 } from "lucide-react";
import Modal from "./Modal";
import ReminderSettings from "./ReminderSettings";
import SecuritySettings from "./SecuritySettings";
import { SettingsGroup, SettingsRow, SettingsSwitch } from "./SettingsGroup";
import { useConfettiPref } from "../hooks/useConfettiPref";
import { useThemePref } from "../hooks/useThemePref";
import { usesPassword } from "../services/account";
import { SPRING_SNAPPY } from "../utility/motion";
import type { ThemePref } from "../utility/theme";
import "../css/Settings.css";

export type SettingsSection = "general" | "reminders" | "security" | "account";

const SECTIONS: { id: SettingsSection; label: string; Icon: typeof Bell }[] = [
  { id: "general", label: "General", Icon: Settings2 },
  { id: "reminders", label: "Reminders", Icon: Bell },
  { id: "security", label: "Security", Icon: KeyRound },
];

const THEMES: [ThemePref, string][] = [
  ["light", "Light"],
  ["dark", "Dark"],
];

const NARROW = "(max-width: 700px)";

const useNarrow = () => {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const handle = (e: MediaQueryListEvent) => setNarrow(e.matches);
    mq.addEventListener("change", handle);
    return () => mq.removeEventListener("change", handle);
  }, []);
  return narrow;
};

const General: React.FC<{ onInstall?: () => void }> = ({ onInstall }) => {
  const [confettiOn, setConfettiOn] = useConfettiPref();
  const [theme, setTheme] = useThemePref();
  return (
    <>
      <section className="stg-group">
        <h4 className="stg-group-title">Appearance</h4>
        <div className="stg-themes" role="radiogroup" aria-label="Appearance">
          {THEMES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={theme === value}
              className="stg-theme"
              onClick={() => setTheme(value)}
            >
              {/* The app in miniature, in that appearance. */}
              <span className={`stg-mini is-${value}`} aria-hidden>
                <span className="stg-mini-side"><i /><i /><i /></span>
                <span className="stg-mini-page"><b /><u /><span><i /><i /></span></span>
              </span>
              <span className="stg-theme-label">
                <span className="stg-theme-check" aria-hidden>
                  {theme === value && <Check size={11} strokeWidth={3.4} />}
                </span>
                {label}
              </span>
            </button>
          ))}
        </div>
      </section>
      <SettingsGroup>
        <SettingsRow asLabel title="Confetti" sub="Celebrate when you finish a task">
          <SettingsSwitch checked={confettiOn} onChange={setConfettiOn} />
        </SettingsRow>
        {onInstall && (
          <SettingsRow title="Install OPlanner" sub="Open it like an app, with reminders while it's closed">
            <button type="button" className="stg-btn" onClick={onInstall}>
              Install
            </button>
          </SettingsRow>
        )}
      </SettingsGroup>
    </>
  );
};

interface Person {
  name: string;
  email: string | null;
  photo?: string | null;
}

const Avatar: React.FC<{ photo?: string | null }> = ({ photo }) => (
  <img src={photo || "./user-svgrepo-com.svg"} alt="" className="stg-avatar" referrerPolicy="no-referrer" />
);

const Account: React.FC<Person & { onDelete: () => void }> = ({ name, email, photo, onDelete }) => (
  <>
    <div className="stg-profile">
      <Avatar photo={photo} />
      <strong dir="auto">{name}</strong>
      {email && <span>{email}</span>}
    </div>
    {email && (
      <>
        <SettingsGroup>
          <SettingsRow title="You sign in with">
            <span className="stg-value">{usesPassword() ? "Email and password" : "Google"}</span>
          </SettingsRow>
        </SettingsGroup>
        <SettingsGroup note="Deletes your years, courses, tasks and notes for good. You'll be asked to confirm.">
          <button type="button" className="stg-row stg-row-btn is-danger" onClick={onDelete}>
            Delete account…
          </button>
        </SettingsGroup>
      </>
    )}
  </>
);

interface Props extends Person {
  isOpen: boolean;
  onClose: () => void;
  // Opens straight on a section, e.g. back from a sign-in it asked for.
  openOn?: SettingsSection | null;
  // Missing when the app is already installed.
  onInstall?: () => void;
  onDeleteAccount: () => void;
}

// Two panes on a wide screen; on a phone, a list whose rows open as pages of
// the same sheet.
const SettingsModal: React.FC<Props> = ({
  isOpen,
  onClose,
  name,
  email,
  photo,
  openOn = null,
  onInstall,
  onDeleteAccount,
}) => {
  const narrow = useNarrow();
  const reduceMotion = useReducedMotion();
  const [picked, setPicked] = useState<SettingsSection | null>(openOn);
  // Nothing slides until the first move between pages.
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setPicked(openOn);
    setMoved(false);
  }, [isOpen, openOn]);

  const go = (to: SettingsSection | null) => {
    setMoved(true);
    setPicked(to);
  };

  const section = picked ?? (narrow ? null : "general");
  const onPage = narrow && section !== null;
  const title = section === null ? "Settings" : section === "account" ? "Account" : SECTIONS.find((s) => s.id === section)?.label;

  // Pages come in from the right, and the list comes back from the left.
  const from = (x: number) => (!moved ? false : { opacity: 0, x: narrow && !reduceMotion ? x : 0 });
  const transition = narrow ? SPRING_SNAPPY : { duration: 0.14 };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} onBack={onPage ? () => go(null) : undefined}>
      <div className={`stg ${narrow ? "is-narrow" : ""}`}>
        {!onPage && (
          <motion.nav
            className="stg-nav"
            aria-label="Settings"
            initial={from(-28)}
            animate={{ opacity: 1, x: 0 }}
            transition={transition}
          >
            <button
              type="button"
              className="stg-me"
              aria-current={section === "account" ? "page" : undefined}
              onClick={() => go("account")}
            >
              <Avatar photo={photo} />
              <span className="stg-me-text">
                <strong dir="auto">{name}</strong>
                {email && <span>{email}</span>}
              </span>
              {narrow && <ChevronRight size={16} className="stg-chevron" aria-hidden />}
            </button>
            <div className="stg-nav-list">
              {SECTIONS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-current={section === id ? "page" : undefined}
                  onClick={() => go(id)}
                >
                  <span className={`stg-tile is-${id}`} aria-hidden>
                    <Icon size={14} strokeWidth={2.3} />
                  </span>
                  <span className="stg-nav-label">{label}</span>
                  {narrow && <ChevronRight size={16} className="stg-chevron" aria-hidden />}
                </button>
              ))}
            </div>
          </motion.nav>
        )}
        {section && (
          <motion.div
            key={section}
            className="stg-panel"
            initial={from(28)}
            animate={{ opacity: 1, x: 0 }}
            transition={transition}
          >
            {section === "general" && <General onInstall={onInstall} />}
            {section === "reminders" && <ReminderSettings />}
            {section === "security" && <SecuritySettings confirmed={openOn === "security"} />}
            {section === "account" && <Account name={name} email={email} photo={photo} onDelete={onDeleteAccount} />}
          </motion.div>
        )}
      </div>
    </Modal>
  );
};

export default SettingsModal;
