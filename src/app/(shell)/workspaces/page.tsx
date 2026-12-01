import { redirect } from "next/navigation";

/**
 * `/workspaces` 는 **워크스페이스 관리** 페이지로 들어가는 진입점. 로그인 뒤 헤더의
 * "내 워크스페이스" 메뉴가 여기로 보낸다 — 가입된 방 목록·초대·생성 UI 는 `/workspaces/manage`
 * 에 모여 있으므로 그대로 넘긴다.
 */
export default function WorkspacesIndexPage() {
  redirect("/workspaces/manage");
}
