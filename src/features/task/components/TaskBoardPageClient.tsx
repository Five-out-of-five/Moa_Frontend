"use client";

import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Circle,
  Flag,
  Inbox,
  Paperclip,
  Play,
  Plus,
  Scale,
  User,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type {
  MemberRef,
  RoomProgress,
  RoomWorkload,
  Sprint,
  TaskDetail,
  TaskStatus,
  TaskSummary,
  WorkloadLevel,
} from "@/types/db";

import {
  formatDDay,
  TASK_PRIORITY_CLASS,
  TASK_PRIORITY_LABEL,
  TASK_STATUS_HEADER_CLASS,
  TASK_STATUS_LABEL,
  TASK_STATUS_ORDER,
} from "../lib/labels";
import { type BoardView, serializeBoardView } from "../lib/view";
import { SprintCloseDialog } from "./SprintCloseDialog";
import { SprintStartDialog } from "./SprintStartDialog";
import { TaskCreateDialog } from "./TaskCreateDialog";
import { TaskDetailSheet } from "./TaskDetailSheet";

interface Props {
  roomId: number;
  roomName: string;
  summaries: readonly TaskSummary[];
  details: Readonly<Record<number, TaskDetail>>;
  /** 활성 방 멤버 — 업무 생성 다이얼로그의 담당자 셀렉터와 밸런서 차트에 쓴다. */
  members: readonly MemberRef[];
  /** 로그인 사용자의 accountId. 생성 시 기본 담당자로 지정. */
  meAccountId: number | null;
  /**
   * 현재 사용자가 이 방의 OWNER 인지. 업무 삭제(등록자·방장)·수정(등록자·담당자·방장) 권한 체크용.
   */
  isRoomOwner: boolean;
  /** 방의 활성 스프린트 — 헤더 뱃지·기간 표시에 쓴다. null 이면 "활성 스프린트 없음". */
  activeSprint: Sprint | null;
  /** 지난(마감된) 스프린트 — 드롭다운으로 접근. 최대 10 개 선패치. */
  closedSprints: readonly Sprint[];
  /** 현재 선택된 보드 뷰 — URL `?view=` 에서 파싱. */
  view: BoardView;
  /** closed 뷰일 때 그 스프린트 레코드 — 헤더에 이름·기간을 표시. */
  selectedClosedSprint: Sprint | null;
  /** 진척도 — `/tasks/progress` 응답. 활성 스프린트 기준 집계. null 이면 조회 실패. */
  progress: RoomProgress | null;
  /** 업무 밸런서 — `/tasks/workload` 응답. 방 전체 open 업무 기준. null 이면 조회 실패. */
  workload: RoomWorkload | null;
  /**
   * URL `?open={taskId}` 로 들어왔을 때 자동으로 열 업무 — 알림 클릭 등 외부 진입 경로.
   * 같은 라우트에서 쿼리만 바뀌어도 다시 반영된다.
   */
  initialOpenTaskId?: number | null;
  /**
   * 상세 fetch 가 실패해 details 에 포함되지 못한 taskId 목록. 카드에 "불러오기 실패"
   * 뱃지를 노출하고, 사용자가 **페이지 새로고침으로 재조회** 할 수 있음을 안내한다.
   */
  unavailableTaskIds?: readonly number[];
}

const STATUS_SUBTEXT: Record<TaskStatus, string> = {
  TODO: "시작 전 업무",
  IN_PROGRESS: "현재 작업 중",
  REVIEW: "확인이 필요한 업무",
  DONE: "마무리된 업무",
};

/**
 * 업무 보드 전체 페이지 — Figma Make "업무 보드" 화면 그대로.
 *
 * ⚠️ 레이아웃: 좌측 칸반 4컬럼 + 우측 **업무 밸런서** (멤버별 업무량). 데스크톱 넓은 폭 기준.
 *    xl 이하에선 밸런서를 세로 아래로 떨어뜨린다.
 * ⚠️ 쓰기 액션: 생성 · 상태 변경(상세 Sheet 안) · 수정 · 담당자 변경 · 반려 · 삭제. 첨부는
 *    후속 PR 범위. 스프린트 선택/종료 버튼은 명세 확정 전까지 **자리만** 비활성.
 * ⚠️ 상세는 `page.tsx` 에서 Summary 와 함께 **선패치**해 넘긴다 — 업무 수가 적은 전제에서
 *    Sheet 왕복 없이 바로 열린다. 실서버에서 업무가 수백 건 쌓이면 lazy fetch 로 전환.
 */
