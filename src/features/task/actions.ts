"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { api, ApiError } from "@/lib/api";
import { isNextControlFlowError } from "@/lib/next-redirect";
import { isMock } from "@/mocks/config";
import { accounts, ideaCards, roomMembers, sprints, tasks } from "@/mocks/db";
import type { MemberRef, Sprint, TaskDetail, TaskStatus, TaskSummary } from "@/types/db";

import { computeDDay, computeOverdue } from "./lib/d-day";

/**
 * TaskDetail → TaskSummary. `server.ts` 의 동일 매퍼와 shape 일치. 액션 내부에서 mock
 * 분기 응답을 조립할 때 쓴다.
 */
function toSummary(t: TaskDetail): TaskSummary {
  return {
    taskId: t.taskId,
    title: t.title,
    status: t.status,
    priority: t.priority,
    dueDate: t.dueDate,
    dDay: t.dDay,
    overdue: t.overdue,
    sortOrder: t.sortOrder,
    version: t.version,
    registrant: t.registrant,
    assignee: t.assignee,
    source: t.source,
    sprintId: t.sprintId,
    fileCount: t.fileCount,
  };
}

/**
 * BE PATCH `/tasks/{taskId}/status` 응답 (`ApiResponseListTaskSummaryResponse.data`) → FE `TaskSummary[]`.
 * FE `TaskSummary` 와 shape 자체는 동일하지만 선택 필드 (`dDay`, `dueDate`, `assignee` 등) 를
 * 리더에서 한번 더 정규화하고 `dDay`·`overdue` 를 로컬 시간대 기준으로 재계산한다 (`server.ts`
 * `withFreshDDay` 와 같은 이유).
 */
function freshenSummary(t: TaskSummary): TaskSummary {
  return {
    ...t,
    dDay: computeDDay(t.dueDate),
    overdue: computeOverdue(t.dueDate, t.status),
  };
}

/**
 * 목 저장 shape → 외부 Detail. `roomId` 는 경로 변수라서 응답에 안 들어가고,
 * `fileCount` 는 `files.length` 로 derived (실 BE 도 서버가 계산한 값을 내려줌).
 * server.ts `stripRoom` 과 동일 규칙.
 */
function toDetail(
  t: Omit<TaskDetail, "fileCount"> & { roomId: number },
): TaskDetail {
  const { roomId: _r, ...rest } = t;
  void _r;
  return { ...rest, fileCount: rest.files.length };
}

const changeStatusSchema = z.object({
  roomId: z.number().int().positive(),
  taskId: z.number().int().positive(),
  status: z.enum(["TODO", "IN_PROGRESS", "REVIEW", "DONE"]),
  /** 칸 안 위치. 기본 0 (맨 위) */
  toIndex: z.number().int().nonnegative().optional(),
  version: z.number().int().nonnegative(),
});

/**
 * 새 업무 생성 입력 — Figma Make "새 업무 추가" 다이얼로그가 보내는 shape.
 *
 * ⚠️ `description` 은 빈 문자열 허용 (설명 없이 제목만 등록 가능).
 * ⚠️ `assigneeAccountId` 는 **필수**. BE 는 null 을 거부한다 (BE-3 가이드, 명세 `TaskCreateRequest.assigneeAccountId*`).
 *    "미담당" 옵션은 UI 에서 제거하고, 기본값은 호출자(=로그인 사용자) 로 고정한다.
 * ⚠️ `dueDate` 는 BE 명세 "yyyy-MM-dd" (KST 달력 기준). 빈 값이면 null.
 * ⚠️ 스프린트 ID 는 **현재 활성 스프린트 1개로 서버가 자동** 소속시킨다 — 명세 확정 전까지
 *    FE 는 스프린트 선택 UI 를 노출하지 않는다 (이슈 #40 범위 외).
 * ⚠️ `status` 는 받지 않는다. BE 는 생성 시 항상 `TODO` 로 고정 (PR #190, BE-3 가이드).
 * ⚠️ `title`·`description` 길이는 **BE 명세와 맞춤**: title 100 / description 1000 (BE-3 가이드).
 */
const createTaskSchema = z
  .object({
    roomId: z.number().int().positive(),
    sourceCardId: z.number().int().positive().optional(),
    title: z
      .string()
      .trim()
      .min(1, "업무 제목을 입력해 주세요.")
      .max(100, "업무 제목은 100자 이하로 입력해 주세요."),
    description: z.string().max(1000, "설명은 1000자 이하로 입력해 주세요."),
    priority: z.enum(["LOW", "NORMAL", "HIGH"]),
    assigneeAccountId: z.number().int().positive(),
    // ⚠️ regex 통과만 보면 "2026-02-31" 같은 **달력상 존재하지 않는 날짜** 가 통과돼
    //    저장된다 (CodeRabbit). regex + round-trip 으로 실제 Date 생성 후 입력한 년/월/일과
    //    일치하는지 검증한다 (Date 는 잘못된 날짜를 다음 달로 롤오버함).
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "마감일 형식이 올바르지 않습니다.")
      .refine(isValidCalendarDate, {
        message: "달력에 존재하지 않는 날짜예요.",
      })
      .nullable(),
  });

/**
 * "yyyy-MM-dd" 가 **달력상 실제로 존재하는 날짜** 인지 검사. 자바스크립트 `Date` 는
 * 잘못된 날짜 (예: 2026-02-31) 를 다음 달로 롤오버해서 생성하므로, 생성된 Date 의
 * 년/월/일을 원문자열과 다시 비교한다.
 */
function isValidCalendarDate(ymd: string): boolean {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return false;
  const utc = new Date(Date.UTC(y, m - 1, d));
  return (
    utc.getUTCFullYear() === y &&
    utc.getUTCMonth() === m - 1 &&
    utc.getUTCDate() === d
  );
}

/**
 * 업무 생성 결과 — 참여/투표 액션과 같이 **throw 하지 않고 kind 로 구분해서 리턴**.
 * - `ok` : 생성 성공, `task` 신규 상세 (상세 Sheet 자동 오픈용)
 * - `error` : 검증 실패 or 서버 거절 — `fieldErrors` 는 zod 가 잡은 필드 단위 메시지
 */
export type CreateTaskResult =
  | { kind: "ok"; task: TaskDetail }
  | { kind: "error"; message: string; fieldErrors?: Record<string, string> };

