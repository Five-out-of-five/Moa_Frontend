import { notFound } from "next/navigation";

import { getMyAccount } from "@/features/account/server";
import { BriefingFocus } from "@/features/briefing/BriefingFocus";
import { readBriefingFocus } from "@/features/briefing/model";
import { listMyRooms, listRoomMembers } from "@/features/room/server";
import { TaskBoardPageClient } from "@/features/task/components/TaskBoardPageClient";
import { parseBoardView } from "@/features/task/lib/view";
import {
  getActiveSprint,
  getRoomProgress,
  getRoomWorkload,
  getTaskDetail,
  listClosedSprints,
  listTasksInRoom,
} from "@/features/task/server";
import type {
  MemberRef,
  RoomProgress,
  RoomWorkload,
  Sprint,
  TaskDetail,
} from "@/types/db";

interface Props {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<{
    open?: string | string[];
    briefingFocus?: string;
    view?: string | string[];
  }>;
}

/**
 * 방 업무 보드 전체 보기 — 명세 10/28 `Task` 도메인 조회 + 상태 변경.
 *
 * ⚠️ Summary + Detail 을 **page 에서 함께 선패치**해 client 로 넘긴다. 업무가 많아질 때
 *    비효율이 보이면 상세만 lazy fetch 로 분리.
 */
