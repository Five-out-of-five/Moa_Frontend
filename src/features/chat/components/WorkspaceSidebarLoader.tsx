import { listMyRoomProfiles } from "@/features/room/profile/server";

import { listMyChannels, listMyDmThreads } from "../server";
import { ChatSidebarFallback } from "./ChatSidebar";
import { WorkspaceSidebar } from "./WorkspaceSidebar";

/**
 * 셸 좌측 사이드바 서버 로더 — 채팅 데이터 (채널·DM·프로필) 만 먼저 선패치해 넘기고,
 * 현재 방의 widgets 는 WorkspaceSidebar 가 URL 에서 roomId 를 뽑아 Client Action 으로
 * lazy fetch 한다. 쉘 layout 은 URL 을 모르므로 서버에서 widgets 까지 미리 받긴 어렵다.
 *
 * ⚠️ 채팅 데이터 조회가 실패해도 쉘 본문은 영향 받지 않도록 기존 ChatSidebarFallback 로 떨어뜨림.
 */
export async function WorkspaceSidebarLoader() {
  try {
    const [channels, dms, profiles] = await Promise.all([
      listMyChannels(),
      listMyDmThreads(),
      listMyRoomProfiles().catch(() => []),
    ]);
    return <WorkspaceSidebar channels={channels} dms={dms} profiles={profiles} />;
  } catch (error) {
    console.error("WorkspaceSidebarLoader failed:", error);
    return <ChatSidebarFallback />;
  }
}
