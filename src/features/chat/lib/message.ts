import type { components } from "@/types/api";

import type { ChatMessage, MessageType } from "../types";

type MessageResponse = components["schemas"]["MessageResponse"];

/**
 * BE `MessageResponse` → FE `ChatMessage`.
 *
 * ⚠️ Server Action(message-actions) 과 Client 측 WS 이벤트 핸들러(RoomRealtime 리스너) 양쪽에서
 *    같은 매핑이 필요하다. Server Action 파일은 `"use server"` 라 Client import 가 안 돼 중립 lib 로
 *    분리. 두 경로가 동일한 shape 를 내보내야 낙관적 메시지 ↔ WS echo 교체가 어긋나지 않는다.
 * ⚠️ 삭제된 메시지는 content 를 "삭제된 메시지입니다." 로 치환해 둔다 — 리스트는 content 만
 *    보여도 삭제 여부가 명확하도록. `deleted` 플래그도 함께 내려 UI 가 별도 스타일을 줄 수 있다.
 */
export function mapMessage(res: MessageResponse): ChatMessage {
  return {
    id: res.messageId ?? 0,
    author: {
      accountId: res.sender?.accountId ?? 0,
      displayName: res.sender?.displayName ?? "알 수 없는 사용자",
    },
    createdAt: res.createdAt ?? new Date().toISOString(),
    content: res.deleted ? "삭제된 메시지입니다." : (res.content ?? ""),
    deleted: res.deleted ?? undefined,
    isSystem: res.messageType === "SYSTEM",
    edited: res.edited ?? undefined,
    clientMessageId: res.clientMessageId ?? undefined,
    messageType: (res.messageType as MessageType | undefined) ?? undefined,
  };
}