export default async function RoomTaskBoardPage({
  params,
  searchParams,
}: Props) {
  const { roomId: roomIdParam } = await params;
  const { open: openRaw, briefingFocus, view: viewRaw } = await searchParams;
  const roomId = Number(roomIdParam);
  if (!Number.isFinite(roomId)) notFound();

  // 알림 등에서 `?open={taskId}` 로 들어오면 그 업무의 Sheet 를 바로 연다.
  const openParam = Array.isArray(openRaw) ? openRaw[0] : openRaw;
  const openTaskId =
    openParam && Number.isFinite(Number(openParam))
      ? Number(openParam)
      : null;

  const view = parseBoardView(viewRaw);

  const rooms = await listMyRooms();
  const room = rooms.find((r) => r.id === roomId);
  if (!room) notFound();

  // 생성 다이얼로그가 쓰는 담당자 목록·내 계정은 Server Component 에서 선패치해
  // Client 에 prop 으로만 전달한다 (컴포넌트는 isMock 을 모름).
  //
  // ⚠️ 멤버/내 계정 조회가 실패해도 **보드 자체는 열려야** 한다 — 상세 fetch 를
  //    Promise.allSettled 로 돌리는 것과 같은 이유. 실패 시 빈 리스트 / null 로 fallback
  //    하고, 생성 다이얼로그는 "담당자 선택 불가" 상태로 자연스럽게 떨어진다.
  //
  // ⚠️ 뷰별 분기:
  //    - sprint  : 활성 스프린트의 업무만. 활성 자체는 `getActiveSprint` 로 가져와 selected
  //                sprintId 로 삼아 `?sprintId=` 쿼리를 날린다. 활성이 없으면 빈 보드.
  //    - backlog : `?backlog=true`. 진척도는 의미 없어 Client 가 바를 숨긴다.
  //    - closed  : `?sprintId=<closed-id>`. 활성이 아닌 과거 스냅샷.
  const activeSprint: Sprint | null = await (async () => {
    try {
      return await getActiveSprint(roomId);
    } catch (e) {
      console.error(`RoomTaskBoardPage getActiveSprint failed (roomId=${roomId}):`, e);
      return null;
    }
  })();

  const [
    summaries,
    membersResult,
    meResult,
    closedSprintsResult,
    progressResult,
    workloadResult,
  ] = await Promise.all([
    (async (): Promise<Awaited<ReturnType<typeof listTasksInRoom>>> => {
      if (view.kind === "backlog") return listTasksInRoom(roomId, { backlog: true });
      if (view.kind === "closed")
        return listTasksInRoom(roomId, { sprintId: view.sprintId });
      if (view.kind === "sprint" && activeSprint !== null)
        return listTasksInRoom(roomId, { sprintId: activeSprint.id });
      // 활성 스프린트가 없는 "sprint" 뷰 — 보드는 비워 둔다 (백로그 CTA 가 노출).
      return [];
    })(),
    (async (): Promise<MemberRef[]> => {
      try {
        return await listRoomMembers(roomId);
      } catch (e) {
        console.error(`RoomTaskBoardPage listRoomMembers failed (roomId=${roomId}):`, e);
        return [];
      }
    })(),
    (async (): Promise<number | null> => {
      try {
        const me = await getMyAccount();
        return me.id;
      } catch (e) {
        console.error("RoomTaskBoardPage getMyAccount failed:", e);
        return null;
      }
    })(),
    (async (): Promise<Sprint[]> => {
      try {
        return await listClosedSprints(roomId, { page: 0, size: 10 });
      } catch (e) {
        console.error(`RoomTaskBoardPage listClosedSprints failed (roomId=${roomId}):`, e);
        return [];
      }
    })(),
    // ⚠️ 진척도·밸런서 조회가 실패해도 보드 자체는 열려야 한다. null 로 떨어뜨리고
    //    해당 섹션은 Client 쪽에서 "불러오지 못했어요" 로 자연스럽게 축소한다.
    //    백로그·closed 뷰에선 진척도 바를 Client 가 숨기지만, props 호환성을 위해 현재
    //    활성 스프린트 기준 값은 그대로 받아 둔다.
    (async (): Promise<RoomProgress | null> => {
      try {
        return await getRoomProgress(roomId);
      } catch (e) {
        console.error(`RoomTaskBoardPage getRoomProgress failed (roomId=${roomId}):`, e);
        return null;
      }
    })(),
    (async (): Promise<RoomWorkload | null> => {
      try {
        return await getRoomWorkload(roomId);
      } catch (e) {
        console.error(`RoomTaskBoardPage getRoomWorkload failed (roomId=${roomId}):`, e);
        return null;
      }
    })(),
  ]);

  // ⚠️ 상세 1건이 실패해도(예: 그 사이 삭제된 업무) **나머지 업무는 그대로 노출** 되어야
  //    한다. Promise.all 로 묶으면 1건 실패에 전체 보드가 500 으로 떨어진다 (CodeRabbit).
  const detailResults = await Promise.allSettled(
    summaries.map((s) => getTaskDetail(roomId, s.taskId)),
  );
  const details: Record<number, TaskDetail> = {};
  const unavailableTaskIds: number[] = [];
  detailResults.forEach((res, i) => {
    const summary = summaries[i];
    if (!summary) return;
    if (res.status === "fulfilled" && res.value) {
      details[summary.taskId] = res.value;
    } else {
      // reject 든 null(그 사이 삭제) 이든 **상세 미확보** 상태 — 카드에 "불러오기 실패" 로 표시.
      if (res.status === "rejected") {
        console.error(
          `RoomTaskBoardPage detail fetch failed for taskId=${summary.taskId}:`,
          res.reason,
        );
      }
      unavailableTaskIds.push(summary.taskId);
    }
  });

  // 뷰가 closed:<id> 이지만 그 스프린트를 최근 목록에서 못 찾은 경우를 위해 selected 상세는
  // closedSprintsResult 안에서 찾아 넘긴다 (없으면 Client 가 안내 문구로 대응).
  const selectedClosedSprint: Sprint | null =
    view.kind === "closed"
      ? (closedSprintsResult.find((s) => s.id === view.sprintId) ?? null)
      : null;

  return (
    <>
    <BriefingFocus ids={readBriefingFocus(briefingFocus)} />
    <TaskBoardPageClient
      roomId={roomId}
      roomName={room.name}
      summaries={summaries}
      details={details}
      members={membersResult}
      meAccountId={meResult}
      /* 명세 — 업무 삭제는 "등록자·방장", 수정은 "등록자·담당자·방장". 방장 체크를 Sheet 로 내려보낸다. */
      isRoomOwner={room.myRole === "OWNER"}
      activeSprint={activeSprint}
      closedSprints={closedSprintsResult}
      view={view}
      selectedClosedSprint={selectedClosedSprint}
      progress={progressResult}
      workload={workloadResult}
      initialOpenTaskId={openTaskId}
      unavailableTaskIds={unavailableTaskIds}
    />
    </>
  );
}
