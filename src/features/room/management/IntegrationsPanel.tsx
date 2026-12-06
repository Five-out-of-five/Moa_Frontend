import {
  getNotionIntegration,
  listClosedSessions,
  listNotionDatabases,
  listNotionExports,
} from "@/features/notion-integration/server";
import {
  getSlackIntegration,
  listSlackDeliveries,
} from "@/features/slack-integration/server";

import { IntegrationsForm } from "./IntegrationsForm";

/**
 * 연동 탭 Server Component — 방 설정 > 연동 쪽에서 Slack·Notion 현재 상태 + 이력 + 선택지를
 * 함께 선패치해 하단 `IntegrationsForm` 에 props 로 내려준다. 한 쪽 조회가 실패해도 다른
 * 섹션은 노출되도록 `Promise.allSettled` 로 격리하고, **실패 여부를 폼에 그대로 전달**해
 * "미연결" 과 구분해 섹션별 에러 안내 + 재시도 UX 를 켠다 (CodeRabbit).
 *
 * ⚠️ 이력(노션 exports·슬랙 deliveries) 과 세션 목록은 **방장일 때만** 의미가 있어 비방장일
 *    때는 호출을 건너뛴다 — BE 가 어차피 403 을 돌려주고, UI 는 비방장 안내 패널로 바로 간다.
 */
export async function IntegrationsPanel({
  roomId,
  isOwner,
}: {
  roomId: number;
  isOwner: boolean;
}) {
  const [
    slackResult,
    notionResult,
    databasesResult,
    exportsResult,
    deliveriesResult,
    sessionsResult,
  ] = await Promise.allSettled([
    getSlackIntegration(roomId),
    getNotionIntegration(roomId),
    listNotionDatabases(roomId),
    isOwner
      ? listNotionExports(roomId, { size: 20 })
      : Promise.resolve(null),
    isOwner
      ? listSlackDeliveries(roomId, { size: 20 })
      : Promise.resolve(null),
    isOwner ? listClosedSessions(roomId) : Promise.resolve(null),
  ]);

  const slack = slackResult.status === "fulfilled" ? slackResult.value : null;
  const notion = notionResult.status === "fulfilled" ? notionResult.value : null;
  const notionDatabases =
    databasesResult.status === "fulfilled" ? databasesResult.value : [];
  const notionExports =
    exportsResult.status === "fulfilled" && exportsResult.value
      ? exportsResult.value.content
      : [];
  const slackDeliveries =
    deliveriesResult.status === "fulfilled" && deliveriesResult.value
      ? deliveriesResult.value.content
      : [];
  const closedSessions =
    sessionsResult.status === "fulfilled" && sessionsResult.value
      ? sessionsResult.value
      : [];

  return (
    <IntegrationsForm
      roomId={roomId}
      isOwner={isOwner}
      initialSlack={slack}
      initialNotion={notion}
      notionDatabases={notionDatabases}
      initialNotionExports={notionExports}
      initialSlackDeliveries={slackDeliveries}
      closedSessions={closedSessions}
      slackLoadError={slackResult.status === "rejected"}
      notionLoadError={notionResult.status === "rejected"}
      databasesLoadError={databasesResult.status === "rejected"}
      exportsLoadError={isOwner && exportsResult.status === "rejected"}
      deliveriesLoadError={isOwner && deliveriesResult.status === "rejected"}
      closedSessionsLoadError={isOwner && sessionsResult.status === "rejected"}
    />
  );
}
