"use client";

import { useState, useTransition } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Sprint } from "@/types/db";

import { closeSprintAction } from "../actions";

interface Props {
  roomId: number;
  sprint: Sprint;
  open: boolean;
  onOpenChange(open: boolean): void;
  /** 종료 성공 시 응답을 올려 보낸다 — 부모가 null 로 갈아끼워 "활성 없음" 상태로 전환. */
  onClosed(sprint: Sprint): void;
}

/**
 * 스프린트 종료 확인 — BE `POST /api/v1/rooms/{roomId}/sprints/{sprintId}/close`.
 *
 * ⚠️ 파괴적 작업 확인은 AlertDialog (CLAUDE.md "토스트 ❌ 파괴적 작업 확인 → AlertDialog").
 * ⚠️ 활성 스프린트가 사라지면 새 업무를 만들 때 스프린트에 소속되지 않는다. BE 가 해당
 *    흐름을 허용하는지는 명세에 따라 다르지만, 현재 BE 는 `TaskCreateRequest` 에서 활성
 *    스프린트가 없으면 `sprintId=null` 로 생성한다 (로직은 서비스 쪽에서 분기). UI 는
 *    사용자에게 영향을 알리기만 한다.
 */
export function SprintCloseDialog({
  roomId,
  sprint,
  open,
  onOpenChange,
  onClosed,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const handleOpenChange = (next: boolean) => {
    if (pending && !next) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const handleConfirm = () => {
    setError(null);
    startTransition(async () => {
      let result;
      try {
        result = await closeSprintAction({ roomId, sprintId: sprint.id });
      } catch (e) {
        console.error("SprintCloseDialog closeSprintAction rejected:", e);
        setError(
          "요청을 보내지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.",
        );
        return;
      }
      if (result.kind === "ok") {
        onClosed(result.sprint);
        onOpenChange(false);
        return;
      }
      setError(result.message);
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>스프린트를 종료할까요?</AlertDialogTitle>
          <AlertDialogDescription>
            <span className="text-foreground font-medium">{sprint.name}</span>{" "}
            스프린트를 마감합니다. 아직 완료되지 않은 업무는 이 스프린트에 그대로 남아요 —
            이어서 할 업무는 상세의 &lsquo;스프린트로 보내기&rsquo; 로 새 스프린트나 백로그로 옮길 수 있어요.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>취소</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={(e) => {
              // AlertDialogAction 은 기본적으로 닫히므로, 요청 중에는 닫힘 자체를 막아
              // 결과를 받고 수동으로 닫도록 한다. (성공·실패 모두 handleConfirm 이 처리)
              e.preventDefault();
              handleConfirm();
            }}
            disabled={pending}
            aria-busy={pending}
          >
            {pending ? "종료 중…" : "스프린트 종료"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
