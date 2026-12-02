"use client";

import { useRef, useState } from "react";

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
import { loadIdeaCardPreview } from "@/features/idea/discussion-actions";

export function IdeaCardPreviewDialog({ roomId, cardId, title, author, index }: {
  roomId: number;
  cardId: number;
  title: string;
  author: string;
  index: number;
}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof loadIdeaCardPreview>>>();
  const request = useRef(0);

  async function loadPreview() {
    const currentRequest = ++request.current;
    setResult(undefined);
    const next = await loadIdeaCardPreview(roomId, cardId).catch(() => ({
      error: "카드 내용을 불러오지 못했어요.",
    }));
    if (request.current === currentRequest) setResult(next);
  }

  return (
    <Dialog onOpenChange={(open) => {
      if (open) void loadPreview();
      else request.current++;
    }}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="hover:bg-secondary focus-visible:ring-ring rounded-control flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-1.5 py-1 text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
        >
          <span aria-hidden="true" className="text-muted-foreground text-xs tabular-nums">{String(index + 1).padStart(2, "0")}</span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-semibold" title={title}>{title}</span>
            <span className="text-muted-foreground block truncate text-xs">{author}</span>
          </span>
        </button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto]">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{result?.preview?.title ?? title}</DialogTitle>
          <DialogDescription>{author || "아이디어 카드"}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto text-sm">
          {!result ? <p role="status">카드 내용을 불러오는 중이에요.</p> : result.preview ? (
            <p className="wrap-anywhere whitespace-pre-wrap">{result.preview.content || "카드에 작성된 내용이 없어요."}</p>
          ) : (
            <div className="space-y-2">
              <p role="alert">{result.error}</p>
              <Button variant="outline" size="sm" onClick={() => void loadPreview()}>다시 시도</Button>
            </div>
          )}
        </div>
        <DialogFooter>
          <DialogClose asChild><Button variant="outline">닫기</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