export function TaskBoardPageClient({
  roomId,
  roomName,
  summaries,
  details,
  members,
  meAccountId,
  isRoomOwner,
  activeSprint,
  closedSprints,
  view,
  selectedClosedSprint,
  progress,
  workload,
  initialOpenTaskId = null,
  unavailableTaskIds = [],
}: Props) {
  const router = useRouter();
  const pathname = usePathname();

  /** 뷰 전환 — URL `?view=` 를 갈아끼운다. 서버가 뷰별로 다른 쿼리를 날리므로 재조회가 핵심. */
  const switchView = (next: BoardView) => {
    const qs = new URLSearchParams();
    qs.set("view", serializeBoardView(next));
    router.push(`${pathname}?${qs.toString()}`);
  };

  const isSprintView = view.kind === "sprint";
  const isBacklogView = view.kind === "backlog";
  const isClosedView = view.kind === "closed";
  // 지난 스프린트는 읽기 전용 — 새 업무/상태 변경이 들어와도 활성 스프린트/백로그로 떨어져
  // 눈앞 보드에 반영이 안 된다. 쓰기 액션 입구를 UI 로 가려 혼선을 미리 막는다.
  const canWrite = !isClosedView;
  const [openTaskId, setOpenTaskId] = useState<number | null>(initialOpenTaskId);
  const [createOpen, setCreateOpen] = useState(false);
  const [sprintStartOpen, setSprintStartOpen] = useState(false);
  const [sprintCloseOpen, setSprintCloseOpen] = useState(false);

  // 활성 스프린트도 로컬 보강. 시작·종료 액션이 revalidatePath 로 서버 props 를 갱신하기
  // 전까지 헤더 뱃지·CTA 가 즉시 반영되도록 로컬 state 로 덮어쓴다 — 서버가 다시 내려주면
  // 그 값으로 되돌려 서버가 "진짜" 가 되도록 한다.
  const [localActiveSprint, setLocalActiveSprint] = useState(activeSprint);
  useEffect(() => setLocalActiveSprint(activeSprint), [activeSprint]);

  // 생성 직후 revalidate 응답이 돌아오기 전까지 UI 공백을 메우기 위해 로컬 보강 상태를
  // 둔다. props 로 들어온 서버 데이터가 바뀌면 (`revalidatePath` 완료) 그 값으로
  // 되돌려, 서버가 항상 "진짜" 가 되도록 한다.
  const [localSummaries, setLocalSummaries] = useState(summaries);
  const [localDetails, setLocalDetails] = useState(details);
  useEffect(() => setLocalSummaries(summaries), [summaries]);
  useEffect(() => setLocalDetails(details), [details]);

  const unavailableSet = useMemo(
    () => new Set(unavailableTaskIds),
    [unavailableTaskIds],
  );
  const detail: TaskDetail | null =
    openTaskId !== null ? (localDetails[openTaskId] ?? null) : null;

  // URL `?open=` 값이 바뀌면 Sheet 를 다시 연다 (알림 두 번째 클릭 등).
  useEffect(() => {
    if (initialOpenTaskId !== null) setOpenTaskId(initialOpenTaskId);
  }, [initialOpenTaskId]);

  const toSummary = (task: TaskDetail): TaskSummary => ({
    taskId: task.taskId,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    dDay: task.dDay,
    overdue: task.overdue,
    sortOrder: task.sortOrder,
    version: task.version,
    registrant: task.registrant,
    assignee: task.assignee,
    source: task.source,
    sprintId: task.sprintId,
    fileCount: task.fileCount,
  });

  const handleCreated = (task: TaskDetail) => {
    setLocalDetails((prev) => ({ ...prev, [task.taskId]: task }));
    setLocalSummaries((prev) => [...prev, toSummary(task)]);
    setOpenTaskId(task.taskId);
  };

  const handleTaskUpdated = (task: TaskDetail) => {
    setLocalDetails((prev) => ({ ...prev, [task.taskId]: task }));
    setLocalSummaries((prev) =>
      prev.map((s) => (s.taskId === task.taskId ? toSummary(task) : s)),
    );
  };

  // ⚠️ BE `/tasks/{taskId}/status` 응답은 **재정렬된 room 전체 Summary 리스트**.
  //    상태 변경 직후 다른 카드의 sortOrder 가 stale 하게 보이지 않도록 받은 리스트로
  //    보드 Summary 를 통째 교체한다 (progress·workload 는 revalidatePath 로 별도 리프레시).
  const handleBoardSummariesUpdated = (next: readonly TaskSummary[]) => {
    setLocalSummaries(next);
  };

  const handleTaskDeleted = (taskId: number) => {
    setLocalDetails((prev) => {
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    setLocalSummaries((prev) => prev.filter((s) => s.taskId !== taskId));
    setOpenTaskId((prev) => (prev === taskId ? null : prev));
  };

  const grouped = useMemo(() => {
    const map = new Map<TaskStatus, TaskSummary[]>();
    for (const status of TASK_STATUS_ORDER) map.set(status, []);
    for (const t of localSummaries) map.get(t.status)!.push(t);
    for (const list of map.values()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return map;
  }, [localSummaries]);

  // ⚠️ BE 가 상태를 받지 않아 어느 컬럼의 "+ 추가" 를 눌러도 생성은 항상 '할 일' 로 떨어진다.
  //    Dialog 가 그 사실을 Description 으로 안내하므로 호출부는 단순히 Dialog 만 열어 준다.
  const openCreateFor = (_status: TaskStatus) => {
    void _status;
    setCreateOpen(true);
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-muted-foreground text-xs font-medium">
            {roomName}
          </p>
          <h1 className="text-foreground mt-1 text-2xl font-bold">업무 보드</h1>
          <ViewHeadline
            view={view}
            activeSprint={localActiveSprint}
            selectedClosedSprint={selectedClosedSprint}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" asChild>
            <Link href={`/workspaces/${roomId}`} className="inline-flex items-center gap-1">
              <ArrowLeft className="size-4" />
              대시보드로 돌아가기
            </Link>
          </Button>
          {/* 활성 스프린트가 없으면 "시작" CTA 를, 있으면 "종료" CTA 를 노출한다.
              BE `access.requireMember` — 방 멤버 누구나 시작·종료할 수 있으므로 역할 가드
              없이 전원에게 노출한다 (CLAUDE.md "OWNER 전용: 방 설정·추방·방 삭제").
              "지난 스프린트" 뷰에선 숨겨 과거 레코드에 손대지 못하게 한다. */}
          {!isClosedView && (localActiveSprint === null ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSprintStartOpen(true)}
              className="inline-flex items-center gap-1"
            >
              <Play className="size-4" />새 스프린트 시작
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSprintCloseOpen(true)}
              className="inline-flex items-center gap-1"
            >
              <Flag className="size-4" />
              스프린트 종료
            </Button>
          ))}
          {canWrite && (
            <Button
              type="button"
              size="sm"
              onClick={() => openCreateFor("TODO")}
            >
              <Plus className="size-4" />새 업무
            </Button>
          )}
        </div>
      </header>

      <ViewTabs
        view={view}
        activeSprint={localActiveSprint}
        closedSprints={closedSprints}
        selectedClosedSprint={selectedClosedSprint}
        onSwitch={switchView}
      />

      {/* 활성 스프린트 뷰에서만 진척도 바를 띄운다. 백로그는 집계 의미가 약하고(다음에 할 일),
          지난 스프린트는 선택된 그 스프린트의 요약만 ClosedBanner 로 요약한다. */}
      {isSprintView && localActiveSprint !== null && (
        <SprintProgressBar progress={progress} activeSprint={localActiveSprint} />
      )}
      {isBacklogView && <BacklogBanner />}
      {isClosedView && selectedClosedSprint !== null && (
        <ClosedBanner sprint={selectedClosedSprint} />
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
        {TASK_STATUS_ORDER.map((status) => {
            const items = grouped.get(status) ?? [];
            return (
              <section
                key={status}
                aria-label={`${TASK_STATUS_LABEL[status]} 컬럼`}
                className="border-border-soft bg-background flex min-h-[320px] flex-col gap-2 rounded-[var(--radius-card)] border px-3 py-3"
              >
                <header className="flex items-start justify-between px-1 pb-1">
                  <div>
                    <h2
                      className={cn(
                        "inline-flex items-center gap-2 text-sm font-semibold",
                        TASK_STATUS_HEADER_CLASS[status],
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "inline-block size-2 rounded-full",
                          statusDotClass(status),
                        )}
                      />
                      {TASK_STATUS_LABEL[status]}
                      <span className="bg-muted text-muted-foreground inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-medium">
                        {items.length}
                      </span>
                    </h2>
                    <p className="text-muted-foreground mt-0.5 text-[11px]">
                      {STATUS_SUBTEXT[status]}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`${TASK_STATUS_LABEL[status]} 컬럼에 업무 추가`}
                    onClick={() => openCreateFor(status)}
                    className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-6 items-center justify-center rounded-[var(--radius-control)] transition-colors"
                  >
                    <Plus className="size-4" />
                  </button>
                </header>
                {items.length === 0 ? (
                  <p className="text-muted-foreground/80 flex-1 px-1 py-4 text-center text-xs">
                    이 컬럼에 업무가 없어요.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {items.map((t) => (
                      <li key={t.taskId} data-briefing-id={t.taskId} className="rounded-control data-briefing-highlight:ring-primary data-briefing-highlight:ring-2">
                        <TaskCard
                          summary={t}
                          attachmentCount={
                            localDetails[t.taskId]?.files?.length ?? 0
                          }
                          unavailable={unavailableSet.has(t.taskId)}
                          onClick={() => setOpenTaskId(t.taskId)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          );
        })}

        <TaskBalancer
          workload={workload}
          summaries={localSummaries}
          sprintName={localActiveSprint?.name ?? null}
        />
      </div>

      <TaskDetailSheet
        roomId={roomId}
        task={detail}
        members={members}
        meAccountId={meAccountId}
        isRoomOwner={isRoomOwner}
        activeSprint={localActiveSprint}
        open={openTaskId !== null}
        onOpenChange={(o) => {
          if (!o) setOpenTaskId(null);
        }}
        onTaskUpdated={handleTaskUpdated}
        onTaskDeleted={handleTaskDeleted}
        onBoardSummariesUpdated={handleBoardSummariesUpdated}
      />

      <TaskCreateDialog
        roomId={roomId}
        members={members}
        defaultAssigneeAccountId={meAccountId}
        activeSprint={localActiveSprint}
        /* 보드 뷰에 맞춰 "생성 후 백로그로 보낼지" 를 Dialog 에 알린다 — 백로그 뷰에서 만든
           업무는 자동으로 백로그로 이동(2 step)해야 사용자가 눈앞 보드에서 만든 걸 바로 본다. */
        targetBacklog={isBacklogView}
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={handleCreated}
      />

      <SprintStartDialog
        roomId={roomId}
        open={sprintStartOpen}
        onOpenChange={setSprintStartOpen}
        onStarted={(sprint) => setLocalActiveSprint(sprint)}
      />

      {localActiveSprint && (
        <SprintCloseDialog
          roomId={roomId}
          sprint={localActiveSprint}
          open={sprintCloseOpen}
          onOpenChange={setSprintCloseOpen}
          onClosed={() => setLocalActiveSprint(null)}
        />
      )}
    </div>
  );
}

/**
 * 헤더 아래 보조 라인 — 현재 뷰에 맞는 설명.
 * - sprint    : "진행 중" 뱃지 + 활성 스프린트명·기간 (혹은 활성 없음 안내)
 * - backlog   : 백로그 뷰 설명
 * - closed    : "지난 스프린트" 뱃지 + 선택된 스프린트명·기간
 */
function ViewHeadline({
  view,
  activeSprint,
  selectedClosedSprint,
}: {
  view: BoardView;
  activeSprint: Sprint | null;
  selectedClosedSprint: Sprint | null;
}) {
  if (view.kind === "backlog") {
    return (
      <p className="text-muted-foreground mt-1 text-sm">
        아직 스프린트에 묶이지 않은 업무예요. 상세에서 활성 스프린트로 옮기면 집계에 들어갑니다.
      </p>
    );
  }
  if (view.kind === "closed") {
    if (!selectedClosedSprint) {
      return (
        <p className="text-muted-foreground mt-1 text-sm">
          지난 스프린트 정보를 불러오지 못했어요. 목록에서 다시 선택해 주세요.
        </p>
      );
    }
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
        <span className="bg-muted text-muted-foreground inline-flex items-center rounded-full px-2 py-0.5 font-medium">
          지난 스프린트
        </span>
        <span className="text-foreground font-medium">
          {selectedClosedSprint.name}
        </span>
        <span className="text-muted-foreground inline-flex items-center gap-1">
          <Calendar className="size-3" />
          {formatSprintRange(
            selectedClosedSprint.startsAt,
            selectedClosedSprint.endsAt,
          )}
        </span>
      </div>
    );
  }
  if (!activeSprint) {
    return (
      <p className="text-muted-foreground mt-1 text-sm">
        활성 스프린트가 없어요. 새 스프린트를 시작하거나, 백로그에서 업무를 쌓아 두세요.
      </p>
    );
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
      <span className="bg-secondary text-brand inline-flex items-center rounded-full px-2 py-0.5 font-medium">
        진행 중
      </span>
      <span className="text-foreground font-medium">{activeSprint.name}</span>
      <span className="text-muted-foreground inline-flex items-center gap-1">
        <Calendar className="size-3" />
        {formatSprintRange(activeSprint.startsAt, activeSprint.endsAt)}
      </span>
    </div>
  );
}

/**
 * 보드 상단 탭 — [활성 스프린트명] · [백로그] · [지난 스프린트 ▾].
 *
 * ⚠️ BE 가 멀티 활성 스프린트를 허용하지 않아 "활성" 탭은 항상 1 개. 추후 멀티가 허용되면
 *    이 자리에 `activeSprints.map` 으로 탭이 늘어나도록 확장한다.
 * ⚠️ 지난 스프린트는 드롭다운. 최근 선패치된 10 개를 보여 주고, 선택 시 `?view=closed:<id>`.
 */
function ViewTabs({
  view,
  activeSprint,
  closedSprints,
  selectedClosedSprint,
  onSwitch,
}: {
  view: BoardView;
  activeSprint: Sprint | null;
  closedSprints: readonly Sprint[];
  selectedClosedSprint: Sprint | null;
  onSwitch(next: BoardView): void;
}) {
  const closedLabel = (() => {
    if (view.kind === "closed") {
      if (selectedClosedSprint) return `지난 스프린트 · ${selectedClosedSprint.name}`;
      return `지난 스프린트 #${view.sprintId}`;
    }
    return "지난 스프린트";
  })();

  return (
    <nav
      aria-label="업무 보드 뷰 전환"
      className="border-border-soft bg-background flex flex-wrap items-center gap-1 rounded-[var(--radius-card)] border px-1.5 py-1.5"
    >
      <ViewTabButton
        active={view.kind === "sprint"}
        onClick={() => onSwitch({ kind: "sprint" })}
        aria-current={view.kind === "sprint" ? "page" : undefined}
      >
        <Play className="size-3.5" />
        {activeSprint ? activeSprint.name : "활성 스프린트 없음"}
      </ViewTabButton>
      <ViewTabButton
        active={view.kind === "backlog"}
        onClick={() => onSwitch({ kind: "backlog" })}
        aria-current={view.kind === "backlog" ? "page" : undefined}
      >
        <Inbox className="size-3.5" />
        백로그
      </ViewTabButton>
      <div className="ms-auto">
        {closedSprints.length === 0 ? (
          <span className="text-muted-foreground px-2 py-1 text-xs">
            지난 스프린트 없음
          </span>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "text-foreground hover:bg-muted inline-flex items-center gap-1 rounded-[var(--radius-control)] px-2.5 py-1.5 text-xs font-medium",
                  view.kind === "closed" && "bg-muted",
                )}
              >
                {closedLabel}
                <ChevronDown className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[220px]">
              {closedSprints.map((s) => (
                <DropdownMenuItem
                  key={s.id}
                  onSelect={() => onSwitch({ kind: "closed", sprintId: s.id })}
                >
                  <div className="flex flex-col">
                    <span className="text-foreground text-sm">{s.name}</span>
                    <span className="text-muted-foreground text-[11px]">
                      {formatSprintRange(s.startsAt, s.endsAt)}
                    </span>
                  </div>
                </DropdownMenuItem>
              ))}
              {view.kind === "closed" && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => onSwitch({ kind: "sprint" })}>
                    활성 스프린트로 돌아가기
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </nav>
  );
}

function ViewTabButton({
  active,
  onClick,
  children,
  ...rest
}: {
  active: boolean;
  onClick(): void;
  children: React.ReactNode;
} & React.AriaAttributes) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-[var(--radius-control)] px-2.5 py-1.5 text-xs font-medium transition-colors",
        active
          ? "bg-brand text-white"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function BacklogBanner() {
  return (
    <section
      aria-label="백로그 안내"
      className="border-border-soft bg-surface flex items-start gap-3 rounded-[var(--radius-card)] border px-5 py-4"
    >
      <Inbox className="text-muted-foreground mt-0.5 size-4 shrink-0" />
      <div>
        <h2 className="text-foreground text-sm font-semibold">백로그</h2>
        <p className="text-muted-foreground mt-0.5 text-xs">
          아직 어느 스프린트에도 담지 않은 업무예요. 상세 창에서 &lsquo;스프린트로 보내기&rsquo; 로
          활성 스프린트에 묶을 수 있어요.
        </p>
      </div>
    </section>
  );
}

function ClosedBanner({ sprint }: { sprint: Sprint }) {
  const rate =
    sprint.totalTasks > 0
      ? Math.round((sprint.doneTasks / sprint.totalTasks) * 100)
      : 0;
  return (
    <section
      aria-label="지난 스프린트 안내"
      className="border-border-soft bg-surface flex items-center gap-6 rounded-[var(--radius-card)] border px-5 py-4"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between pb-1.5">
          <span className="text-muted-foreground text-xs font-medium">
            {sprint.name} · 마감 완료
          </span>
          <span className="text-foreground text-sm font-semibold">{rate}%</span>
        </div>
        <div
          className="bg-muted relative h-2 w-full overflow-hidden rounded-full"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={rate}
        >
          <span
            className="bg-muted-foreground absolute inset-y-0 left-0 rounded-full"
            style={{ width: `${rate}%` }}
          />
        </div>
      </div>
      <Stat label="완료 업무" value={sprint.doneTasks} />
      <Stat label="전체 업무" value={sprint.totalTasks} />
    </section>
  );
}

/**
 * 스프린트 진행률 바 + 완료/전체/남은 통계 (Figma 상단 블록).
 *
 * ⚠️ 집계는 **활성 스프린트에 소속된 업무만** 세야 한다 — 보드가 보여주는 `summaries` 는
 *    방 전체 업무(과거 스프린트 포함) 라서 그걸로 세면 "비활성 스프린트 업무" 까지 진행률에
 *    섞인다 (CodeRabbit). 서버가 관리하는 `Sprint.totalTasks` / `doneTasks` 를 사용하고,
 *    이 값은 `createTask` / `updateTask` / `changeStatus` / `deleteTask` 액션에서 함께
 *    보정한다.
 */
/**
 * 스프린트 진행률 — BE `/tasks/progress` 응답으로 그린다.
 *
 * ⚠️ progress 조회가 실패(null) 하면 activeSprint 의 `totalTasks`/`doneTasks` 로 fallback —
 *    활성 스프린트 요약은 별 경로로 실패할 수 있고, 진행률이라도 노출되는 편이 사용자에게 유용.
 * ⚠️ progress.sprint 가 null 이면 "활성 스프린트 없음" 상태 — 전체 0 으로 표시.
 */
function SprintProgressBar({
  progress,
  activeSprint,
}: {
  progress: RoomProgress | null;
  activeSprint: Sprint | null;
}) {
  const total = progress?.totalCount ?? activeSprint?.totalTasks ?? 0;
  const done = progress?.doneCount ?? activeSprint?.doneTasks ?? 0;
  const remain = Math.max(0, total - done);
  const percent =
    progress?.progressRate ?? (total > 0 ? Math.round((done / total) * 100) : 0);
  // progress 가 있으면 그 응답을 그대로 신뢰 — progress.sprint 가 null (스프린트 종료) 이면
  // 이름도 null 로. 이전 activeSprint 로 fallback 하면 "이전 이름 + 새 0% 집계" 가 섞여 보임.
  // progress 조회 실패(null) 일 때만 activeSprint 로 fallback (CodeRabbit).
  const sprintName = progress
    ? (progress.sprint?.name ?? null)
    : (activeSprint?.name ?? null);
  const dueSoon = progress?.dueSoonCount ?? 0;

  return (
    <section
      aria-label="스프린트 진행률"
      className="border-border-soft bg-surface flex items-center gap-6 rounded-[var(--radius-card)] border px-5 py-4"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between pb-1.5">
          <span className="text-muted-foreground text-xs font-medium">
            {sprintName ? `${sprintName} 진행률` : "스프린트 진행률"}
          </span>
          <span className="text-foreground text-sm font-semibold">{percent}%</span>
        </div>
        <div
          className="bg-muted relative h-2 w-full overflow-hidden rounded-full"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span
            className="bg-brand absolute inset-y-0 left-0 rounded-full transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
      <Stat label="완료 업무" value={done} />
      <Stat label="전체 업무" value={total} />
      <Stat label="남은 업무" value={remain} />
      <Stat label="임박 마감" value={dueSoon} tone={dueSoon > 0 ? "warn" : "default"} />
    </section>
  );
}

function Stat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "warn";
}) {
  return (
    <div className="shrink-0 text-center">
      <p
        className={cn(
          "text-xl font-bold leading-none",
          tone === "warn" ? "text-destructive" : "text-foreground",
        )}
      >
        {value}
      </p>
      <p className="text-muted-foreground mt-1 text-[11px]">{label}</p>
    </div>
  );
}

/**
 * 업무 밸런서 — BE `/tasks/workload` 응답을 멤버별 가로 바로 보여준다.
 *
 * ⚠️ workload 가 null (조회 실패) 이면 섹션을 접고 안내만 노출한다. BE score/level 을
 *    FE 가 재계산하면 공식이 어긋날 위험이 있어 fallback 집계를 두지 않는다.
 * ⚠️ 미담당 건수는 BE 응답에 없어 `summaries` 에서 DONE 제외·assignee null 로 계산한다.
 * ⚠️ 레벨 매핑: RELAXED → "여유"(light), NORMAL → "적당"(even), OVERLOADED → "많음"(heavy).
 * ⚠️ warnings 는 멤버 라인에 알림 아이콘을 띄워 "주의" 를 시각화한다.
 */
function TaskBalancer({
  workload,
  summaries,
  sprintName,
}: {
  workload: RoomWorkload | null;
  summaries: readonly TaskSummary[];
  sprintName: string | null;
}) {
  const view = useMemo(() => {
    if (!workload) return null;
    const warnBy = new Set(workload.warnings.map((w) => w.accountId));
    // 바 비율은 open 업무 수 기준 (score 가 가중치라 시각 비교에 덜 직관적).
    const max = Math.max(
      1,
      ...workload.members.map((m) => m.openTaskCount),
      unassignedCount(summaries),
    );
    const rows = workload.members.map((m) => ({
      accountId: m.accountId,
      name: m.displayName,
      count: m.openTaskCount,
      band: levelToBand(m.level),
      warned: warnBy.has(m.accountId),
      ratio: m.openTaskCount / max,
    }));
    const un = unassignedCount(summaries);
    return {
      rows,
      unassigned: { count: un, ratio: un / max },
    };
  }, [workload, summaries]);

  return (
    <aside
      aria-label="업무 밸런서"
      className="border-border-soft bg-surface flex h-fit flex-col gap-3 rounded-[var(--radius-card)] border px-4 py-4"
    >
      <header className="flex items-center justify-between">
        <h2 className="text-foreground inline-flex items-center gap-1.5 text-sm font-semibold">
          <Scale className="size-4" />
          업무 밸런서
        </h2>
        {sprintName && (
          <span className="text-muted-foreground text-[11px]">{sprintName}</span>
        )}
      </header>
      <p className="text-muted-foreground text-xs">
        팀원의 업무량을 확인해 담당자를 균형 있게 배정하세요.
      </p>
      {view === null ? (
        <p className="text-muted-foreground text-xs">
          밸런서 정보를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.
        </p>
      ) : (
      <ul className="flex flex-col gap-2.5">
        {view.rows.map((r) => (
          <li key={r.accountId} className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-foreground inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="bg-brand text-white flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                >
                  {r.name.slice(0, 1)}
                </span>
                {r.name}
                {r.warned && (
                  <span
                    role="img"
                    aria-label="업무 과다 주의"
                    title="업무가 과도하게 쏠려 있어요"
                    className="text-destructive text-[11px]"
                  >
                    ⚠
                  </span>
                )}
              </span>
              <span className="text-muted-foreground">
                {r.count} · {bandLabel(r.band)}
              </span>
            </div>
            <WorkloadBar ratio={r.ratio} band={r.band} />
          </li>
        ))}
        {view.unassigned.count > 0 && (
          <li className="flex flex-col gap-1 border-t border-border-soft pt-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="bg-muted text-muted-foreground flex size-5 shrink-0 items-center justify-center rounded-full"
                >
                  <User className="size-3" />
                </span>
                미담당
              </span>
              <span className="text-muted-foreground">
                {view.unassigned.count}건
              </span>
            </div>
            <WorkloadBar ratio={view.unassigned.ratio} band="light" />
          </li>
        )}
      </ul>
      )}
      <div className="border-border-soft bg-background mt-1 flex items-start gap-2 rounded-[var(--radius-control)] border px-3 py-2">
        <User aria-hidden="true" className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
        <div>
          <p className="text-foreground text-xs font-medium">담당자 추천</p>
          <p className="text-muted-foreground mt-0.5 text-[11px]">
            업무 밸런스를 바탕으로 한 담당자 자동 추천은 준비 중이에요.
          </p>
        </div>
      </div>
    </aside>
  );
}

function WorkloadBar({
  ratio,
  band,
}: {
  ratio: number;
  band: "heavy" | "even" | "light";
}) {
  const clamped = Math.max(0, Math.min(1, ratio));
  return (
    <div className="bg-muted relative h-1.5 w-full overflow-hidden rounded-full">
      <span
        className={cn(
          "absolute inset-y-0 left-0 rounded-full",
          band === "heavy" && "bg-danger",
          band === "even" && "bg-brand",
          band === "light" && "bg-success",
        )}
        style={{ width: `${Math.round(clamped * 100)}%` }}
      />
    </div>
  );
}

function bandLabel(band: "heavy" | "even" | "light"): string {
  if (band === "heavy") return "많음";
  if (band === "light") return "여유";
  return "적당";
}

/** BE WorkloadLevel → UI 밴드. OVERLOADED=heavy, NORMAL=even, RELAXED=light. */
function levelToBand(level: WorkloadLevel): "heavy" | "even" | "light" {
  if (level === "OVERLOADED") return "heavy";
  if (level === "RELAXED") return "light";
  return "even";
}

/** 담당자 없는 open 업무(DONE 제외) 수 — BE workload 응답에 포함되지 않아 Summary 로 계산. */
function unassignedCount(summaries: readonly TaskSummary[]): number {
  return summaries.filter((s) => s.status !== "DONE" && !s.assignee).length;
}

function statusDotClass(status: TaskStatus): string {
  switch (status) {
    case "TODO":
      return "bg-muted-foreground";
    case "IN_PROGRESS":
      return "bg-brand";
    case "REVIEW":
      return "bg-warning";
    case "DONE":
      return "bg-success";
  }
}

/**
 * Figma 디자인의 "6월 17일-6월 28일" 포맷으로 스프린트 기간을 만든다.
 * endsAt 이 없으면 시작일만.
 */
function formatSprintRange(startsAt: string, endsAt: string | null): string {
  const s = new Date(startsAt);
  const sLabel = `${s.getMonth() + 1}월 ${s.getDate()}일`;
  if (!endsAt) return sLabel;
  const e = new Date(endsAt);
  const eLabel = `${e.getMonth() + 1}월 ${e.getDate()}일`;
  return `${sLabel} - ${eLabel}`;
}

function TaskCard({
  summary,
  attachmentCount,
  unavailable = false,
  onClick,
}: {
  summary: TaskSummary;
  attachmentCount: number;
  unavailable?: boolean;
  onClick: () => void;
}) {
  const DoneIcon = summary.status === "DONE" ? CheckCircle2 : Circle;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={unavailable}
      title={unavailable ? "상세를 불러오지 못했어요 — 페이지를 새로고침 해 주세요" : undefined}
      className={cn(
        "border-border bg-surface flex w-full flex-col gap-2 rounded-[var(--radius-control)] border px-3 py-3 text-left transition-colors",
        unavailable ? "cursor-not-allowed opacity-60" : "hover:border-brand",
      )}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {unavailable && (
            <span className="bg-muted text-muted-foreground inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium">
              불러오기 실패
            </span>
          )}
          <span
            className={cn(
              "inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium",
              TASK_PRIORITY_CLASS[summary.priority],
            )}
          >
            {TASK_PRIORITY_LABEL[summary.priority]}
          </span>
          {summary.source.type !== "NONE" && (
            <span className="bg-background text-muted-foreground inline-flex items-center rounded-full border border-border px-1.5 py-0.5 text-[10px] font-medium">
              {summary.source.type === "CARD" ? "카드" : "투표"}
            </span>
          )}
          {summary.overdue && (
            <span className="bg-danger/10 text-danger inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium">
              지연
            </span>
          )}
        </div>
        {attachmentCount > 0 && (
          <span
            className="text-muted-foreground inline-flex items-center gap-0.5 text-[10px]"
            aria-label={`첨부 ${attachmentCount}개`}
          >
            <Paperclip className="size-3" />
            {attachmentCount}
          </span>
        )}
      </div>
      <p className="text-foreground inline-flex items-start gap-1.5 text-sm font-medium leading-snug">
        <DoneIcon
          aria-hidden="true"
          className={cn(
            "mt-0.5 size-3.5 shrink-0",
            summary.status === "DONE" ? "text-success" : "text-muted-foreground",
          )}
        />
        {summary.title}
      </p>
      <div className="text-muted-foreground flex items-center justify-between text-[11px]">
        <span className="inline-flex items-center gap-1">
          <User className="size-3" />
          {summary.assignee ? summary.assignee.displayName : "미담당"}
        </span>
        <span className="inline-flex items-center gap-1">
          <Calendar className="size-3" />
          {formatDDay(summary.dDay, summary.overdue)}
        </span>
      </div>
    </button>
  );
}