/**
 * 상태 변경 Server Action 응답 — **에러를 throw 하지 않고 kind 로 구분해서 리턴**한다.
 *
 * ⚠️ production React 는 Server Action 이 throw 한 메시지를 generic error text 로
 *    덮는다. "다른 사용자가 먼저 바꿨어요" 같은 안내가 그대로 UI 에 도달하려면 **데이터로**
 *    돌려주고 호출부가 kind 로 분기하는 형태가 안전 (CodeRabbit).
 *
 * - `ok` : 정상 적용, `task` 로 최신 상세
 * - `conflict` : version 불일치 (409). UI 는 "새로고침 후 다시 시도" 안내로 떨어뜨림
 * - `ok_detail_stale` : PATCH 는 성공했지만 직후 상세 refetch 가 실패. 변경은 서버에
 *   들어갔으므로 UI 는 재조회로 복구해야 하며 **재시도 하면 안 됨**
 * - `error` : 그 외 실패
 */
export type ChangeTaskStatusResult =
  | { kind: "ok"; task: TaskDetail; summaries: TaskSummary[] }
  | { kind: "conflict"; message: string }
  | { kind: "ok_detail_stale"; message: string; summaries: TaskSummary[] }
  | { kind: "error"; message: string };

const CONFLICT_MSG =
  "다른 사용자가 먼저 업데이트했어요. 새로고침 후 다시 시도해 주세요.";
const DETAIL_STALE_MSG =
  "상태는 바뀌었지만 최신 정보를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.";

export async function changeTaskStatusAction(
  input: unknown,
): Promise<ChangeTaskStatusResult> {
  let parsed: z.infer<typeof changeStatusSchema>;
  try {
    parsed = changeStatusSchema.parse(input);
  } catch {
    return { kind: "error", message: "요청 형식이 올바르지 않습니다." };
  }
  const { roomId, taskId, status, toIndex, version } = parsed;
  const insertAt = toIndex ?? 0;

  if (isMock) {
    const t = tasks.find((x) => x.roomId === roomId && x.taskId === taskId);
    if (!t) {
      return { kind: "error", message: "업무를 찾을 수 없습니다." };
    }
    if (t.version !== version) {
      return { kind: "conflict", message: CONFLICT_MSG };
    }

    // ⚠️ 대상 컬럼을 **sortOrder 오름차순으로 정렬한 뒤 array 위치 기준으로 reindex** 한다.
    //    기존 sortOrder 가 0, 4, 8 처럼 sparse 하면 단순히 ">= insertAt" 으로 +1 하는 로직은
    //    요청 "toIndex=2" 를 올바른 위치에 꽂지 못한다 (CodeRabbit). 순서를 정하고 0..N 로
    //    재번호하면 array index 와 sortOrder 가 일치해 정렬이 안정됨.
    const previousStatus: TaskStatus = t.status;
    const siblings = tasks
      .filter(
        (x) =>
          x.roomId === roomId && x.status === status && x.taskId !== taskId,
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const clampedIndex = Math.min(insertAt, siblings.length);
    const reordered = [
      ...siblings.slice(0, clampedIndex),
      t,
      ...siblings.slice(clampedIndex),
    ];
    reordered.forEach((task, i) => {
      task.sortOrder = i;
    });

    const wasDone = previousStatus === "DONE";
    const isDone = status === "DONE";

    t.status = status;
    t.completedAt = isDone ? new Date().toISOString() : null;
    t.dDay = computeDDay(t.dueDate);
    t.overdue = computeOverdue(t.dueDate, status);
    t.version += 1;
    t.history = [
      ...t.history,
      {
        historyType: "STATUS_CHANGED",
        fromStatus: previousStatus,
        toStatus: status,
        fromAssignee: null,
        toAssignee: null,
        actor: t.registrant,
        createdAt: new Date().toISOString(),
      },
    ];

    // ⚠️ DONE 진입/이탈 시 스프린트 집계 보정 — `updateTaskAction` 과 같은 규칙.
    //    이걸 빼면 상태 버튼으로 TODO↔DONE 왕복한 뒤 수정 Dialog 로 되돌릴 때 `doneTasks`
    //    가 실제 완료 수와 어긋난다 (CodeRabbit).
    if (t.sprintId !== null && wasDone !== isDone) {
      const sprint = sprints.find((s) => s.id === t.sprintId);
      if (sprint) {
        sprint.doneTasks = Math.max(0, sprint.doneTasks + (isDone ? 1 : -1));
      }
    }

    // mock 도 BE 처럼 재정렬 완료된 room 전체 summaries 를 함께 돌려 준다 — 보드가 sortOrder
    // 플리커 없이 바로 반영하도록 (액션 결과만으로 다른 카드까지 최신 순서로 표시).
    const summaries = tasks
      .filter((x) => x.roomId === roomId)
      .map((x) => toSummary(toDetail(x)));
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    return { kind: "ok", task: toDetail(t), summaries };
  }

  // ⚠️ BE 는 재정렬된 칸반 전체 Summary 리스트를 돌려준다. 보드가 PATCH 이후 다른 카드의
  //    sortOrder 가 stale 하게 보이지 않도록 **그 리스트를 그대로 결과에 실어** 보낸다.
  //    Detail GET 과 revalidatePath 는 유지 — Sheet 최신화 + progress·workload 리프레시용.
  let summaries: TaskSummary[];
  try {
    const list = await api<TaskSummary[]>(
      `/api/v1/rooms/${roomId}/tasks/${taskId}/status`,
      {
        method: "PATCH",
        json: { status, toIndex: insertAt, version },
      },
    );
    summaries = list.map(freshenSummary);
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      return { kind: "conflict", message: CONFLICT_MSG };
    }
    return {
      kind: "error",
      message: e instanceof Error ? e.message : "상태 변경에 실패했습니다.",
    };
  }

  // ⚠️ PATCH 는 성공한 상태. 이 다음 GET 실패까지 error 로 묶으면 UI 가 재시도를
  //    권유해 409 로 이어진다. 분리된 kind 로 알린다 (CodeRabbit).
  revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
  try {
    const detail = await api<TaskDetail>(
      `/api/v1/rooms/${roomId}/tasks/${taskId}`,
    );
    // API 응답의 dDay·overdue 는 서버 타임존 영향을 받을 수 있어 server.ts 와 같은 규칙으로
    // 재계산해 UI 전역의 D-day 와 일관성을 맞춘다 (CodeRabbit).
    return {
      kind: "ok",
      task: {
        ...detail,
        dDay: computeDDay(detail.dueDate),
        overdue: computeOverdue(detail.dueDate, detail.status),
      },
      summaries,
    };
  } catch {
    // Detail GET 이 실패해도 Summary 리스트는 이미 들어왔으므로 보드는 최신 순서로 반영
    // 가능하다. Sheet 만 재조회가 필요하다는 안내로 분리.
    return { kind: "ok_detail_stale", message: DETAIL_STALE_MSG, summaries };
  }
}

