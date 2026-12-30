import React, { useState } from "react";
import CustomSelect from "./CustomSelect";
import { SettingsGroup, SettingsRow, SettingsSwitch } from "./SettingsGroup";
import { useNotifications } from "../context/NotificationContext";
import { fireNotification, type ReminderTopic } from "../utility/notifications";
import { sendTestPush } from "../utility/push";
import { messageOf } from "../utility/settingsText";

const LEAD_OPTIONS = [5, 10, 15, 30, 60];
const HOUR_OPTIONS = [8, 12, 16, 17, 18, 19, 20, 21, 22];

const TOPICS: [ReminderTopic, string][] = [
  ["exams", "Exams tomorrow"],
  ["due", "Tasks due tomorrow"],
  ["start", "Tasks about to start"],
];

type Tone = "ok" | "warn" | "off";

// Settings > Reminders.
const ReminderSettings: React.FC = () => {
  const {
    settings,
    changeSettings,
    permission,
    requestPermission,
    supported,
    isDesktop,
    installed,
    pushAvailable,
    pushSubscribed,
    pushError,
  } = useNotifications();
  const [test, setTest] = useState<"sending" | "sent" | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  const toggle = (enabled: boolean) => {
    changeSettings({ enabled });
    if (enabled && usable && permission === "default") void requestPermission();
  };

  const sendTest = async () => {
    setTest("sending");
    setError(null);
    try {
      if (pushAvailable) await sendTestPush();
      else if (!(await fireNotification("Reminders work", "This is how OPlanner will remind you.", "test"))) {
        throw new Error("Your browser didn't show it. Check its notification settings.");
      }
      setTest("sent");
    } catch (e) {
      setError(messageOf(e));
      setTest(null);
    }
  };

  const off = !settings.enabled;
  const wants = (topic: ReminderTopic) => !settings.muted.includes(topic);

  return (
    <>
      <SettingsGroup note={!pushAvailable && usable && "Install the app to get reminders while it's closed."}>
        <SettingsRow asLabel title="Reminders">
          <SettingsSwitch checked={settings.enabled} onChange={toggle} />
        </SettingsRow>
        <SettingsRow
          title="This device"
          sub={
            <span className={`stg-status is-${error ? "warn" : tone}`} role="status">
              {error ?? (test === "sent" ? "Sent. Nothing showed up? Check this device's notification settings" : status)}
            </span>
          }
        >
          {usable && !off && permission === "default" && (
            <button type="button" className="stg-btn is-primary" onClick={() => void requestPermission()}>
              Allow…
            </button>
          )}
          {usable && !off && permission === "granted" && (!pushAvailable || pushSubscribed) && (
            <button type="button" className="stg-btn" onClick={() => void sendTest()} disabled={test === "sending"}>
              {test === "sending" ? "Sending…" : "Send a test"}
            </button>
          )}
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Remind me about">
        {TOPICS.map(([topic, title]) => (
          <SettingsRow key={topic} asLabel title={title} disabled={off}>
            <SettingsSwitch
              checked={wants(topic)}
              disabled={off}
              onChange={(on) =>
                changeSettings({
                  muted: on ? settings.muted.filter((t) => t !== topic) : [...settings.muted, topic],
                })
              }
            />
          </SettingsRow>
        ))}
        {/* In a browser tab, the day-before ones show as soon as it's open. */}
        {pushAvailable && (
          <SettingsRow title="The day before, at" disabled={off || (!wants("exams") && !wants("due"))}>
            <div className="stg-select">
              <CustomSelect
                id="rsx-hour"
                disabled={off || (!wants("exams") && !wants("due"))}
                value={String(settings.datedHour)}
                onChange={(v) => changeSettings({ datedHour: Number(v) })}
                options={HOUR_OPTIONS.map((h) => ({ value: String(h), label: `${String(h).padStart(2, "0")}:00` }))}
              />
            </div>
          </SettingsRow>
        )}
        <SettingsRow title="Before a task starts" disabled={off || !wants("start")}>
          <div className="stg-select">
            <CustomSelect
              id="rsx-lead"
              disabled={off || !wants("start")}
              value={String(settings.leadMinutes)}
              onChange={(v) => changeSettings({ leadMinutes: Number(v) })}
              options={LEAD_OPTIONS.map((m) => ({ value: String(m), label: `${m} minutes` }))}
            />
          </div>
        </SettingsRow>
      </SettingsGroup>
    </>
  );
};

export default ReminderSettings;
