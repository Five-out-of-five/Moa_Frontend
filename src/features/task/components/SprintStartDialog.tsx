"use client";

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
import type { Sprint } from "@/types/db";

import { startSprintAction } from "../actions";

interface Props {
  roomId: number;
  open: boolean;
  onOpenChange(open: boolean): void;
  /** 생성 성공 시 신규 스프린트를 부모에 올려 보낸다 — 헤더 뱃지 즉시 반영용. */
  onStarted(sprint: Sprint): void;
}

type FieldErrors = Partial<Record<string, string>>;

// ⚠️ BE `@Size(max=50)` — 공백 trim 뒤 50자 상한. UI 는 입력 즉시 상한을 넘지 않게
//    maxLength 로 한번 더 가둔다.
const MAX_NAME_LENGTH = 50;

/**
 * 스프린트 시작 다이얼로그 — BE `POST /api/v1/rooms/{roomId}/sprints` (`SprintStartRequest`).
 *
 * ⚠️ 방장(OWNER) 만 호출할 수 있다 — 서버가 재검증하므로 FE 는 **검증 실패를 UI 로 안내만**
 *    하면 되고 역할 체크를 중복 구현하지 않는다. (TaskBoardPageClient 에서 OWNER 만 버튼을
 *    노출하므로 비 OWNER 가 여기까지 도달하지 않음)
 * ⚠️ 활성 스프린트가 있으면 BE 가 409 `SPRINT_ALREADY_IN_PROGRESS` 로 거절. UI 는 안내만
 *    띄우고 Dialog 는 유지한다 (재시도 가능).
 * ⚠️ 종료일은 시작일 이상이어야 한다 (BE `SPRINT_PERIOD_INVALID`). zod 레벨에서 선검증.
 */
export function SprintStartDialog({ roomId, open, onOpenChange, onStarted }: Props) {
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(() => todayYmd());
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, startTransition] = useTransition();

  const nameInputId = useId();
  const startInputId = useId();
  const endInputId = useId();

  const resetState = () => {
    setName("");
    setStartDate(todayYmd());
    setEndDate("");
    setError(null);
    setFieldErrors({});
  };

  useEffect(() => {
    if (!open) resetState();
  }, [open]);

  const handleOpenChange = (next: boolean) => {
    if (pending && !next) return;
    onOpenChange(next);
  };

  const canSubmit =
    !pending &&
    name.trim().length > 0 &&
    startDate.length > 0 &&
    endDate.length > 0;

  const handleSubmit = () => {
    if (!canSubmit) return;
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      let result;
      try {
        result = await startSprintAction({
          roomId,
          name: name.trim(),
          startDate,
          endDate,
        });
      } catch (e) {
        console.error("SprintStartDialog startSprintAction rejected:", e);
        setError(
          "요청을 보내지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.",
        );
        return;
      }
      if (result.kind === "ok") {
        onStarted(result.sprint);
        onOpenChange(false);
        return;
      }
      setError(result.message);
      setFieldErrors(result.kind === "error" ? result.fieldErrors ?? {} : {});
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>새 스프린트 시작</DialogTitle>
          <DialogDescription>
            1~4주 단위로 업무를 묶어 집중할 기간을 만들어요. 종료하기 전까지 새
            업무는 이 스프린트에 자동으로 포함되고, 백로그에 쌓아 둔 업무는 상세에서
            이 스프린트로 옮겨 묶을 수 있어요.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={nameInputId}>스프린트 이름</Label>
            <Input
              id={nameInputId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 12월 1주차 · 알림 리팩터링"
              maxLength={MAX_NAME_LENGTH}
              aria-invalid={fieldErrors.name ? true : undefined}
              aria-describedby={
                fieldErrors.name ? `${nameInputId}-error` : undefined
              }
            />
            {fieldErrors.name && (
              <FieldError id={`${nameInputId}-error`}>
                {fieldErrors.name}
              </FieldError>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={startInputId}>시작일</Label>
              <Input
                id={startInputId}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                aria-invalid={fieldErrors.startDate ? true : undefined}
                aria-describedby={
                  fieldErrors.startDate ? `${startInputId}-error` : undefined
                }
              />
              {fieldErrors.startDate && (
                <FieldError id={`${startInputId}-error`}>
                  {fieldErrors.startDate}
                </FieldError>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={endInputId}>종료일</Label>
              <Input
                id={endInputId}
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                aria-invalid={fieldErrors.endDate ? true : undefined}
                aria-describedby={
                  fieldErrors.endDate ? `${endInputId}-error` : undefined
                }
              />
              {fieldErrors.endDate && (
                <FieldError id={`${endInputId}-error`}>
                  {fieldErrors.endDate}
                </FieldError>
              )}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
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
            {pending ? "시작하는 중…" : "스프린트 시작"}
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

/** 오늘 yyyy-MM-dd (로컬 타임존). 시작일 기본값 · 종료일 min 에 쓴다. */
function todayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
