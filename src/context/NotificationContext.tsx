import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAuth } from "./AuthContext";
import { isDesktopEnv, notificationsSupported } from "../utility/notifications";
import { loadNotifSettings, saveNotifSettings, type NotifSettings } from "../utility/notifSettings";
import {
  disablePush,
  enablePush,
  getPushSubscription,
  isInstalledPwa,
  pushSupported,
} from "../utility/push";

// "unsupported" collapses the (no Notification API) case so callers don't have
// to special-case it everywhere.
export type PermissionState = NotificationPermission | "unsupported";

interface NotificationContextValue {
  settings: NotifSettings;
  changeSettings: (patch: Partial<NotifSettings>) => void;
  permission: PermissionState;
  requestPermission: () => Promise<PermissionState>;
  supported: boolean;
  isDesktop: boolean;
  // Installed PWA that can receive Web Push: reminders come from the server
  // and the in-app scan stays off.
  pushAvailable: boolean;
  installed: boolean;
  // This device holds a push subscription (also true in a browser tab of a
  // site whose installed app subscribed: same service worker).
  pushSubscribed: boolean;
  pushError: boolean;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const supported = notificationsSupported();
  const isDesktop = isDesktopEnv();
  const installed = isInstalledPwa();
  const pushAvailable = installed && supported && pushSupported();
  const { user, loading } = useAuth();
  const uid = user?.uid ?? null;

  const [settings, setSettings] = useState<NotifSettings>(loadNotifSettings);
  const [permission, setPermission] = useState<PermissionState>(
    supported ? Notification.permission : "unsupported"
  );

  const changeSettings = useCallback((patch: Partial<NotifSettings>) => {
    const next = { ...loadNotifSettings(), ...patch };
    setSettings(next);
    saveNotifSettings(next);
  }, []);

  const requestPermission = useCallback(async (): Promise<PermissionState> => {
    if (!supported) return "unsupported";
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      return result;
    } catch {
      return Notification.permission;
    }
  }, [supported]);

  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushError, setPushError] = useState(false);

  useEffect(() => {
    getPushSubscription()
      .then((s) => setPushSubscribed(!!s))
      .catch(() => {});
  }, []);

  // Keep this device's push subscription in step with the settings: subscribe
  // (and refresh tz / choices) when on and allowed, remove when off.
  useEffect(() => {
    if (!pushAvailable || !uid) return;
    let cancelled = false;
    const run = async () => {
      try {
        if (settings.enabled && permission === "granted") {
          await enablePush(uid, settings);
          if (!cancelled) setPushSubscribed(true);
        } else if (!settings.enabled) {
          await disablePush(uid);
          if (!cancelled) setPushSubscribed(false);
        }
        if (!cancelled) setPushError(false);
      } catch {
        if (!cancelled) setPushError(true);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [pushAvailable, uid, settings, permission]);

  // Signed out: drop the browser subscription so the previous account's
  // reminders stop reaching this device. Its doc can't be deleted without
  // auth; the server removes it on the next send (410 Gone).
  useEffect(() => {
    if (loading || uid) return;
    getPushSubscription()
      .then((s) => s?.unsubscribe())
      .then(() => setPushSubscribed(false))
      .catch(() => {});
  }, [loading, uid]);

  const value = useMemo<NotificationContextValue>(
    () => ({
      settings,
      changeSettings,
      permission,
      requestPermission,
      supported,
      isDesktop,
      pushAvailable,
      installed,
      pushSubscribed,
      pushError,
    }),
    [
      settings,
      changeSettings,
      permission,
      requestPermission,
      supported,
      isDesktop,
      pushAvailable,
      installed,
      pushSubscribed,
      pushError,
    ]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotifications = (): NotificationContextValue => {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error("useNotifications must be used within a NotificationProvider");
  return ctx;
};
