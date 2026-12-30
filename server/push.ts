// Sending one Web Push message to one device, shared by the reminders
// (api/send-reminders.ts) and the test button (api/test-reminder.ts).
import type { DocumentData, DocumentReference } from "firebase-admin/firestore";
import webpush from "web-push";
import { isAllowedEndpoint, type PushMessage } from "./reminders.js";

export const setupPush = () =>
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ?? "",
    process.env.VITE_VAPID_PUBLIC_KEY ?? "",
    process.env.VAPID_PRIVATE_KEY ?? ""
  );

export type Device = { endpoint: string; keys: { p256dh: string; auth: string } };

// Clients write these docs, so check what's in one before using it.
export const readDevice = (data: DocumentData | undefined): Device | null => {
  const keys = data?.keys as { p256dh?: unknown; auth?: unknown } | undefined;
  return isAllowedEndpoint(data?.endpoint) && typeof keys?.p256dh === "string" && typeof keys.auth === "string"
    ? { endpoint: data.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
    : null;
};

// "gone": the device unsubscribed or the app was uninstalled. Its doc goes too.
export const sendPush = async (
  ref: DocumentReference,
  device: Device,
  msg: PushMessage,
  ttlSec: number
): Promise<"sent" | "gone" | "failed"> => {
  try {
    await webpush.sendNotification(device, JSON.stringify(msg), { TTL: ttlSec, urgency: "high" });
    return "sent";
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      await ref.delete();
      return "gone";
    }
    console.error("Push send failed", ref.path, status);
    return "failed";
  }
};