/**
 * 새 업무 생성 — 명세 `POST /api/v1/rooms/{roomId}/tasks` → `TaskDetailResponse`.
 *
 * 목 모드:
 * - 생성자는 홍근 (accounts[0]) 로 가정 (BE 가 붙으면 세션으로 교체)
 * - 담당자는 유효한 활성 방 멤버인지 검증, null 이면 미담당으로 등록
 * - 현재 방의 활성 스프린트 1개에 자동 소속 + 스프린트 `totalTasks` +1
 * - `sortOrder` 는 해당 status 의 최대값 +1 (기존 순서 보존, 맨 아래 추가)
 * - `history` 에 CREATED 이벤트 기록
 * - `revalidatePath('/workspaces/{roomId}/boards/task')` 로 목록 즉시 재조회
 */
export async function createTaskAction(
  input: unknown,
): Promise<CreateTaskResult> {
  const parsed = createTaskSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (path && !fieldErrors[path]) fieldErrors[path] = issue.message;
    }
    return {
      kind: "error",
      message: parsed.error.issues[0]?.message ?? "요청 형식이 올바르지 않습니다.",
      fieldErrors,
    };
  }
  const {
    roomId,
    sourceCardId,
    title,
    description,
    priority,
    assigneeAccountId,
    dueDate,
  } = parsed.data;
  // ⚠️ BE 는 생성 시 상태를 항상 TODO 로 고정한다 (PR #190, BE-3 가이드). FE 는 요청 payload
  //    에서 status 를 뺐지만 mock 구현은 여전히 status 로 분기·sortOrder 를 계산하므로
  //    여기서 "TODO" 로 못 박아 둔다.
  const status: TaskStatus = "TODO";

  if (isMock) {
    const source = sourceCardId === undefined ? undefined : ideaCards.find(({ id, roomId: room }) => id === sourceCardId && room === roomId);
    if (sourceCardId !== undefined && (!source || source.convertedTaskId !== null)) {
      return { kind: "error", message: "업무로 전환할 카드를 확인해 주세요." };
    }
    const me = accounts[0];
    if (!me) {
      return { kind: "error", message: "현재 계정을 확인하지 못했습니다." };
    }
    const meBelongs = roomMembers.some(
      (m) => m.roomId === roomId && m.accountId === me.id && m.state === "ACTIVE",
    );
    if (!meBelongs) {
      return { kind: "error", message: "이 방의 멤버만 업무를 만들 수 있어요." };
    }
    // ⚠️ BE 는 assigneeAccountId 를 필수로 받는다 (null 불가). schema 에서 .positive() 로
    //    이미 걸러져 여기서는 항상 양수.
    const assigneeMember = roomMembers.find(
      (m) =>
        m.roomId === roomId &&
        m.accountId === assigneeAccountId &&
        m.state === "ACTIVE",
    );
    if (!assigneeMember) {
      return {
        kind: "error",
        message: "선택한 담당자가 이 방의 활성 멤버가 아닙니다.",
        fieldErrors: { assigneeAccountId: "담당자를 다시 선택해 주세요." },
      };
    }
    const assigneeAcc = accounts.find((a) => a.id === assigneeAccountId);
    const assignee: MemberRef = {
      accountId: assigneeAccountId,
      displayName:
        assigneeMember.nickname ?? assigneeAcc?.name ?? `사용자 ${assigneeAccountId}`,
      profileImageUrl: null,
      memberStatus: "ACTIVE",
    };
    const registrant: MemberRef = {
      accountId: me.id,
      displayName: me.name,
      profileImageUrl: null,
      memberStatus: "ACTIVE",
    };
    const sprint = sprints.find(
      (s) => s.roomId === roomId && s.state === "IN_PROGRESS",
    );
    const newTaskId = nextMockId(tasks.map((t) => t.taskId));
    const now = new Date().toISOString();
    // 같은 status 열의 맨 아래로 — 기존 sortOrder 최대값 +1.
    const sortOrder =
      tasks
        .filter((t) => t.roomId === roomId && t.status === status)
        .reduce((max, t) => Math.max(max, t.sortOrder), -1) + 1;
    const newTask: Omit<TaskDetail, "fileCount"> & { roomId: number } = {
      taskId: newTaskId,
      roomId,
      sprintId: sprint?.id ?? null,
      title,
      description,
      status,
      priority,
      dueDate,
      dDay: computeDDay(dueDate),
      overdue: computeOverdue(dueDate, status),
      sortOrder,
      version: 1,
      registrant,
      assignee,
      source: source ? { type: "CARD", id: source.id, title: source.title } : { type: "NONE", id: null, title: null },
      // 신규 업무는 BE 가 항상 TODO 로 생성하므로 completedAt 은 null 로 고정.
      completedAt: null,
      files: [],
      history: [
        {
          historyType: "CREATED",
          fromStatus: null,
          toStatus: status,
          fromAssignee: null,
          toAssignee: assignee,
          actor: registrant,
          createdAt: now,
        },
      ],
      createdAt: now,
    };
    tasks.push(newTask);
    if (source) {
      source.convertedTaskId = newTaskId;
      revalidatePath(`/workspaces/${roomId}/boards/idea`);
    }
    if (sprint) {
      // BE 가 신규 업무를 항상 TODO 로 만들어 doneTasks 증가는 발생하지 않는다.
      sprint.totalTasks += 1;
    }
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    return { kind: "ok", task: toDetail(newTask) };
  }

  try {
    // ⚠️ BE `TaskCreateRequest` 는 `status` 를 받지 않는다 (서버가 TODO 로 고정 생성한 뒤
    //    활성 스프린트에 자동 배치). 다른 칸으로 바로 올리고 싶으면 생성 후 move 호출이 필요
    //    하지만, 이번 범위에서는 UI 가 TODO 가 아닌 상태를 고를 때의 흐름을 Phase 2 로 미룬다.
    const res = await api<TaskDetail>(`/api/v1/rooms/${roomId}/tasks`, {
      method: "POST",
      json: {
        title,
        description,
        priority,
        assigneeAccountId,
        dueDate,
        sourceCardId,
      },
    });
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    if (sourceCardId !== undefined) revalidatePath(`/workspaces/${roomId}/boards/idea`);
    return {
      kind: "ok",
      task: {
        ...res,
        dDay: computeDDay(res.dueDate),
        overdue: computeOverdue(res.dueDate, res.status),
      },
    };
  } catch (e) {
    if (e instanceof ApiError) {
      return { kind: "error", message: e.message };
    }
    return {
      kind: "error",
      message: "업무 생성에 실패했습니다. 잠시 뒤 다시 시도해 주세요.",
    };
  }
}

