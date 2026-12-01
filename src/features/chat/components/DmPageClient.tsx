"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { discardChatFile, stageChatFile } from "../attachment-actions";
import { sendMessageAction } from "../message-actions";
import type { ChatMessage, DirectMessageThread } from "../types";
import { MessageComposer } from "./MessageComposer";
import { MessageList } from "./MessageList";

interface Props {
  thread: DirectMessageThread;
  initialMessages: readonly ChatMessage[];
  me: { accountId: number; displayName: string } | null;
}

/**
 * DM 메시지 페이지 — 채널과 같은 레이아웃이지만 헤더가 **상대방 아바타·접속 상태** 중심.
 *
 * ⚠️ DM 라우트는 방 밖(`/dms/[dmId]`) 이라 대시보드 복귀 링크 대상이 불분명. `ChatSidebar` 가
 *    쓰던 `/rooms/...` 패턴과 달라 여기선 "내 방 목록" 으로 돌아가는 링크로 뗀다.
 */
export function DmPageClient({ thread, initialMessages, me }: Props) {
  const [messages, setMessages] = useState<readonly ChatMessage[]>(initialMessages);
  const [, startTransition] = useTransition();

  // DM 도 BE 에선 roomId + channelId 로 전송한다. roomId 가 없는 DM (방 밖 글로벌 DM) 은
  // 현재 명세상 지원 안 됨 — 방어적으로 입력창 자체를 비활성 처리.
  const transportReady = me != null && thread.roomId != null;
  const disabledReason = me
    ? thread.roomId == null
      ? "이 대화는 방 밖에서 열려 있어 아직 메시지를 보낼 수 없어요."
      : undefined
    : "로그인 후 메시지를 보낼 수 있어요.";

  const markFailed = (clientMessageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.clientMessageId === clientMessageId ? { ...m, pending: false, failed: true } : m,
      ),
    );
  };

  const handleSend = (content: string, files: File[]) => {
    if (!transportReady || thread.roomId == null) return;
    const roomId = thread.roomId;
    const clientMessageId = crypto.randomUUID();
    const tempId = -Date.now();
    const displayContent =
      content || (files.length > 0 ? `[파일 ${files.length}개]` : "");
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        author: { accountId: me.accountId, displayName: me.displayName },
        createdAt: new Date().toISOString(),
        content: displayContent,
        pending: true,
        clientMessageId,
      },
    ]);
    startTransition(async () => {
      const uploadedFileIds: number[] = [];
      try {
        if (files.length > 0) {
          for (const file of files) {
            const fd = new FormData();
            fd.append("file", file);
            const res = await stageChatFile(roomId, fd);
            if ("fileId" in res && typeof res.fileId === "number") {
              uploadedFileIds.push(res.fileId);
            } else {
              await Promise.all(uploadedFileIds.map((id) => discardChatFile(roomId, id)));
              markFailed(clientMessageId);
              toast.error(res.error ?? "파일을 올리지 못했어요.");
              return;
            }
          }
        }
        const result = await sendMessageAction({
          roomId,
          channelId: thread.id,
          content: content || undefined,
          fileIds: uploadedFileIds.length > 0 ? uploadedFileIds : undefined,
          clientMessageId,
        });
        if (result.kind === "ok") {
          setMessages((prev) =>
            prev.map((m) =>
              m.clientMessageId === clientMessageId
                ? { ...result.message, pending: false }
                : m,
            ),
          );
          return;
        }
        await Promise.all(uploadedFileIds.map((id) => discardChatFile(roomId, id)));
        markFailed(clientMessageId);
        toast.error(result.message);
      } catch (error) {
        console.error("DmPageClient send pipeline rejected:", error);
        await Promise.all(uploadedFileIds.map((id) => discardChatFile(roomId, id)));
        markFailed(clientMessageId);
        toast.error("메시지를 보내지 못했어요. 연결 상태를 확인해 주세요.");
      }
    });
  };

  return (
    <div className="-mx-6 -my-6 flex h-[calc(100dvh-var(--header-height))] flex-col">
      <header className="border-border-soft bg-surface flex items-center justify-between gap-3 border-b px-6 py-3">
        <div className="min-w-0 flex items-center gap-2.5">
          <DmAvatar name={thread.displayName} online={thread.online} />
          <div className="min-w-0">
            <h1 className="text-foreground truncate text-base font-semibold">
              {thread.displayName}
            </h1>
            <p className="text-muted-foreground truncate text-xs">
              {thread.online ? "접속 중" : "오프라인"}
            </p>
          </div>
        </div>
        <Button type="button" variant="ghost" size="sm" asChild>
          <Link href="/rooms" className="inline-flex items-center gap-1">
            <ArrowLeft className="size-4" />내 방 목록
          </Link>
        </Button>
      </header>

      <MessageList
        messages={messages}
        emptyState={<EmptyDmHero name={thread.displayName} />}
      />

      <div className="border-border-soft bg-background border-t px-6 py-3">
        <MessageComposer
          placeholder={`${thread.displayName} 님에게 메시지 보내기`}
          disabledReason={disabledReason}
          onSend={handleSend}
        />
      </div>
    </div>
  );
}

function DmAvatar({ name, online }: { name: string; online: boolean }) {
  const initial = name.slice(0, 1);
  return (
    <span className="relative inline-flex">
      <span
        aria-hidden="true"
        className="bg-brand text-sm font-semibold text-white flex size-9 items-center justify-center rounded-[var(--radius-control)]"
      >
        {initial}
      </span>
      <span
        aria-label={online ? "접속 중" : "오프라인"}
        className={cn(
          "border-surface absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2",
          online ? "bg-success" : "bg-muted",
        )}
      />
    </span>
  );
}

function EmptyDmHero({ name }: { name: string }) {
  return (
    <div className="text-center">
      <span className="bg-secondary text-brand mx-auto mb-3 inline-flex size-12 items-center justify-center rounded-full text-base font-semibold">
        {name.slice(0, 1)}
      </span>
      <h2 className="text-foreground text-lg font-semibold">{name} 님과의 메시지</h2>
      <p className="text-muted-foreground mt-1 text-sm">
        둘이서 주고받는 메시지는 상대방과 나만 볼 수 있어요.
      </p>
    </div>
  );
}

// 포맷 로직은 MessageList 가 `../lib/time` 에서 가져와 mount 전·후 UTC↔로컬 전환까지 처리.
