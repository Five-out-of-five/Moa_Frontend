"use client";

import { ArrowLeft, Hash, Lock, Users } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { discardChatFile, stageChatFile } from "../attachment-actions";
import { sendMessageAction } from "../message-actions";
import type { ChatChannel, ChatMessage } from "../types";
import { MessageComposer } from "./MessageComposer";
import { MessageList } from "./MessageList";

interface Props {
  channel: ChatChannel;
  initialMessages: readonly ChatMessage[];
  /** 로그인 사용자 — 낙관적 전송 시 작성자 이름으로 쓴다. null 이면 입력창 비활성. */
  me: { accountId: number; displayName: string } | null;
}

/**
 * 채널 메시지 페이지 — 헤더 + 메시지 리스트 + 입력창 수직 레이아웃.
 *
 * ⚠️ 전송 흐름:
 *   1. `clientMessageId` 발급 (crypto.randomUUID) — BE 가 echo 해 주는 idempotency 키.
 *   2. 낙관적 추가 (`pending: true`) — 즉시 리스트에 그려 체감 지연을 없앤다.
 *   3. `sendMessageAction` REST 호출.
 *   4. 성공 → 같은 `clientMessageId` 의 임시 메시지를 서버 응답으로 교체 (real id · timestamp 반영).
 *   5. 실패 → `pending: false, failed: true` 로 바꾸고 toast. 재시도 UI 는 후속 PR.
 *
 *   WS 수신(`MESSAGE_CREATED`) 으로 중복 들어와도 `clientMessageId` 로 교체되므로 안전.
 * ⚠️ 쉘 레이아웃의 `<main>` 기본 패딩(px-6 py-6) 때문에 메시지 영역이 좁아 보이지 않도록
 *    컨테이너는 `-mx-6 -my-6` 로 음수 마진을 쓰고 자체 패딩을 가진다.
 */
export function ChannelPageClient({ channel, initialMessages, me }: Props) {
  const [messages, setMessages] = useState<readonly ChatMessage[]>(initialMessages);
  const [, startTransition] = useTransition();

  const markFailed = (clientMessageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.clientMessageId === clientMessageId ? { ...m, pending: false, failed: true } : m,
      ),
    );
  };

  const handleSend = (content: string, files: File[]) => {
    if (!me) return;
    const clientMessageId = crypto.randomUUID();
    // ⚠️ 음수 id — 서버에서 받은 real id 와 충돌하지 않도록 로컬 임시 id 는 음수로.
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
        // 1) 첨부가 있으면 먼저 업로드 → fileIds 수집. 하나라도 실패하면 이미 올라간 파일은
        //    discardChatFile 로 cleanup (BE 에 orphan 남지 않게).
        if (files.length > 0) {
          for (const file of files) {
            const fd = new FormData();
            fd.append("file", file);
            const res = await stageChatFile(channel.roomId, fd);
            if ("fileId" in res && typeof res.fileId === "number") {
              uploadedFileIds.push(res.fileId);
            } else {
              await Promise.all(uploadedFileIds.map((id) => discardChatFile(channel.roomId, id)));
              markFailed(clientMessageId);
              toast.error(res.error ?? "파일을 올리지 못했어요.");
              return;
            }
          }
        }

        // 2) 메시지 전송 — content 없이 파일만 보내는 케이스도 허용 (BE 가 둘 중 하나는 필수로 검사).
        const result = await sendMessageAction({
          roomId: channel.roomId,
          channelId: channel.id,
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
        // 메시지 전송 실패: 올려 둔 파일은 polluting 되지 않게 cleanup.
        await Promise.all(uploadedFileIds.map((id) => discardChatFile(channel.roomId, id)));
        markFailed(clientMessageId);
        toast.error(result.message);
      } catch (error) {
        console.error("ChannelPageClient send pipeline rejected:", error);
        await Promise.all(uploadedFileIds.map((id) => discardChatFile(channel.roomId, id)));
        markFailed(clientMessageId);
        toast.error("메시지를 보내지 못했어요. 연결 상태를 확인해 주세요.");
      }
    });
  };

  const KindIcon = channel.kind === "PRIVATE" ? Lock : Hash;

  return (
    <div className="-mx-6 -my-6 flex h-[calc(100dvh-var(--header-height))] flex-col">
      <header className="border-border-soft bg-surface flex items-center justify-between gap-3 border-b px-6 py-3">
        <div className="min-w-0 flex items-center gap-2.5">
          <KindIcon
            aria-hidden="true"
            className="text-muted-foreground size-4 shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-foreground truncate text-base font-semibold">
              {channel.name}
            </h1>
            {channel.topic && (
              <p className="text-muted-foreground truncate text-xs">
                {channel.topic}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {typeof channel.memberCount === "number" && (
            <span
              className="bg-background text-muted-foreground border-border inline-flex items-center gap-1 rounded-[var(--radius-control)] border px-2 py-1 text-xs"
              aria-label={`멤버 ${channel.memberCount}명`}
            >
              <Users className="size-3.5" />
              {channel.memberCount}
            </span>
          )}
          <Button type="button" variant="ghost" size="sm" asChild>
            <Link
              href={`/rooms/${channel.roomId}`}
              className="inline-flex items-center gap-1"
            >
              <ArrowLeft className="size-4" />
              대시보드로 돌아가기
            </Link>
          </Button>
        </div>
      </header>

      <MessageList
        roomId={channel.roomId}
        viewerId={me?.accountId}
        messages={messages}
        emptyState={
          <EmptyChannelHero
            name={channel.name}
            kind={channel.kind}
            topic={channel.topic}
          />
        }
      />

      <div className="border-border-soft bg-background border-t px-6 py-3">
        <MessageComposer
          toneTarget={{ kind: "CHAT", roomId: channel.roomId, channelId: channel.id }}
          placeholder={`${channel.name} 채널에 메시지 보내기`}
          disabledReason={me ? undefined : "로그인 후 메시지를 보낼 수 있어요."}
          onSend={handleSend}
        />
      </div>
    </div>
  );
}

/** 메시지가 하나도 없는 채널의 Hero — Figma Make 디자인의 중앙 안내 블록 톤. */
function EmptyChannelHero({
  name,
  kind,
  topic,
}: {
  name: string;
  kind: ChatChannel["kind"];
  topic?: string;
}) {
  const Icon = kind === "PRIVATE" ? Lock : Hash;
  return (
    <div className="text-center">
      <span className="bg-secondary text-brand mx-auto mb-3 inline-flex size-12 items-center justify-center rounded-full">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <h2 className="text-foreground text-lg font-semibold">{name}</h2>
      {topic ? (
        <p className="text-muted-foreground mt-1 text-sm">{topic}</p>
      ) : (
        <p className="text-muted-foreground mt-1 text-sm">
          {kind === "PRIVATE"
            ? "초대된 멤버만 볼 수 있는 비공개 채널입니다."
            : "방 안 누구나 참여할 수 있는 공개 채널입니다."}
        </p>
      )}
      <p className="text-muted-foreground mt-3 text-xs">
        이 채널의 첫 메시지를 남겨 보세요.
      </p>
    </div>
  );
}

// formatTime / formatDateDivider 는 `../lib/time` 으로 옮겨 MessageList 가 내부에서 쓴다.
// mount 전후로 UTC ↔ 로컬 TZ 를 전환해야 해서 MessageList 가 자체적으로 소유하는 편이 깔끔.