/**
 * 목 저장소의 다음 사용 가능한 id. 투표 액션(`features/vote/actions.ts`) 과 같은 이유로
 * `seq` 발급기를 import 하지 않고 기존 최대값 +1 을 쓴다.
 */
function nextMockId(existing: readonly number[]): number {
  return existing.length === 0 ? 1 : Math.max(...existing) + 1;
}

/**
 * 업무 수정 입력 — 상세 Sheet 의 수정 Dialog 가 보내는 shape.
 *
 * ⚠️ 명세의 `PATCH /api/v1/rooms/{roomId}/tasks/{taskId}` 는 **수정 가능한 필드 전부를
 *    한 번에** 교체한다 (제목 · 설명 · 상태 · 우선순위 · 담당자 · 마감일). 담당자 변경
 *    전용 엔드포인트가 없어 담당자도 이 Dialog 로 바꾼다.
 * ⚠️ 스프린트는 명세 확정 전이라 수정 범위 외 — 생성 Dialog 와 동일.
 * ⚠️ `version` 으로 낙관적 잠금. 서버가 409 면 UI 는 재조회 안내로 떨어뜨림.
 */
const updateTaskSchema = z.object({
  roomId: z.number().int().positive(),
  taskId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  title: z
    .string()
    .trim()
    .min(1, "업무 제목을 입력해 주세요.")
    .max(200, "업무 제목은 200자 이하로 입력해 주세요."),
  description: z.string().max(2000, "설명은 2000자 이하로 입력해 주세요."),
  status: z.enum(["TODO", "IN_PROGRESS", "REVIEW", "DONE"]),
  priority: z.enum(["LOW", "NORMAL", "HIGH"]),
  assigneeAccountId: z.number().int().positive().nullable(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "마감일 형식이 올바르지 않습니다.")
    .refine(isValidCalendarDate, {
      message: "달력에 존재하지 않는 날짜예요.",
    })
    .nullable(),
});

const idAndVersionSchema = z.object({
  roomId: z.number().int().positive(),
  taskId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
});

const idOnlyTaskSchema = z.object({
  roomId: z.number().int().positive(),
  taskId: z.number().int().positive(),
});

/**
 * 스프린트 이동 입력 — BE `PATCH /tasks/{taskId}/sprint` (`TaskSprintChangeRequest`).
 *
 * ⚠️ `sprintId: null` 은 **백로그로 보내기**. 양수면 그 스프린트로 묶기. BE `TaskSprintChangeRequest`
 *    는 validation 없이 Long 을 받으므로 FE 가 양수 경계만 강제한다.
 */
const changeSprintSchema = z.object({
  roomId: z.number().int().positive(),
  taskId: z.number().int().positive(),
  sprintId: z.number().int().positive().nullable(),
});

/**
 * 업무 수정 결과 — 생성/상태변경 액션과 같이 kind 리턴.
 * - `ok` : 수정 성공, `task` 최신 상세
 * - `conflict` : version 불일치 — 다른 사용자가 먼저 수정
 * - `error` : 그 외 실패 (검증, 권한 등)
 */
export type UpdateTaskResult =
  | { kind: "ok"; task: TaskDetail }
  | { kind: "conflict"; message: string }
  | { kind: "error"; message: string; fieldErrors?: Record<string, string> };

/**
 * 업무 수정 — 명세 `PATCH /api/v1/rooms/{roomId}/tasks/{taskId}`.
 *
 * 목 모드 구현:
 * - 작성자(registrant) 또는 담당자(assignee) 만 수정 가능 (방 멤버 체크 포함)
 * - 담당자가 바뀌면 `ASSIGNEE_CHANGED` 이력, 상태가 바뀌면 `STATUS_CHANGED` 이력을 각각 기록
 * - 상태가 바뀌면 새 컬럼의 **맨 아래** 로 sortOrder 밀어 넣는다 (changeTaskStatusAction 과 달리
 *   toIndex 없음 — 수정 흐름은 위치가 아니라 내용 교체가 주제)
 * - 스프린트 `doneTasks` 는 DONE 진입/이탈 시 보정
 */
