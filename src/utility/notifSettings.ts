import { lsCache } from "../hooks/useLocalStorageCache";
import type { ReminderTopic } from "./notifications";

// This device's reminder choices, kept on the device.
export interface NotifSettings {
  enabled: boolean;
  leadMinutes: number; // lead time for the "starts in N min" task reminder
  datedHour: number; // when "due tomorrow" and "exam tomorrow" are pushed
  muted: ReminderTopic[];
}

export const DEFAULT_NOTIF_SETTINGS: NotifSettings = { enabled: true, leadMinutes: 15, datedHour: 18, muted: [] };

const SETTINGS_KEY = "oplanner.notif.settings";
const TOPICS: ReminderTopic[] = ["exams", "due", "start"];

export const loadNotifSettings = (): NotifSettings => {
  const raw = lsCache.read<Partial<NotifSettings>>(SETTINGS_KEY);
  const base = DEFAULT_NOTIF_SETTINGS;
  const { leadMinutes, datedHour, muted } = raw ?? {};
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : base.enabled,
    leadMinutes: typeof leadMinutes === "number" && leadMinutes >= 0 ? leadMinutes : base.leadMinutes,
    datedHour:
      typeof datedHour === "number" && Number.isInteger(datedHour) && datedHour >= 0 && datedHour <= 23
        ? datedHour
        : base.datedHour,
    muted: Array.isArray(muted) ? TOPICS.filter((t) => muted.includes(t)) : base.muted,
  };
};

export const saveNotifSettings = (next: NotifSettings): void => lsCache.write(SETTINGS_KEY, next);
