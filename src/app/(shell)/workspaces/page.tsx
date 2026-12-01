import { redirect } from "next/navigation";

/**
 * `/workspaces` 바로 아래 자체 랜딩이 아직 없으므로 **내 워크스페이스 관리** 페이지로 포워드.
 * 사용자는 "workspaces 로 이동하는 트리거" 를 기대하지만 실제 랜딩을 설계하기 전까지는 관리
 * 페이지가 그 역할을 겸한다.
 */
export default function WorkspacesIndexPage() {
  redirect("/workspaces/manage");
}
