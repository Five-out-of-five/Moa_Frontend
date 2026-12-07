"use client";

import { Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { DashboardSnapshot } from "@/features/widget/live-types";
import { WIDGET_TITLES } from "@/features/widget/widget-info";
import type { RoomWidget } from "@/types/db";

import { AiSkeleton } from "./AiSkeleton";
import { applyAiLayout, recommendLayout, undoAiLayout } from "./layout-actions";
import type { LayoutProposal } from "./types";

/**
 * 인공지능 레이아웃 추천 다이얼로그.
 *
 * ⚠️ pending 을 두 상태로 분리한다 (#277).
 *    - recommendPending: AI 추천 응답 대기 — X/ESC/[취소] 로 닫을 수 있다. 결과만 버려지고
 *      BE 저장은 없는 호출이라 즉시 종료해도 데이터 정합성 영향 없음.
 *    - savePending: [적용하기]·[되돌리기] 같은 **실제 저장** 중 — 지금처럼 모달·버튼 잠금 유지.
 *      모든 멤버의 대시보드 배치가 바뀌는 작업이라 중간 취소가 위험하다.
 *    늦게 도착한 추천 응답은 seq 로 무시한다.
 */
export function LayoutRecommendation({ roomId, revision, widgets, onChanged }: {
  roomId: number; revision: number; widgets: RoomWidget[]; onChanged: (snapshot: DashboardSnapshot) => void;
}) {
  const [open, setOpen] = useState(false);
  const [purpose, setPurpose] = useState("");
  const [proposal, setProposal] = useState<LayoutProposal | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState("");
  const [undoRevision, setUndoRevision] = useState<number | null>(null);
  const [recommendPending, setRecommendPending] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const recommendSeq = useRef(0);
  const removed = proposal ? widgets.filter(({ widgetType }) => !proposal.widgets.some((item) => item.widgetType === widgetType)) : [];

  function cancelRecommend() {
    recommendSeq.current += 1;
    setRecommendPending(false);
    setError("");
  }

  function closeDialog() {
    cancelRecommend();
    setOpen(false);
    setProposal(null);
    setPurpose("");
  }

  async function runSave(action: () => Promise<void>) {
    if (savePending) return;
    setSavePending(true);
    try {
      await action();
    } catch {
      toast.error("요청을 처리하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setSavePending(false);
    }
  }

  function requestRecommend(purposeText: string) {
    if (recommendPending || savePending) return;
    const seq = ++recommendSeq.current;
    setError("");
    setRecommendPending(true);
    void (async () => {
      try {
        const result = await recommendLayout(roomId, purposeText);
        if (recommendSeq.current !== seq) return;
        if (result.ok) setProposal(result.data);
        else setError(result.error);
      } catch {
        if (recommendSeq.current === seq) toast.error("요청을 처리하지 못했어요. 다시 시도해 주세요.");
      } finally {
        if (recommendSeq.current === seq) setRecommendPending(false);
      }
    })();
  }

  return <>
    <Dialog open={open} onOpenChange={(value) => {
      // 추천 대기 중에도 닫기 허용. 저장(적용) 중에는 막는다.
      if (savePending) return;
      if (!value) closeDialog();
      else setOpen(true);
    }}>
      <DialogTrigger asChild><Button size="sm"><Sparkles aria-hidden="true" />인공지능 레이아웃 추천</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>인공지능 레이아웃 추천</DialogTitle><DialogDescription>팀 상황이나 대시보드 사용 목적을 알려주세요.</DialogDescription></DialogHeader>
        {!proposal && !recommendPending && <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          requestRecommend(purpose);
        }}>
          <Textarea aria-label="대시보드 사용 목적" maxLength={200} value={purpose} onChange={(event) => setPurpose(event.target.value)} placeholder="예: 업무 진행 상황을 먼저 보고 싶어요." />
          <Button disabled={!purpose.trim()}>추천받기</Button>
        </form>}
        {recommendPending && <div className="space-y-4">
          <AiSkeleton />
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={closeDialog}>취소</Button>
          </div>
        </div>}
        {proposal && <div className="space-y-4">
          <div aria-label="추천 배치 미리보기" className="bg-muted grid grid-cols-12 gap-1 rounded p-2" style={{ gridAutoRows: "15px" }}>
            {proposal.widgets.map((widget) => <div key={widget.widgetType} className="border-border bg-card text-primary overflow-hidden rounded border p-1 text-xs"
              style={{ gridColumn: `${widget.x + 1} / span ${widget.w}`, gridRow: `${widget.y + 1} / span ${widget.h}` }}>{WIDGET_TITLES[widget.widgetType]}</div>)}
          </div>
          <p className="text-sm">{proposal.reason}</p>
          <AlertDialog open={confirmOpen} onOpenChange={(value) => { if (!savePending) setConfirmOpen(value); }}>
            <AlertDialogTrigger asChild><Button disabled={savePending}>이 레이아웃 적용</Button></AlertDialogTrigger>
            <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>방 전체에 적용할까요?</AlertDialogTitle><AlertDialogDescription>
              모든 멤버의 대시보드 배치가 변경됩니다.
              {removed.length > 0 && <> 대시보드에서 빠지는 위젯은 {removed.map(({ widgetType }) => WIDGET_TITLES[widgetType]).join(", ")}입니다. 위젯 데이터는 유지됩니다.</>}
            </AlertDialogDescription></AlertDialogHeader>
              <AlertDialogFooter><AlertDialogCancel disabled={savePending}>취소</AlertDialogCancel>
                <Button disabled={savePending} onClick={() => runSave(async () => {
                  const result = await applyAiLayout(roomId, proposal.widgets, proposal.mockId).finally(() => setConfirmOpen(false));
                  if (!result.ok) { setProposal(null); toast.error(result.error); }
                  else {
                    onChanged(result.data);
                    setProposal(null);
                    setOpen(false);
                    setPurpose("");
                    setUndoRevision(result.data.revision);
                    toast.success("추천 배치를 적용했어요.");
                  }
                })}>적용하기</Button></AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button variant="outline" className="ml-2" disabled={savePending} onClick={closeDialog}>나중에</Button>
        </div>}
        {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      </DialogContent>
    </Dialog>
    {undoRevision === revision && <Button variant="outline" size="sm" disabled={savePending} onClick={() => runSave(async () => {
      const result = await undoAiLayout(roomId);
      if (result.ok) {
        onChanged(result.data);
        setUndoRevision(null);
        toast.success("이전 배치로 되돌렸어요.");
      } else {
        if (result.code === "DASHBOARD_UNDO_NOT_AVAILABLE") setUndoRevision(null);
        toast.error(result.error);
      }
    })}>배치 되돌리기</Button>}
  </>;
}
