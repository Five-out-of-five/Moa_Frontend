import type { Notification } from "@/types/db";

import { NOTIFICATION_GROUP_ORDER } from "./category-for-kind";

export function parseNotificationEvent(body: string): { notification: Notification; unreadCount: number } | null {
  try {
    const event: unknown = JSON.parse(body);
    if (!event || typeof event !== "object" || !("notification" in event) || !("unreadCount" in event)) return null;
    const { notification, unreadCount } = event;
    if (typeof unreadCount !== "number" || !Number.isSafeInteger(unreadCount) || unreadCount < 0) return null;
    if (!notification || typeof notification !== "object") return null;
    const notificationGroup = "group" in notification ? notification.group : undefined;
    if (!("notificationId" in notification) || typeof notification.notificationId !== "number"
      || !NOTIFICATION_GROUP_ORDER.some((group) => group === notificationGroup)
      || !("read" in notification) || typeof notification.read !== "boolean"
      || !("title" in notification) || typeof notification.title !== "string"
      || !("createdAt" in notification) || typeof notification.createdAt !== "string") return null;
    return { notification: notification as Notification, unreadCount };
  } catch {
    return null;
  }
}