export async function updateTaskAction(
  input: unknown,
): Promise<UpdateTaskResult> {
  const parsed = updateTaskSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (path && !fieldErrors[path]) fieldErrors[path] = issue.message;
    }
    return {
      kind: "error",
      message:
        parsed.error.issues[0]?.message ?? "요청 형식이 올바르지 않습니다.",
      fieldErrors,
    };
  }
  const {
    roomId,
    taskId,
    version,
    title,
    description,
    status,
    priority,
    assigneeAccountId,
    dueDate,
  } = parsed.data;

  if (isMock) {
    const t = tasks.find((x) => x.roomId === roomId && x.taskId === taskId);
    if (!t) return { kind: "error", message: "업무를 찾을 수 없습니다." };
    if (t.version !== version) {
      return {
        kind: "conflict",
        message:
          "다른 사용자가 먼저 업데이트했어요. 새로고침 후 다시 시도해 주세요.",
      };
    }
    const me = accounts[0];
    if (!me) return { kind: "error", message: "현재 계정을 확인하지 못했습니다." };
    const canEdit =
      t.registrant.accountId === me.id ||
      (t.assignee !== null && t.assignee.accountId === me.id);
    if (!canEdit) {
      return {
        kind: "error",
        message: "업무 작성자 또는 담당자만 수정할 수 있어요.",
      };
    }

    let newAssignee: MemberRef | null = null;
    if (assigneeAccountId !== null) {
      const assigneeMember = roomMembers.find(
        (m) =>
          m.roomId === roomId &&
          m.accountId === assigneeAccountId &&
          m.state === "ACTIVE",
      );
      if (!assigneeMember) {
        return {
          kind: "error",
          message: "선택한 담당자가 이 방의 활성 멤버가 아닙니다.",
          fieldErrors: { assigneeAccountId: "담당자를 다시 선택해 주세요." },
        };
      }
      const acc = accounts.find((a) => a.id === assigneeAccountId);
      newAssignee = {
        accountId: assigneeAccountId,
        displayName:
          assigneeMember.nickname ?? acc?.name ?? `사용자 ${assigneeAccountId}`,
        profileImageUrl: null,
        memberStatus: "ACTIVE",
      };
    }

    const now = new Date().toISOString();
    const previousStatus: TaskStatus = t.status;
    const previousAssignee = t.assignee;
    const statusChanged = previousStatus !== status;
    const assigneeChanged =
      (previousAssignee?.accountId ?? null) !== (newAssignee?.accountId ?? null);
    const wasDone = previousStatus === "DONE";
    const isDone = status === "DONE";

    const actor: MemberRef = {
      accountId: me.id,
      displayName: me.name,
      profileImageUrl: null,
      memberStatus: "ACTIVE",
    };

    t.title = title;
    t.description = description;
    t.priority = priority;
    t.dueDate = dueDate;
    t.dDay = computeDDay(dueDate);
    t.overdue = computeOverdue(dueDate, status);
    t.assignee = newAssignee;
    if (statusChanged) {
      t.status = status;
      t.completedAt = isDone ? now : null;
      // 새 컬럼의 맨 끝으로 밀어 넣는다 — 위치는 상태 변경 액션(toIndex)이 맡는 흐름이고,
      // 여기선 내용 교체가 주제라 자리 이동을 최소 침습으로 처리한다.
      const siblings = tasks
        .filter(
          (x) =>
            x.roomId === roomId &&
            x.status === status &&
            x.taskId !== taskId,
        )
        .sort((a, b) => a.sortOrder - b.sortOrder);
      siblings.push(t);
      siblings.forEach((task, i) => {
        task.sortOrder = i;
      });
    }
    if (statusChanged) {
      t.history = [
        ...t.history,
        {
          historyType: "STATUS_CHANGED",
          fromStatus: previousStatus,
          toStatus: status,
          fromAssignee: null,
          toAssignee: null,
          actor,
          createdAt: now,
        },
      ];
    }
    if (assigneeChanged) {
      t.history = [
        ...t.history,
        {
          historyType: "ASSIGNEE_CHANGED",
          fromStatus: null,
          toStatus: null,
          fromAssignee: previousAssignee,
          toAssignee: newAssignee,
          actor,
          createdAt: now,
        },
      ];
    }
    t.version += 1;

    // 스프린트 doneTasks 는 DONE 진입/이탈 시 보정
    if (t.sprintId !== null && wasDone !== isDone) {
      const sprint = sprints.find((s) => s.id === t.sprintId);
      if (sprint) {
        sprint.doneTasks = Math.max(
          0,
          sprint.doneTasks + (isDone ? 1 : -1),
        );
      }
    }

    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    return { kind: "ok", task: toDetail(t) };
  }

  // ⚠️ BE 는 수정을 **세 엔드포인트로 쪼개** 둔다. 하나로 묶인 UI Dialog 를 그대로 유지하려면
  //    액션이 현재 상태와 비교해 바뀐 축만 순차 호출한다. 호출 순서는 내용 → 담당자 → 상태:
  //    상태 변경이 마지막인 이유는 version 낙관적 잠금이 상태 PATCH 에만 적용되고, 내용·담당자
  //    변경이 서버의 version 을 올리기 전 시점에 최신 version 을 재바인딩하기 위함이다.
  //    한 PATCH 는 성공했는데 다음이 실패하면 "부분 반영" 상태가 남는데, revalidate 로 보드가
  //    재조회되므로 UI 는 최신 서버 상태에 재동기화된다.
  try {
    const previous = await api<TaskDetail>(
      `/api/v1/rooms/${roomId}/tasks/${taskId}`,
      { cache: "no-store" },
    );
    if (previous.version !== version) {
      return {
        kind: "conflict",
        message:
          "다른 사용자가 먼저 업데이트했어요. 새로고침 후 다시 시도해 주세요.",
      };
    }

    const contentChanged =
      previous.title !== title ||
      (previous.description ?? "") !== description ||
      previous.priority !== priority ||
      (previous.dueDate ?? null) !== dueDate;
    const assigneeChanged =
      (previous.assignee?.accountId ?? null) !== assigneeAccountId;
    const statusChanged = previous.status !== status;

    let current = previous;

    if (contentChanged) {
      current = await api<TaskDetail>(
        `/api/v1/rooms/${roomId}/tasks/${taskId}`,
        {
          method: "PATCH",
          json: { title, description, dueDate, priority },
        },
      );
    }
    if (assigneeChanged) {
      current = await api<TaskDetail>(
        `/api/v1/rooms/${roomId}/tasks/${taskId}/assignee`,
        {
          method: "PATCH",
          json: { assigneeAccountId },
        },
      );
    }
    if (statusChanged) {
      // 상태 변경은 `/status` 로. 응답은 재정렬된 Summary 리스트 — Dialog 수정 흐름은
      // revalidatePath 로 보드 전체가 재조회되어 그 리스트를 따로 반영하지 않아도 정합하다.
      // (칸반 버튼으로 직접 상태를 바꾸는 흐름은 changeTaskStatusAction 에서 List 반영 처리.)
      try {
        await api<TaskSummary[]>(
          `/api/v1/rooms/${roomId}/tasks/${taskId}/status`,
          {
            method: "PATCH",
            json: { status, toIndex: 0, version: current.version },
          },
        );
        current = await api<TaskDetail>(
          `/api/v1/rooms/${roomId}/tasks/${taskId}`,
          { cache: "no-store" },
        );
      } catch (e) {
        if (isNextControlFlowError(e)) throw e;
        if (e instanceof ApiError && e.status === 409) {
          return {
            kind: "conflict",
            message:
              "다른 사용자가 먼저 업데이트했어요. 새로고침 후 다시 시도해 주세요.",
          };
        }
        throw e;
      }
    }

    return {
      kind: "ok",
      task: {
        ...current,
        dDay: computeDDay(current.dueDate),
        overdue: computeOverdue(current.dueDate, current.status),
      },
    };
  } catch (e) {
    if (isNextControlFlowError(e)) throw e;
    if (e instanceof ApiError) {
      return { kind: "error", message: e.message };
    }
    return {
      kind: "error",
      message: "업무 수정에 실패했습니다. 잠시 뒤 다시 시도해 주세요.",
    };
  } finally {
    // ⚠️ 세 단계 중 **일부만 성공해도** 보드가 서버 최신 상태로 재동기화되도록 모든 리턴/throw
    //    경로에서 revalidate. conflict·error 분기 뒤에 Dialog 를 닫지 않아도 상위 보드는
    //    최신값으로 다시 그려진다.
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
  }
}

