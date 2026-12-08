import { listMyRooms } from "@/features/room/server";

import { getMyAccount } from "../server";
import { ProfileMenu, ProfileMenuErrorState } from "./ProfileMenu";

/**
 * 헤더 프로필 메뉴의 서버 측 로더.
 *
 * ⚠️ 실패 시 `ProfileMenuFallback` (대기 스켈레톤) 으로 떨어뜨리지 않는다 — 요청이
 *    끝났는데 스켈레톤을 유지하면 사용자는 영원히 로딩으로 오해하고 **로그아웃도 못한다**.
 *    대신 `ProfileMenuErrorState` 로 보내 "다시 시도 / 로그아웃" 을 제공한다.
 * ⚠️ 방별 역할(OWNER/MEMBER) 은 서비스 역할(account.role: USER/ADMIN) 과 독립이라
 *    함께 조회해 ProfileMenu 에 전달한다. ProfileMenu 는 현재 pathname 의 방을
 *    매칭해 방장/팀원 라벨로 분기한다 — 방 바깥에선 서비스 역할이 유지됨.
 *    rooms 조회가 실패하면 label 분기만 포기하고 전체 메뉴는 그대로 그린다.
 */
export async function ProfileMenuLoader() {
  try {
    const account = await getMyAccount();
    let roomRoles: { id: number; myRole?: "OWNER" | "MEMBER" }[] = [];
    try {
      const rooms = await listMyRooms();
      roomRoles = rooms.map((r) => ({ id: r.id, myRole: r.myRole }));
    } catch (error) {
      console.error("ProfileMenuLoader: listMyRooms failed, falling back to account role only:", error);
    }
    return <ProfileMenu account={account} roomRoles={roomRoles} />;
  } catch (error) {
    console.error("ProfileMenuLoader failed:", error);
    return <ProfileMenuErrorState />;
  }
}
