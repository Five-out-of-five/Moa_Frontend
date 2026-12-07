"use client";

import { ArrowLeft, Hash, Lock, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useRoomRealtime } from "@/features/realtime/RoomRealtimeProvider";
import type { components } from "@/types/api";

import { mapMessage } from "../lib/message";
import { sendMessageAction } from "../message-actions";
import type { ChatChannel, ChatMessage } from "../types";
import { ChannelMembersDialog } from "./ChannelMembersDialog";
import { MessageComposer } from "./MessageComposer";
import { MessageList } from "./MessageList";

type MessageResponse = components["schemas"]["MessageResponse"];

interface Props {
  channel: ChatChannel;
  initialMessages: readonly ChatMessage[];
  /** 로그인 사용자 — 낙관적 전송 시 작성자 이름으로 쓴다. null 이면 입력창 비활성. */
  me: { accountId: number; displayName: string } | null;
  /**
   * 현재 사용자가 이 방의 OWNER 인지. 채널 멤버 관리(초대·내보내기) 권한 체크에 쓴다.
   * 명세 — 초대·내보내기는 "채널 생성자" 또는 "방장" 만.
   */
  isRoomOwner: boolean;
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
export function ChannelPageClient({ channel, initialMessages, me, isRoomOwner }: Props) {
  const router = useRouter();
  const realtime = useRoomRealtime();
  const [messages, setMessages] = useState<readonly ChatMessage[]>(initialMessages);
  // 헤더 뱃지의 "멤버 N" 은 Server 에서 선패치됐지만, 채널 참여자 변동 이벤트를 받으면 바로
  // 갱신해야 사용자가 새로고침 없이도 숫자 변동을 본다. channel 이 바뀌면(채널 이동) 초기값으로 리셋.
  const [memberCount, setMemberCount] = useState<number | null>(
    channel.memberCount ?? null,
  );
  // 현재 "입력 중" 인 다른 사용자 목록. key = accountId. 마지막 수신 시각을 함께 보관해
  // 일정 시간 미수신 시 자동 소거 (publisher 가 떠나거나 네트워크 손실에 대비).
  const [typingUsers, setTypingUsers] = useState<
    Record<number, { displayName: string; receivedAt: number }>
  >({});
  useEffect(() => {
    setMemberCount(channel.memberCount ?? null);
    setMessages(initialMessages);
    setTypingUsers({});
  }, [channel.id, channel.memberCount, initialMessages]);

  const [, startTransition] = useTransition();

  // ⚠️ `/topic/channels/{channelId}` 는 메시지·채널·참여자 이벤트가 **같이** 온다.
  //    `type` 으로 분기하고, `payload` 는 이벤트별로 shape 가 달라 switch 안에서 검증 후 사용한다.
  //    매 핸들러에서 `channel.roomId` 와 `channel.id` 는 변하지 않으므로 deps 간소.
  useEffect(() => {
    if (!realtime) return;
    const unsubscribe = realtime.listenChannel(channel.id, (event) => {
      switch (event.type) {
        case "MESSAGE_CREATED": {
          const response = event.payload as MessageResponse;
          const incoming = mapMessage(response);
          setMessages((prev) => {
            // 내가 낙관적으로 추가한 메시지가 WS echo 로 돌아오면 clientMessageId 로 매칭해 교체.
            // REST 응답이 먼저 와서 이미 교체된 경우도 같은 로직이 중복 추가를 막는다.
            if (incoming.clientMessageId) {
              const idx = prev.findIndex(
                (m) => m.clientMessageId === incoming.clientMessageId,
              );
              if (idx >= 0) {
                const next = prev.slice();
                next[idx] = { ...incoming, pending: false };
                return next;
              }
            }
            // 이미 같은 id 로 들어온 적이 있으면 skip — 재연결로 재구독할 때 중복 방어.
            if (prev.some((m) => m.id === incoming.id && m.id > 0)) return prev;
            return [...prev, incoming];
          });
          return;
        }
        case "MESSAGE_UPDATED": {
          const response = event.payload as MessageResponse;
          const updated = mapMessage(response);
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...m, ...updated, pending: false } : m)),
          );
          return;
        }
        case "MESSAGE_DELETED": {
          const response = event.payload as MessageResponse;
          const deleted = mapMessage(response);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === deleted.id
                ? { ...m, ...deleted, deleted: true, pending: false }
                : m,
            ),
          );
          return;
        }
        case "CHANNEL_UPDATED": {
          // 이름·주제·공개 여부 변경 — 사이드바와 헤더 라벨까지 함께 갱신해야 해서 route refresh.
          router.refresh();
          return;
        }
        case "CHANNEL_DELETED": {
          // 다른 참여자가 채널을 삭제. 지금 화면은 더 이상 유효하지 않으니 안내 후 방 대시보드로.
          toast.info(`${channel.name} 채널이 삭제되었어요.`);
          router.push(`/workspaces/${channel.roomId}`);
          return;
        }
        case "MEMBER_JOINED":
        case "MEMBER_INVITED": {
          // BE 가 /members 목록에 INVITED 도 포함해 세므로 count 는 둘 다 +1.
          setMemberCount((prev) => (prev ?? 0) + 1);
          return;
        }
        case "MEMBER_LEFT": {
          setMemberCount((prev) =>
            prev === null ? null : Math.max(0, prev - 1),
          );
          // 내가 나간 당사자(혹은 강퇴) 이면 이 화면도 유효하지 않다. 서버가 이 이벤트를 먼저 보낸 뒤
          // 내 채널 구독을 끊으므로 안전하게 방 대시보드로 보낸다.
          const payload = event.payload as { accountId?: number; reason?: string };
          if (
            me !== null &&
            typeof payload.accountId === "number" &&
            payload.accountId === me.accountId
          ) {
            if (payload.reason === "KICKED") {
              toast.info(`${channel.name} 채널에서 내보내졌어요.`);
            }
            router.push(`/workspaces/${channel.roomId}`);
          }
          return;
        }
      }
    });
    return unsubscribe;
  }, [channel.id, channel.name, channel.roomId, me, realtime, router]);

  // 타이핑 수신 — 같은 채널에 "입력 중" 이벤트가 오면 state 에 넣고, TYPING_STALE_MS 동안
  // 리프레시가 없으면 소거. publisher 쪽(2s refresh + 3s idle)과 맞춰 4s 로 둔다.
  const typingSweepRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!realtime || !me) return;
    const TYPING_STALE_MS = 4_000;
    const unsubscribe = realtime.listenChannelTyping(channel.id, (event) => {
      if (event.accountId === me.accountId) return;
      setTypingUsers((prev) => {
        if (!event.typing) {
          if (!(event.accountId in prev)) return prev;
          const next = { ...prev };
          delete next[event.accountId];
          return next;
        }
        return {
          ...prev,
          [event.accountId]: {
            displayName: event.displayName ?? "누군가",
            receivedAt: Date.now(),
          },
        };
      });
    });
    typingSweepRef.current = setInterval(() => {
      setTypingUsers((prev) => {
        const now = Date.now();
        let changed = false;
        const next: typeof prev = {};
        for (const [key, value] of Object.entries(prev)) {
          if (now - value.receivedAt < TYPING_STALE_MS) {
            next[Number(key)] = value;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1_000);
    return () => {
      unsubscribe();
      if (typingSweepRef.current) {
        clearInterval(typingSweepRef.current);
        typingSweepRef.current = null;
      }
    };
  }, [channel.id, me, realtime]);

  const typingLabel = useMemo(() => {
    const names = Object.values(typingUsers).map((u) => u.displayName);
    if (!names.length) return null;
    if (names.length === 1) return `${names[0]}님이 입력 중`;
    if (names.length === 2) return `${names[0]}님과 ${names[1]}님이 입력 중`;
    return `${names[0]}님 외 ${names.length - 1}명이 입력 중`;
  }, [typingUsers]);

  const handleSend = (content: string) => {
    if (!me) return;
    const clientMessageId = crypto.randomUUID();
    // ⚠️ 음수 id — 서버에서 받은 real id 와 충돌하지 않도록 로컬 임시 id 는 음수로.
    const tempId = -Date.now();
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        author: { accountId: me.accountId, displayName: me.displayName },
        createdAt: new Date().toISOString(),
        content,
        pending: true,
        clientMessageId,
      },
    ]);

    startTransition(async () => {
      try {
        const result = await sendMessageAction({
          roomId: channel.roomId,
          channelId: channel.id,
          content,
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
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId
              ? { ...m, pending: false, failed: true }
              : m,
          ),
        );
        toast.error(result.message);
      } catch (error) {
        console.error("ChannelPageClient sendMessageAction rejected:", error);
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId
              ? { ...m, pending: false, failed: true }
              : m,
          ),
        );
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
          <ChannelMembersDialog
            channel={channel}
            meAccountId={me?.accountId ?? null}
            isRoomOwner={isRoomOwner}
            trigger={
              <button
                type="button"
                className="bg-background text-muted-foreground border-border hover:bg-muted hover:text-foreground inline-flex items-center gap-1 rounded-[var(--radius-control)] border px-2 py-1 text-xs transition-colors"
                aria-label={
                  memberCount !== null
                    ? `멤버 ${memberCount}명 — 멤버 관리 열기`
                    : "멤버 관리 열기"
                }
              >
                <Users className="size-3.5" />
                {memberCount ?? "멤버"}
              </button>
            }
          />
          <Button type="button" variant="ghost" size="sm" asChild>
            <Link
              href={`/workspaces/${channel.roomId}`}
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

      <div className="border-border-soft bg-background border-t px-6 pt-2 pb-3">
        {/* 입력 중 안내 — 공간 흔들림을 막으려 빈 상태에서도 줄 높이는 유지. */}
        <p
          className="text-muted-foreground min-h-[1.25rem] text-xs"
          role="status"
          aria-live="polite"
        >
          {typingLabel}
        </p>
        <MessageComposer
          toneTarget={{ kind: "CHAT", roomId: channel.roomId, channelId: channel.id }}
          placeholder={`${channel.name} 채널에 메시지 보내기`}
          disabledReason={me ? undefined : "로그인 후 메시지를 보낼 수 있어요."}
          typingChannelId={me ? channel.id : undefined}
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