/**
 * 업무 삭제 결과 — 투표 삭제 패턴과 동일.
 * - `ok` : 삭제 완료
 * - `error` : 실패
 */
export type DeleteTaskResult =
  | { kind: "ok" }
  | { kind: "error"; message: string };

/**
 * 업무 삭제 — 명세 `DELETE /api/v1/rooms/{roomId}/tasks/{taskId}`. 작성자만.
 * 복구 불가이므로 UI 는 AlertDialog 로 confirm.
 */
export async function deleteTaskAction(
  input: unknown,
): Promise<DeleteTaskResult> {
  const parsed = idOnlyTaskSchema.safeParse(input);
  if (!parsed.success) {
    return { kind: "error", message: "요청 형식이 올바르지 않습니다." };
  }
  const { roomId, taskId } = parsed.data;

  if (isMock) {
    const idx = tasks.findIndex(
      (x) => x.roomId === roomId && x.taskId === taskId,
    );
    if (idx < 0) return { kind: "error", message: "업무를 찾을 수 없습니다." };
    const target = tasks[idx]!;
    const me = accounts[0];
    if (!me || target.registrant.accountId !== me.id) {
      return { kind: "error", message: "업무 작성자만 삭제할 수 있어요." };
    }
    const wasDone = target.status === "DONE";
    const sprintId = target.sprintId;
    tasks.splice(idx, 1);
    const source = ideaCards.find((card) => card.roomId === roomId && card.convertedTaskId === taskId);
    if (source) source.convertedTaskId = null;
    if (sprintId !== null) {
      const sprint = sprints.find((s) => s.id === sprintId);
      if (sprint) {
        sprint.totalTasks = Math.max(0, sprint.totalTasks - 1);
        if (wasDone) sprint.doneTasks = Math.max(0, sprint.doneTasks - 1);
      }
    }
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    revalidatePath(`/workspaces/${roomId}/boards/idea`);
    return { kind: "ok" };
  }

  try {
    await api(`/api/v1/rooms/${roomId}/tasks/${taskId}`, { method: "DELETE" });
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    revalidatePath(`/workspaces/${roomId}/boards/idea`);
    return { kind: "ok" };
  } catch (e) {
    if (e instanceof ApiError) return { kind: "error", message: e.message };
    return {
      kind: "error",
      message: "업무 삭제에 실패했습니다. 잠시 뒤 다시 시도해 주세요.",
    };
  }
}

/**
 * 업무 반려 결과 — kind 리턴 패턴.
 * - `ok` : 반려 완료, `task` 최신 상세 (status 는 `TODO` 로 복귀, 담당자 해제)
 * - `conflict` : version 불일치
 * - `error` : 실패
 */
export type RejectTaskResult =
  | { kind: "ok"; task: TaskDetail }
  | { kind: "conflict"; message: string }
  | { kind: "error"; message: string };

/**
 * 업무 반려 — 명세 `POST /api/v1/rooms/{roomId}/tasks/{taskId}/reject`.
 *
 * ⚠️ `TaskHistoryType.REJECTED` 는 명세에 있지만 `TaskStatus` 에는 반려 전용 값이 없다.
 *    반려는 **"담당자가 돌려 보냄"** 이므로 status 는 `TODO` 로 복귀시키고 담당자를
 *    해제 (null) 한다. 같은 업무에 다시 담당자를 배정하면 이어서 작업 가능.
 * ⚠️ 담당자만 반려 가능. 이미 `DONE` 인 업무는 반려 대상 아님.
 */
export async function rejectTaskAction(
  input: unknown,
): Promise<RejectTaskResult> {
  const parsed = idAndVersionSchema.safeParse(input);
  if (!parsed.success) {
    return { kind: "error", message: "요청 형식이 올바르지 않습니다." };
  }
  const { roomId, taskId, version } = parsed.data;

  if (isMock) {
    const t = tasks.find((x) => x.roomId === roomId && x.taskId === taskId);
    if (!t) return { kind: "error", message: "업무를 찾을 수 없습니다." };
    if (t.version !== version) {
      return {
        kind: "conflict",
        message:
          "다른 사용자가 먼저 업데이트했어요. 새로고침 후 다시 시도해 주세요.",
      };
    }
    const me = accounts[0];
    if (!me) return { kind: "error", message: "현재 계정을 확인하지 못했습니다." };
    if (t.assignee === null || t.assignee.accountId !== me.id) {
      return { kind: "error", message: "담당자만 반려할 수 있어요." };
    }
    if (t.status === "DONE") {
      return { kind: "error", message: "이미 완료된 업무는 반려할 수 없어요." };
    }

    const now = new Date().toISOString();
    const previousStatus = t.status;
    const previousAssignee = t.assignee;
    const actor: MemberRef = {
      accountId: me.id,
      displayName: me.name,
      profileImageUrl: null,
      memberStatus: "ACTIVE",
    };

    t.status = "TODO";
    t.assignee = null;
    t.completedAt = null;
    t.dDay = computeDDay(t.dueDate);
    t.overdue = computeOverdue(t.dueDate, "TODO");
    // TODO 컬럼 맨 아래로 밀어 넣는다 — 담당자 재배정 흐름을 눈에 띄게.
    const siblings = tasks
      .filter(
        (x) =>
          x.roomId === roomId && x.status === "TODO" && x.taskId !== taskId,
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
    siblings.push(t);
    siblings.forEach((task, i) => {
      task.sortOrder = i;
    });
    t.version += 1;
    t.history = [
      ...t.history,
      {
        historyType: "REJECTED",
        fromStatus: previousStatus,
        toStatus: "TODO",
        fromAssignee: previousAssignee,
        toAssignee: null,
        actor,
        createdAt: now,
      },
    ];
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    return { kind: "ok", task: toDetail(t) };
  }

  try {
    // ⚠️ BE `POST /tasks/{id}/reject` 는 `@RequestBody` 자체가 없다. version 체크는 담당자
    //    검증 로직 안쪽에서 이뤄지므로 FE 는 body 없이 호출만 보낸다.
    void version;
    const res = await api<TaskDetail>(
      `/api/v1/rooms/${roomId}/tasks/${taskId}/reject`,
      { method: "POST" },
    );
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    return {
      kind: "ok",
      task: {
        ...res,
        dDay: computeDDay(res.dueDate),
        overdue: computeOverdue(res.dueDate, res.status),
      },
    };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      return {
        kind: "conflict",
        message:
          "다른 사용자가 먼저 업데이트했어요. 새로고침 후 다시 시도해 주세요.",
      };
    }
    if (e instanceof ApiError) return { kind: "error", message: e.message };
    return {
      kind: "error",
      message: "업무 반려에 실패했습니다. 잠시 뒤 다시 시도해 주세요.",
    };
  }
}

