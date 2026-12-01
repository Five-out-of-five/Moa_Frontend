"use server";

import { unstable_rethrow } from "next/navigation";

import { isRoomId } from "@/features/room/management/api-server";
import { discardRoomFileUpload, uploadRoomFile } from "@/features/room-files/upload-server";
import { ApiError } from "@/lib/api";
import { isMock } from "@/mocks/config";

function failure(error: unknown) {
  unstable_rethrow(error);
  return { error: error instanceof ApiError ? error.message : "파일을 올리지 못했어요." };
}

/**
 * 채팅 첨부 업로드(1단계) — 공용 `uploadRoomFile` 로 `CHAT_ATTACHMENT` 로 올리고 fileId 만 돌려준다.
 *
 * ⚠️ 업로드 자체만 책임지고, **메시지 전송은 별도** (`sendMessageAction` 에 `fileIds` 로 전달).
 *    전송이 실패했을 때는 호출부에서 `discardChatFile` 로 cleanup — 업무 첨부와 동일 패턴.
 */
export async function stageChatFile(
  roomId: number,
  data: FormData,
): Promise<{ fileId: number; name: string; size: number; error?: never } | { fileId?: never; error: string }> {
  const file = data.get("file");
  if (isMock || !isRoomId(roomId) || !(file instanceof File)) {
    return { error: "첨부 파일을 확인해 주세요." };
  }
  try {
    const { fileId } = await uploadRoomFile(roomId, "CHAT_ATTACHMENT", file);
    return { fileId, name: file.name, size: file.size };
  } catch (error) {
    return failure(error);
  }
}

/** 전송 실패 시 올려 둔 파일 즉시 폐기 (고아 파일 방지). 네트워크 에러는 조용히 삼킨다. */
export async function discardChatFile(roomId: number, fileId: number) {
  if (isMock || !isRoomId(roomId) || !isRoomId(fileId)) return;
  try {
    await discardRoomFileUpload(roomId, fileId);
  } catch (error) {
    unstable_rethrow(error);
  }
}
