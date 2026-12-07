"use client";

import { User } from "lucide-react";
import { useEffect, useId, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type {
  MemberRef,
  Sprint,
  TaskDetail,
  TaskPriority,
} from "@/types/db";

import { changeTaskSprintAction, createTaskAction } from "../actions";
import { TASK_PRIORITY_LABEL } from "../lib/labels";

interface Props {
  roomId: number;
  sourceCard?: { id: number; title: string; content: string };
  /** 담당자 셀렉터에 들어갈 활성 방 멤버 목록. 상위에서 선패치해 주입. */
  members: readonly MemberRef[];
  /**
   * 기본 담당자 (보통 "나"). BE 가 담당자 필수 (BE-3 가이드) 라 "미담당" 옵션은 제거,
   * null 로 들어오면 첫 멤버로 수렴.
   */
  defaultAssigneeAccountId: number | null;
  /**
   * 방의 활성 스프린트. 생성 다이얼로그에서 "어디로 들어가는지" 안내용.
   * null 이면 "활성 스프린트 없음 → 백로그로 저장" 안내.
   * ⚠️ BE 는 생성 시 sprintId 를 받지 않고 활성 스프린트(있으면) 로 자동 배정하므로
   *    선택이 아니라 **표시 전용**이다.
   */
  activeSprint: Sprint | null;
  /**
   * 현재 보드가 "백로그 뷰" 인지. true 면 생성 직후 `changeTaskSprint(null)` 로 자동 백로그
   * 이동 — 사용자가 "백로그" 탭에서 "+ 새 업무" 를 눌렀는데 활성 스프린트로 들어가 눈앞에서
   * 사라지는 혼선을 막는다.
   */
  targetBacklog?: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  /** 생성 성공 시 신규 상세를 부모에 올려 보낸다 — 상세 Sheet 자동 오픈용. */
  onCreated(task: TaskDetail): void;
}

type FieldErrors = Partial<Record<string, string>>;

const PRIORITIES: TaskPriority[] = ["LOW", "NORMAL", "HIGH"];
// ⚠️ BE 명세와 맞춤 (BE-3 가이드). FE 가 200/2000 으로 두면 입력은 통과했다가 BE 가 400.
const MAX_TITLE_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 1000;

/**
 * 새 업무 생성 다이얼로그 — Figma Make "새 업무 추가" 디자인 그대로.
 *
 * ⚠️ 입력 필드: 제목(필수) · 설명 · 담당자 · 우선순위 · 마감일. **상태 셀렉터는 제거**됐다
 *    — BE `TaskCreateRequest` 가 status 를 받지 않고 서버가 TODO 로 고정 생성하기 때문.
 *    사용자가 다른 칸을 원하면 생성 후 보드에서 드래그 또는 상세 Sheet 의 상태 변경으로.
 * ⚠️ 스프린트 선택도 **생략** — 명세 확정 전까지 서버가 활성 스프린트에 자동 소속.
 * ⚠️ 담당자는 `<select>` + "미담당" 특수 옵션(`UNASSIGNED_VALUE`) 으로 다룬다. 서버엔
 *    `null` 로 전송.
 * ⚠️ 투표 생성과 같은 패턴: throw 하지 않고 `CreateTaskResult.kind` 로 분기, Server
 *    Action 호출 자체 reject(네트워크 등) 는 try/catch 로 받아 상위 error boundary 로
 *    나가지 않게 함.
 */
export function TaskCreateDialog({
  roomId,
  sourceCard,
  members,
  defaultAssigneeAccountId,
  activeSprint,
  targetBacklog = false,
  open,
  onOpenChange,
  onCreated,
}: Props) {
  // ⚠️ BE 가 담당자 필수 (BE-3 가이드) 라 "미담당" 옵션 제거. 기본값 결정:
  //    1) 로그인 사용자가 방 멤버면 그 사용자
  //    2) 아니면 멤버 목록의 첫 번째 (없으면 null — 멤버 조회 실패)
  const safeDefaultAssignee =
    defaultAssigneeAccountId !== null &&
    members.some((m) => m.accountId === defaultAssigneeAccountId)
      ? defaultAssigneeAccountId
      : (members[0]?.accountId ?? null);

  const [title, setTitle] = useState(sourceCard?.title ?? "");
  const [description, setDescription] = useState(sourceCard?.content ?? "");
  const [priority, setPriority] = useState<TaskPriority>("NORMAL");
  const [assigneeAccountId, setAssigneeAccountId] = useState<number | null>(
    safeDefaultAssignee,
  );
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, startTransition] = useTransition();

  const titleInputId = useId();
  const descInputId = useId();
  const assigneeInputId = useId();
  const priorityInputId = useId();
  const dueInputId = useId();
  const sprintInputId = useId();

  const resetState = () => {
    setTitle(sourceCard?.title ?? "");
    setDescription(sourceCard?.content ?? "");
    setPriority("NORMAL");
    setAssigneeAccountId(safeDefaultAssignee);
    setDueDate("");
    setError(null);
    setFieldErrors({});
  };

  // Dialog 를 닫으면 상태 초기화. 투표 생성 다이얼로그와 같은 UX.
  useEffect(() => {
    if (!open) resetState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sourceCard?.title, sourceCard?.content]);

  // ⚠️ 제출 중에는 **모든 닫기 경로** 를 막아야 한다 (CodeRabbit). Dialog 의 기본 X·ESC·
  //    overlay 클릭으로 닫히면, 이전 요청의 성공 콜백이 새로 열린 Dialog 를 닫고 새 입력
  //    상태를 reset effect 가 지워 버린다. pending 중엔 close 요청을 그냥 무시한다.
  const handleOpenChange = (next: boolean) => {
    if (pending && !next) return;
    onOpenChange(next);
  };

  const canSubmit = !pending && title.trim().length > 0;

  const handleSubmit = () => {
    if (!canSubmit) return;
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      let result;
      try {
        result = await createTaskAction({
          roomId,
          sourceCardId: sourceCard?.id,
          title: title.trim(),
          description,
          priority,
          assigneeAccountId,
          dueDate: dueDate.length > 0 ? dueDate : null,
        });
      } catch (e) {
        console.error("TaskCreateDialog createTaskAction rejected:", e);
        setError(
          "요청을 보내지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.",
        );
        return;
      }
      if (result.kind === "ok") {
        // ⚠️ 백로그 뷰에서 만들어 놓고 눈앞에서 사라지는 걸 막기 위해 생성 직후 백로그로
        //    자동 이동(활성 스프린트가 있을 때만 의미). 이동이 실패해도 생성 자체는 성공이라
        //    상위에 넘기고 안내만 토스트 대신 안전하게 콘솔로 남긴다 — 사용자는 상세에서
        //    재시도 가능.
        let created = result.task;
        if (targetBacklog && activeSprint !== null) {
          try {
            const moved = await changeTaskSprintAction({
              roomId,
              taskId: created.taskId,
              sprintId: null,
            });
            if (moved.kind === "ok") created = moved.task;
          } catch (e) {
            console.error("TaskCreateDialog changeTaskSprintAction(backlog) failed:", e);
          }
        }
        onCreated(created);
        onOpenChange(false);
        return;
      }
      setError(result.message);
      setFieldErrors(result.fieldErrors ?? {});
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>새 업무 추가</DialogTitle>
          <DialogDescription>
            먼저 ‘할 일’ 로 만들어지고, 보드에서 다른 상태로 옮길 수 있어요.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {/* 제목 */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={titleInputId}>제목</Label>
            <Input
              id={titleInputId}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="업무 제목을 입력하세요."
              maxLength={MAX_TITLE_LENGTH}
              aria-invalid={fieldErrors.title ? true : undefined}
              aria-describedby={
                fieldErrors.title ? `${titleInputId}-error` : undefined
              }
            />
            {fieldErrors.title && (
              <FieldError id={`${titleInputId}-error`}>
                {fieldErrors.title}
              </FieldError>
            )}
          </div>

          {/* 설명 */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={descInputId}>설명</Label>
            <Textarea
              id={descInputId}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="무슨 기능이고 어떻게 해야할지 적어주세요."
              maxLength={MAX_DESCRIPTION_LENGTH}
              rows={4}
            />
          </div>

          {/* 담당자 */}
          <div className="grid grid-cols-1 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={assigneeInputId}>담당자</Label>
              <SelectNative
                id={assigneeInputId}
                value={assigneeAccountId === null ? "" : String(assigneeAccountId)}
                onChange={(v) =>
                  setAssigneeAccountId(v === "" ? null : Number(v))
                }
                aria-invalid={fieldErrors.assigneeAccountId ? true : undefined}
                aria-describedby={
                  fieldErrors.assigneeAccountId
                    ? `${assigneeInputId}-error`
                    : undefined
                }
              >
                {/* 멤버 조회 실패로 members=[] 일 때만 placeholder 노출. 정상 상태에선
                    기본값 (내 계정 or 첫 멤버) 이 state 에 들어가 있어 이 옵션이 보이지 않음. */}
                {assigneeAccountId === null && (
                  <option value="" disabled>담당자를 선택하세요</option>
                )}
                {members.map((m) => (
                  <option key={m.accountId} value={m.accountId}>
                    {m.displayName}
                  </option>
                ))}
              </SelectNative>
              {fieldErrors.assigneeAccountId && (
                <FieldError id={`${assigneeInputId}-error`}>
                  {fieldErrors.assigneeAccountId}
                </FieldError>
              )}
            </div>
          </div>

          {/* 우선순위 · 마감일 */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={priorityInputId}>우선순위</Label>
              <SelectNative
                id={priorityInputId}
                value={priority}
                onChange={(v) => setPriority(v as TaskPriority)}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {TASK_PRIORITY_LABEL[p]}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={dueInputId}>마감일</Label>
              <Input
                id={dueInputId}
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                aria-invalid={fieldErrors.dueDate ? true : undefined}
                aria-describedby={
                  fieldErrors.dueDate ? `${dueInputId}-error` : undefined
                }
              />
              {fieldErrors.dueDate && (
                <FieldError id={`${dueInputId}-error`}>
                  {fieldErrors.dueDate}
                </FieldError>
              )}
            </div>
          </div>

          {/* 스프린트 — 표시 전용 영역.
              ⚠️ BE 는 방당 활성 스프린트 1개만 허용(`SPRINT_ALREADY_IN_PROGRESS`) 하고,
                 업무 생성 시 그 스프린트에 **자동 배정** 한다 (TaskService.createTask).
                 FE 의 뷰에 맞춰 안내만 다르게 — 백로그 뷰에서 만든 건 생성 후 자동 백로그로
                 이동하므로 그 흐름을 명시해 사용자가 혼동하지 않게 한다. */}
          <div className="flex flex-col gap-1.5">
            <Label id={sprintInputId}>소속</Label>
            <div
              aria-labelledby={sprintInputId}
              className="border-border bg-muted/40 text-foreground flex h-9 items-center rounded-[var(--radius-control)] border px-3 text-sm"
            >
              {targetBacklog
                ? "백로그"
                : activeSprint
                  ? activeSprint.name
                  : "백로그 (활성 스프린트 없음)"}
            </div>
            <p className="text-muted-foreground text-xs">
              {targetBacklog
                ? "백로그에 저장돼요. 상세에서 활성 스프린트로 옮길 수 있어요."
                : activeSprint
                  ? "진행 중인 스프린트에 자동으로 포함됩니다."
                  : "활성 스프린트가 없어 백로그에 쌓여요. 새 스프린트를 시작하면 묶을 수 있어요."}
            </p>
          </div>

          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}

          {/* 안내 문구 — Figma Make 디자인에선 "업무량 기준 담당자 추천" 안내. 추천 로직은
              후속 작업이라 여기선 "담당자는 직접 선택할 수 있어요" 로 축약해 고지만 둔다. */}
          <p className="text-muted-foreground border-border bg-background flex items-start gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-xs">
            <User aria-hidden="true" className="size-3.5 shrink-0 mt-0.5" />
            <span>
              담당자는 직접 선택할 수 있어요. 생성 뒤 상세에서도 바꿀 수 있습니다.
            </span>
          </p>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            취소
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            aria-busy={pending}
          >
            {pending ? "추가하는 중…" : "추가하기"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FieldError({
  id,
  children,
}: {
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <p id={id} className="text-destructive text-xs">
      {children}
    </p>
  );
}

/**
 * 간단한 네이티브 `<select>` 래퍼 — shadcn 레포에 `Select` 가 아직 추가돼 있지 않아
 * 네이티브로 그리되 디자인 토큰에 맞춘다. 화살표는 브라우저 기본 UI.
 */
function SelectNative({
  id,
  value,
  onChange,
  children,
  disabled,
  ...rest
}: {
  id?: string;
  value: string;
  onChange(value: string): void;
  children: React.ReactNode;
  disabled?: boolean;
} & React.AriaAttributes) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      className="border-border bg-background focus:ring-ring h-9 rounded-[var(--radius-control)] border px-2 text-sm outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60"
      {...rest}
    >
      {children}
    </select>
  );
}