/**
 * 업무 스프린트 이동 결과 — kind 리턴 패턴.
 * - `ok` : 이동 완료, `task` 최신 상세
 * - `error` : 실패 (업무/스프린트 없음, 마감된 스프린트 등)
 */
export type ChangeTaskSprintResult =
  | { kind: "ok"; task: TaskDetail }
  | { kind: "error"; message: string };

/**
 * 업무 스프린트 이동 — 명세 `PATCH /api/v1/rooms/{roomId}/tasks/{taskId}/sprint`.
 *
 * ⚠️ 활성 스프린트 ↔ 백로그 이동과, (지원되면) 활성 스프린트 간 이동을 담당한다. BE 는
 *    `sprintId=null` 을 백로그로 해석.
 * ⚠️ BE 는 현재 활성 스프린트 1 개만 허용하므로 FE 가 다룰 수 있는 실용 조합은
 *    "활성 → 백로그" 와 "백로그 → 활성" 둘. 활성끼리 전환은 BE 가 멀티 활성 허용으로 바뀌면
 *    자연스럽게 기능이 확장된다.
 */
export async function changeTaskSprintAction(
  input: unknown,
): Promise<ChangeTaskSprintResult> {
  const parsed = changeSprintSchema.safeParse(input);
  if (!parsed.success) {
    return { kind: "error", message: "요청 형식이 올바르지 않습니다." };
  }
  const { roomId, taskId, sprintId } = parsed.data;

  if (isMock) {
    const t = tasks.find((x) => x.roomId === roomId && x.taskId === taskId);
    if (!t) return { kind: "error", message: "업무를 찾을 수 없습니다." };
    if (sprintId !== null) {
      const target = sprints.find(
        (s) => s.roomId === roomId && s.id === sprintId && s.state === "IN_PROGRESS",
      );
      if (!target) {
        return {
          kind: "error",
          message: "이동할 스프린트를 확인해 주세요. 마감되었거나 사라진 스프린트일 수 있어요.",
        };
      }
    }
    const previousSprintId = t.sprintId;
    const wasDone = t.status === "DONE";
    // 스프린트 집계 보정 — 이전/이후 스프린트의 totalTasks·doneTasks 를 함께 맞춘다.
    if (previousSprintId !== null) {
      const prev = sprints.find((s) => s.id === previousSprintId);
      if (prev) {
        prev.totalTasks = Math.max(0, prev.totalTasks - 1);
        if (wasDone) prev.doneTasks = Math.max(0, prev.doneTasks - 1);
      }
    }
    if (sprintId !== null) {
      const next = sprints.find((s) => s.id === sprintId);
      if (next) {
        next.totalTasks += 1;
        if (wasDone) next.doneTasks += 1;
      }
    }
    t.sprintId = sprintId;
    t.version += 1;
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    return { kind: "ok", task: toDetail(t) };
  }

  try {
    const res = await api<TaskDetail>(
      `/api/v1/rooms/${roomId}/tasks/${taskId}/sprint`,
      {
        method: "PATCH",
        json: { sprintId },
      },
    );
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    return {
      kind: "ok",
      task: {
        ...res,
        dDay: computeDDay(res.dueDate),
        overdue: computeOverdue(res.dueDate, res.status),
      },
    };
  } catch (e) {
    if (isNextControlFlowError(e)) throw e;
    if (e instanceof ApiError) return { kind: "error", message: e.message };
    return {
      kind: "error",
      message: "스프린트 이동에 실패했습니다. 잠시 뒤 다시 시도해 주세요.",
    };
  }
}

// ===== 스프린트 =====

/**
 * 스프린트 시작 입력 — BE `SprintStartRequest`.
 * - `name` : 공백 제외 1~50자 (BE `@NotBlank @Size(max=50)`)
 * - `startDate` / `endDate` : yyyy-MM-dd (BE `LocalDate`). `endDate` 는 `startDate` 이상.
 */
const startSprintSchema = z
  .object({
    roomId: z.number().int().positive(),
    name: z
      .string()
      .trim()
      .min(1, "스프린트 이름을 입력해 주세요.")
      .max(50, "스프린트 이름은 50자 이하로 입력해 주세요."),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "시작일 형식이 올바르지 않습니다.")
      .refine(isValidCalendarDate, {
        message: "달력에 존재하지 않는 날짜예요.",
      }),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "종료일 형식이 올바르지 않습니다.")
      .refine(isValidCalendarDate, {
        message: "달력에 존재하지 않는 날짜예요.",
      }),
  })
  .refine((v) => v.startDate <= v.endDate, {
    path: ["endDate"],
    message: "종료일은 시작일보다 앞설 수 없어요.",
  });

const closeSprintSchema = z.object({
  roomId: z.number().int().positive(),
  sprintId: z.number().int().positive(),
});

export type StartSprintResult =
  | { kind: "ok"; sprint: Sprint }
  | { kind: "conflict"; message: string }
  | { kind: "error"; message: string; fieldErrors?: Record<string, string> };

export type CloseSprintResult =
  | { kind: "ok"; sprint: Sprint }
  | { kind: "conflict"; message: string }
  | { kind: "error"; message: string };

/**
 * BE `SprintResponse` → FE `Sprint`. `server.ts` 의 `toSprint` 와 동일 규칙.
 * action 에서도 start·close 응답을 소화하므로 여기에 다시 두되 필드 이름을 맞춘다.
 */
