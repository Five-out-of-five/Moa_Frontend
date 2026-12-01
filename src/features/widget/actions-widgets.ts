"use server";

import { z } from "zod";

import { isNextControlFlowError } from "@/lib/next-redirect";
import type { RoomWidget } from "@/types/db";

import { getDashboardSnapshot } from "./server";

/**
 * 사이드바가 쓰는 — 현재 방의 widgets 리스트. ServerComponent 쉘에서는 URL 을 모르므로
 * Client Sidebar 가 URL 에서 roomId 를 뽑아 이 Action 으로 lazy fetch 한다.
 *
 * ⚠️ 조회 실패해도 쉘 본문은 영향 받지 않도록 **빈 리스트 로 떨어뜨리는 쪽** 을 선택.
 *    메뉴가 안 뜨는 건 사용자가 "방 밖인가 봐" 정도로만 느껴 다른 네비로 이동할 수 있음.
 */
export type ListRoomWidgetsResult =
  | { kind: "ok"; widgets: RoomWidget[] }
  | { kind: "error"; message: string };

export async function listRoomWidgetsAction(
  input: unknown,
): Promise<ListRoomWidgetsResult> {
  const parsed = z
    .object({ roomId: z.number().int().positive() })
    .safeParse(input);
  if (!parsed.success) {
    return { kind: "error", message: "요청 형식이 올바르지 않습니다." };
  }
  const { roomId } = parsed.data;
  try {
    const snap = await getDashboardSnapshot(roomId);
    return { kind: "ok", widgets: snap.widgets };
  } catch (e) {
    if (isNextControlFlowError(e)) throw e;
    console.error("listRoomWidgetsAction failed:", e);
    return { kind: "error", message: "위젯 목록을 불러오지 못했어요." };
  }
}
