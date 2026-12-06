"use client";

import { BarChart3, Check, ClipboardList, Lightbulb, Scale, Settings2, Smile, Vote, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { WidgetType } from "@/types/db";

import { changeWidgetTypesAction } from "./actions";
import type { DashboardSnapshot } from "./live-types";
import { WIDGET_TITLES } from "./widget-info";

const WIDGET_OPTIONS = [
  { type: "MOOD", icon: Smile, description: "팀의 오늘 상태와 기분" },
  { type: "IDEA_BOARD", icon: Lightbulb, description: "팀의 아이디어와 회고" },
  { type: "TASK_BOARD", icon: ClipboardList, description: "스프린트 업무와 진행 상태" },
  { type: "CATCHUP_BRIEFING", icon: ClipboardList, description: "놓친 업무와 팀 소식" },
  { type: "VOTE", icon: Vote, description: "진행 중인 투표와 참여 현황" },
  { type: "MEDIATION", icon: Scale, description: "대립하는 의견과 절충안" },
  { type: "PROGRESS", icon: BarChart3, description: "스프린트 업무 진행률" },
] as const satisfies { type: WidgetType; icon: typeof Smile; description: string }[];

export function AddWidgetDialog({
  roomId,
  placed,
  disabled,
  onChanged,
}: {
  roomId: number;
  placed: ReadonlySet<WidgetType>;
  disabled?: boolean;
  onChanged: (snapshot: DashboardSnapshot) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [changes, setChanges] = useState(new Map<WidgetType, boolean>());
  const [isConfirming, setIsConfirming] = useState(false);
  const [isPending, setIsPending] = useState(false);
  // 관리 창이 열려 있어도 건드리지 않은 항목에는 다른 멤버의 배치 변경을 반영한다.
  const checked = new Set(WIDGET_OPTIONS.map(({ type }) => type).filter((type) => changes.get(type) ?? placed.has(type)));
  const added = [...checked].filter((type) => !placed.has(type));
  const removed = [...placed].filter((type) => !checked.has(type));
  const hasChanges = added.length > 0 || removed.length > 0;
  const canSubmit = checked.size > 0 && hasChanges && !isPending && !disabled;

  function changeOpen(open: boolean) {
    if (isPending || isConfirming) return;
    setChanges(new Map());
    setIsOpen(open);
  }

  function setChecked(type: WidgetType, isChecked: boolean) {
    setChanges((current) => {
      const next = new Map(current);
      if (isChecked === placed.has(type)) next.delete(type);
      else next.set(type, isChecked);
      return next;
    });
  }

  async function save() {
    if (!canSubmit) return;
    setIsPending(true);
    try {
      const result = await changeWidgetTypesAction(roomId, { add: added, remove: removed });
      if (result.snapshot) onChanged(result.snapshot);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setIsOpen(false);
      setChanges(new Map());
      toast.success("위젯 구성을 저장했어요.");
    } catch {
      toast.error("위젯 구성을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled}>
          <Settings2 aria-hidden="true" />위젯 관리
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-sm">
        <DialogHeader className="relative px-4 pt-4 pb-3 pr-12 text-left">
          <DialogTitle>위젯 관리</DialogTitle>
          <DialogDescription>대시보드에 표시할 위젯을 선택하세요.</DialogDescription>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className="absolute top-2 right-2" aria-label="닫기" disabled={isPending}>
              <X aria-hidden="true" />
            </Button>
          </DialogClose>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSubmit) return;
            if (removed.length > 0) setIsConfirming(true);
            else void save();
          }}
        >
          <fieldset disabled={isPending} className="min-h-0 space-y-1.5 overflow-auto px-4 pb-3">
            <legend className="sr-only">대시보드에 표시할 위젯</legend>
            {WIDGET_OPTIONS.map(({ type, icon: Icon, description }) => {
              const isSelected = checked.has(type);
              return (
                <label
                  key={type}
                  className={`rounded-control flex items-center gap-2 border p-2.5 focus-within:ring-2 focus-within:ring-ring ${
                    isSelected ? "border-primary bg-secondary cursor-pointer" : "border-border hover:bg-muted cursor-pointer"
                  }`}
                >
                  <input
                    className="sr-only"
                    type="checkbox"
                    name="widgetTypes"
                    value={type}
                    checked={isSelected}
                    onChange={(event) => setChecked(type, event.currentTarget.checked)}
                  />
                  <span className="bg-secondary text-secondary-foreground rounded-control grid size-8 shrink-0 place-items-center">
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{WIDGET_TITLES[type]}</span>
                    <span className="text-muted-foreground block text-xs">{description}</span>
                  </span>
                  <span aria-hidden="true" className={`grid size-4 shrink-0 place-items-center rounded border ${
                    isSelected ? "bg-primary text-primary-foreground border-primary" : "border-border"
                  }`}>
                    {isSelected && <Check className="size-3" />}
                  </span>
                </label>
              );
            })}
          </fieldset>
          {checked.size === 0 && (
            <p role="status" className="text-destructive px-4 pb-3 text-xs">표시할 위젯을 1개 이상 선택해 주세요.</p>
          )}
          <DialogFooter className="bg-muted/50 border-border border-t px-4 py-3">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={isPending}>취소</Button>
            </DialogClose>
            <Button type="submit" disabled={!canSubmit}>
              {isPending ? "저장 중…" : "저장"}
            </Button>
          </DialogFooter>
        </form>
        <AlertDialog open={isConfirming} onOpenChange={setIsConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>위젯 구성을 저장할까요?</AlertDialogTitle>
              <AlertDialogDescription>
                {removed.length > 0
                  ? `${removed.map((type) => WIDGET_TITLES[type]).join(", ")} 위젯이 팀 대시보드에서 빠져요. 데이터는 그대로 남아요.`
                  : "다른 멤버가 배치를 변경했어요. 현재 위젯 구성으로 저장해요."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>취소</AlertDialogCancel>
              <AlertDialogAction disabled={!canSubmit} onClick={() => void save()}>저장하기</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