type SprintApiResponse = {
  sprintId: number;
  name: string;
  startDate: string;
  endDate: string | null;
  status: "IN_PROGRESS" | "CLOSED";
  totalTaskCount: number;
  doneTaskCount: number;
};

function fromApi(roomId: number, res: SprintApiResponse): Sprint {
  return {
    id: res.sprintId,
    roomId,
    name: res.name,
    state: res.status,
    startsAt: res.startDate,
    endsAt: res.endDate,
    totalTasks: res.totalTaskCount,
    doneTasks: res.doneTaskCount,
  };
}

/**
 * 스프린트 시작 — 명세 `POST /api/v1/rooms/{roomId}/sprints`.
 *
 * 목 모드:
 * - 방에 `IN_PROGRESS` 스프린트가 이미 있으면 conflict (BE `SPRINT_ALREADY_IN_PROGRESS`)
 * - `sprintNo` 는 FE 가 쓰지 않아 생략. 새 레코드는 `sprints` 저장소에 push
 * - 진행 중인 열린 업무를 새 스프린트로 이관하는 BE 로직 (`TaskService.startSprint`) 은
 *   FE 테스트 범위 외라 생략 — 사용자가 생성 Dialog 로 업무를 만들면 활성 스프린트에
 *   자동 소속된다
 * - revalidatePath 로 보드와 대시보드를 재조회
 *
 * 실 API:
 * - Body `{ name, startDate, endDate }`
 * - 응답 `SprintResponse` 를 FE `Sprint` 로 매핑
 * - 409 → `conflict` (이미 진행 중), 400 → `error`
 */
export async function startSprintAction(
  input: unknown,
): Promise<StartSprintResult> {
  const parsed = startSprintSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (path && !fieldErrors[path]) fieldErrors[path] = issue.message;
    }
    return {
      kind: "error",
      message:
        parsed.error.issues[0]?.message ?? "요청 형식이 올바르지 않습니다.",
      fieldErrors,
    };
  }
  const { roomId, name, startDate, endDate } = parsed.data;

  if (isMock) {
    const already = sprints.find(
      (s) => s.roomId === roomId && s.state === "IN_PROGRESS",
    );
    if (already) {
      return {
        kind: "conflict",
        message: "진행 중인 스프린트가 이미 있어요. 먼저 종료해 주세요.",
      };
    }
    const newSprint: Sprint = {
      id: nextMockId(sprints.map((s) => s.id)),
      roomId,
      name,
      state: "IN_PROGRESS",
      startsAt: startDate,
      endsAt: endDate,
      totalTasks: 0,
      doneTasks: 0,
    };
    sprints.push(newSprint);
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    revalidatePath(`/workspaces/${roomId}`);
    return { kind: "ok", sprint: newSprint };
  }

  try {
    const res = await api<SprintApiResponse>(
      `/api/v1/rooms/${roomId}/sprints`,
      {
        method: "POST",
        json: { name, startDate, endDate },
      },
    );
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    revalidatePath(`/workspaces/${roomId}`);
    return { kind: "ok", sprint: fromApi(roomId, res) };
  } catch (e) {
    if (isNextControlFlowError(e)) throw e;
    if (e instanceof ApiError && e.status === 409) {
      return {
        kind: "conflict",
        message:
          e.message || "진행 중인 스프린트가 이미 있어요. 먼저 종료해 주세요.",
      };
    }
    if (e instanceof ApiError) return { kind: "error", message: e.message };
    return {
      kind: "error",
      message: "스프린트 시작에 실패했습니다. 잠시 뒤 다시 시도해 주세요.",
    };
  }
}

/**
 * 스프린트 종료 — 명세 `POST /api/v1/rooms/{roomId}/sprints/{sprintId}/close`.
 *
 * 목 모드:
 * - 대상 스프린트가 없으면 error, 이미 `CLOSED` 면 conflict (BE `SPRINT_ALREADY_CLOSED`)
 * - 상태를 `CLOSED` 로, `endsAt` 을 오늘로 (BE `closedAt` 과 UI 성격이 다르지만 FE 의
 *   `endsAt` 은 기간 끝을 보이는 용도라 종료 시점을 그대로 넣는다)
 * - 집계는 reader (`getActiveSprint`) 가 live 로 다시 계산하므로 여기서 동결할 필요 없음
 *
 * 실 API:
 * - body 없음
 * - 응답 `SprintResponse` 를 FE `Sprint` 로 매핑. 활성 스프린트가 사라져 null 로 바뀐
 *   페이지는 revalidate 로 재조회
 */
export async function closeSprintAction(
  input: unknown,
): Promise<CloseSprintResult> {
  const parsed = closeSprintSchema.safeParse(input);
  if (!parsed.success) {
    return { kind: "error", message: "요청 형식이 올바르지 않습니다." };
  }
  const { roomId, sprintId } = parsed.data;

  if (isMock) {
    const sprint = sprints.find((s) => s.roomId === roomId && s.id === sprintId);
    if (!sprint) {
      return { kind: "error", message: "스프린트를 찾을 수 없습니다." };
    }
    if (sprint.state === "CLOSED") {
      return {
        kind: "conflict",
        message: "이미 마감된 스프린트예요.",
      };
    }
    sprint.state = "CLOSED";
    const today = new Date().toISOString().slice(0, 10);
    sprint.endsAt = today;
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    revalidatePath(`/workspaces/${roomId}`);
    return { kind: "ok", sprint: { ...sprint } };
  }

  try {
    const res = await api<SprintApiResponse>(
      `/api/v1/rooms/${roomId}/sprints/${sprintId}/close`,
      { method: "POST" },
    );
    revalidatePath(`/workspaces/${roomId}/boards/task`, "page");
    revalidatePath(`/workspaces/${roomId}`);
    return { kind: "ok", sprint: fromApi(roomId, res) };
  } catch (e) {
    if (isNextControlFlowError(e)) throw e;
    if (e instanceof ApiError && e.status === 409) {
      return {
        kind: "conflict",
        message: e.message || "이미 마감된 스프린트예요.",
      };
    }
    if (e instanceof ApiError) return { kind: "error", message: e.message };
    return {
      kind: "error",
      message: "스프린트 종료에 실패했습니다. 잠시 뒤 다시 시도해 주세요.",
    };
  }
}
