import React from "react";
import CustomSelect from "./CustomSelect";
import { SettingsGroup, SettingsRow, SettingsSwitch } from "./SettingsGroup";
import { useNotifications } from "../context/NotificationContext";

const LEAD_OPTIONS = [5, 10, 15, 30, 60];

type Tone = "ok" | "warn" | "off";

// Settings > Reminders.
const ReminderSettings: React.FC = () => {
  const {
    settings,
    setEnabled,
    setLeadMinutes,
    permission,
    requestPermission,
    supported,
    isDesktop,
    installed,
    pushAvailable,
    pushSubscribed,
    pushError,
  } = useNotifications();

  // Installed app: Web Push, works while closed. Browser tab: desktop-only
  // in-app popups while the tab is open.
  const usable = pushAvailable || (supported && isDesktop);

  const [status, tone]: [string, Tone] = !supported
    ? ["Not supported in this browser", "off"]
    : installed && !pushAvailable
      ? ["Can't receive reminders in the background", "off"]
      : !usable
        ? ["Install OPlanner to your home screen to get them", "off"]
        : // The switch comes first: with reminders off, the browser's
          // permission doesn't matter, and a green "allowed" read as "on".
          !settings.enabled
          ? ["Off", "off"]
          : permission === "denied"
            ? ["Blocked. Allow notifications in your browser's settings", "warn"]
            : permission === "default"
              ? ["Waiting for you to allow notifications", "warn"]
              : !pushAvailable
                ? ["On while OPlanner is open", "ok"]
                : pushError
                  ? ["Couldn't register. Reopen the app to retry", "warn"]
                  : pushSubscribed
                    ? ["On, even when OPlanner is closed", "ok"]
                    : ["Turning on…", "ok"];

  // Turning reminders on is a user gesture, the only moment iOS lets us ask
  // for notification permission.
  const handleToggle = (enabled: boolean) => {
    setEnabled(enabled);
    if (enabled && usable && permission === "default") void requestPermission();
  };

  return (
    <SettingsGroup
      note={
        pushAvailable
          ? "Exams and tasks also remind you the evening before they're due."
          : "Exams and tasks also remind you the day before they're due. Install the app to get reminders while it's closed."
      }
    >
      <SettingsRow asLabel title="Reminders" sub="A popup when something is coming up">
        <SettingsSwitch checked={settings.enabled} onChange={handleToggle} />
      </SettingsRow>
      <SettingsRow title="Before a task starts" disabled={!settings.enabled}>
        <div className="stg-select">
          <CustomSelect
            id="rsx-lead"
            disabled={!settings.enabled}
            value={String(settings.leadMinutes)}
            onChange={(v) => setLeadMinutes(Number(v))}
            options={LEAD_OPTIONS.map((m) => ({ value: String(m), label: `${m} minutes` }))}
          />
        </div>
      </SettingsRow>
      <SettingsRow
        title="This device"
        sub={
          <span className={`stg-status is-${tone}`} role="status">
            {status}
          </span>
        }
      >
        {usable && settings.enabled && permission === "default" && (
          <button type="button" className="stg-btn is-primary" onClick={() => void requestPermission()}>
            Allow…
          </button>
        )}
      </SettingsRow>
    </SettingsGroup>
  );
};

export default ReminderSettings;
