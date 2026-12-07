import { readEventId } from "@/features/realtime/room-event";

export function parseChannelEvent(body: string) {
  try {
    const value: unknown = JSON.parse(body);
    if (!value || typeof value !== "object" || !("type" in value)) return null;
    const channelId = readEventId(value, "channelId");
    if (!channelId) return null;
    const { type } = value;
    const roomId = readEventId(value, "roomId");
    if (type === "UNREAD_CHANGED" && "unreadCount" in value && typeof value.unreadCount === "number"
      && Number.isSafeInteger(value.unreadCount) && value.unreadCount >= 0) {
      return { type, channelId, roomId, unreadCount: value.unreadCount } as const;
    }
    if (type === "INVITED" || type === "KICKED" || type === "DIRECT_UNHIDDEN") {
      return { type, channelId, roomId } as const;
    }
  } catch {
    return null;
  }
  return null;
}

export const MY_CHANNELS_TOPIC = "/user/queue/channels";
