import { readEventId, type RoomEvent } from "@/features/realtime/room-event";
import type { components } from "@/types/api";

import type { ChatMessage } from "../types";
import { mapMessage } from "./message";

export function applyMessageEvent(messages: readonly ChatMessage[], event: RoomEvent): readonly ChatMessage[] {
  if (!["MESSAGE_CREATED", "MESSAGE_UPDATED", "MESSAGE_DELETED"].includes(event.type)) return messages;
  const id = readEventId(event.payload, "messageId");
  if (!id) return messages;

  if (event.type === "MESSAGE_DELETED") {
    return messages.map((message) => message.id === id
      ? { ...message, content: "삭제된 메시지입니다.", deleted: true, pending: false }
      : message);
  }

  const response = event.payload as components["schemas"]["MessageResponse"];
  const incoming = mapMessage(response);
  if (event.type === "MESSAGE_UPDATED") {
    return messages.map((message) => message.id === id ? { ...message, ...incoming, pending: false } : message);
  }
  const existing = messages.findIndex((message) =>
    message.id === id || Boolean(incoming.clientMessageId && message.clientMessageId === incoming.clientMessageId));
  if (existing === -1) return [...messages, incoming];
  if (!messages[existing]?.pending) return messages;
  return messages.map((message, index) => index === existing ? incoming : message);
}
