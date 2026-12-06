import { unstable_rethrow } from "next/navigation";

import { getMyAccount } from "@/features/account/server";

import { listMyRooms } from "../server";
import {
  WorkspaceSwitcher,
  WorkspaceSwitcherErrorState,
} from "./WorkspaceSwitcher";

/**
 * 헤더 좌측 워크스페이스 드롭다운의 서버 측 로더.
 *
 * ⚠️ 실패 시 로딩 스켈레톤을 유지하지 않는다 — 요청이 끝났는데 스켈레톤을 그대로 두면
 *    사용자는 switcher 와 그 아래 내비게이션을 영영 쓸 수 없다. 재시도 버튼이 있는
 *    `WorkspaceSwitcherErrorState` 로 떨어뜨린다.
 */
export async function WorkspaceSwitcherLoader() {
  try {
    const [rooms, fallbackRoomId] = await Promise.all([
      listMyRooms(),
      getMyAccount().then((account) => account.lastRoomId).catch((error: unknown) => {
        unstable_rethrow(error);
        return null;
      }),
    ]);
    return <WorkspaceSwitcher rooms={rooms} fallbackRoomId={fallbackRoomId} />;
  } catch (error) {
    unstable_rethrow(error);
    console.error("WorkspaceSwitcherLoader failed:", error);
    return <WorkspaceSwitcherErrorState />;
  }
}
