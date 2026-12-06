import type { Notification } from "@/types/db";

/**
 * 알림의 이동 목적지 URL 조립 — 명세상 BE 는 `room + targetType + targetId` 만 내려 주고
 * FE 가 라우트 규칙에 맞춰 URL 을 만든다.
 *
 * ⚠️ **현재 FE 에 구현된 라우트만** 분기하고, 나머지는 **방 홈** (`/workspaces/{roomId}`) 으로
 *    떨어뜨린다. 존재하지 않는 경로로 가서 404 뜨는 것보다 방 홈에서 사용자가 직접 찾아가는
 *    쪽이 덜 당황스럽다. 각 상세 라우트 (업무·아이디어·중재 등) 가 생기면 그때 switch 를
 *    넓힌다. 방 홈 자체도 아직 placeholder 라 그 뒤에 들어와야 완전 복구됨 — 그래도
 *    임의 404 보다는 안전.
 *
 * ⚠️ 투표 상세는 `/workspaces/{roomId}/votes` 목록으로 보내고 Sheet 가 열리기만 하면 되도록
 *    목록 페이지의 쿼리 (`?open={id}`) 로 연다 (이번 PR 에서 추가).
 */
export function targetUrlOfNotification(n: Notification): string {
  // ⚠️ 방과 무관한 시스템 알림(NOTICE / 계정 정지 / 신고 처리) 은 `room: null`. 공지는
  //    상세 라우트가 아직 없어 홈(`/`) 으로 보내고, 그 외 시스템 알림도 같이 홈으로 수렴시킨다.
  // ⚠️ BE 는 targetType 을 **대문자 영문** 리터럴로 내려 준다 (`NOTICE`, `CARD`, `CHANNEL`,
  //    `ROOM`, `ACCOUNT`, `REPORT`, `VOTE`, `TASK`, `SESSION`, `MEMBER` 등). FE 는 아래 switch
  //    를 모두 소문자 case 로 쓰고 있으므로 비교 전에 `.toLowerCase()` 로 일단 정규화한다 —
  //    역사적으로 한때 소문자로 왔던 흔적이 있어 양방 호환이 안전.
  const normalizedType = n.targetType?.toLowerCase();
  if (!n.room) {
    if (normalizedType === "notice") {
      return `/?notice=${n.targetId ?? ""}`;
    }
    return "/";
  }
  const roomId = n.room.roomId;
  // 현재 FE 가 식별 가능한 전 종류를 분기하고, 미확인 타입은 방 홈으로 수렴.
  switch (normalizedType) {
    case "vote":
      return `/workspaces/${roomId}/votes?open=${n.targetId}`;
    case "task":
      return `/workspaces/${roomId}/boards/task?open=${n.targetId}`;
    case "idea":
    case "card":
      return `/workspaces/${roomId}/boards/idea${n.targetId != null ? `?open=${n.targetId}` : ""}`;
    case "briefing":
    case "session":
      return `/workspaces/${roomId}/briefing`;
    case "mediation":
    case "conflict":
      return `/workspaces/${roomId}/mediation${n.targetId != null ? `?open=${n.targetId}` : ""}`;
    case "channel":
    case "message":
    case "dm":
      return n.targetId != null
        ? `/workspaces/${roomId}/channels/${n.targetId}`
        : `/workspaces/${roomId}`;
    case "member":
    case "member_role":
      return `/workspaces/${roomId}/members`;
    case "room":
    default:
      return `/workspaces/${roomId}`;
  }
}
