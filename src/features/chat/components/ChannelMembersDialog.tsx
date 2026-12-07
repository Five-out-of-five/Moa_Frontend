"use client";

import { Lock, LogOut, UserPlus, Users } from "lucide-react";
import { type ReactNode,useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useChannelListener } from "@/features/realtime/RoomRealtimeProvider";
import { cn } from "@/lib/utils";
import type { MemberRef } from "@/types/db";

import {
  addChannelMembersAction,
  kickChannelMemberAction,
  listChannelMembersAction,
  listRoomMembersForDmAction,
} from "../actions";
import type { ChatChannel, ChatChannelMember } from "../types";

interface Props {
  channel: ChatChannel;
  meAccountId: number | null;
  isRoomOwner: boolean;
  trigger: ReactNode;
}

/**
 * 채널 멤버 관리 Dialog — 현재 멤버 + (비공개 채널 한정) 초대 가능 멤버.
 *
 * ⚠️ 권한 (명세): 멤버 **초대 / 내보내기** 는 "채널 생성자" 또는 "방장" 만. UI 에서 조건부
 *    노출하되 서버 Action 에서도 다시 체크되므로 FE 는 UX 용이고 보안 가드는 아님.
 * ⚠️ 공개 채널은 방 멤버가 자동 참여 — 초대 섹션은 **비공개 채널에서만** 노출.
 * ⚠️ Dialog 가 열릴 때 멤버 목록을 **lazy fetch** 한다 (사이드바에 미리 들고 있을 가치 없음).
 */
export function ChannelMembersDialog({
  channel,
  meAccountId,
  isRoomOwner,
  trigger,
}: Props) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<ChatChannelMember[] | null>(null);
  const [roomMembers, setRoomMembers] = useState<MemberRef[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [toInvite, setToInvite] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");

  const [inviteError, setInviteError] = useState<string | null>(null);
  const [kickTargetId, setKickTargetId] = useState<number | null>(null);
  const [kickError, setKickError] = useState<string | null>(null);

  const [invitePending, startInviteTransition] = useTransition();
  const [kickPending, startKickTransition] = useTransition();

  const listenChannel = useChannelListener();

  const isPrivate = channel.kind === "PRIVATE";
  const canManage =
    meAccountId != null &&
    (isRoomOwner || channel.creatorAccountId === meAccountId);

  useEffect(() => {
    if (!open) {
      setMembers(null);
      setRoomMembers(null);
      setLoadError(null);
      setToInvite(new Set());
      setQuery("");
      setInviteError(null);
      setKickError(null);
      setKickTargetId(null);
      return;
    }
    let active = true;
    // 비공개 + 초대 권한 있을 때만 방 멤버 목록도 함께 fetch (초대 가능 리스트 재료).
    Promise.all([
      listChannelMembersAction({ roomId: channel.roomId, channelId: channel.id }),
      isPrivate && canManage
        ? listRoomMembersForDmAction({ roomId: channel.roomId })
        : Promise.resolve({ kind: "ok" as const, members: [] as MemberRef[] }),
    ]).then(([mRes, rRes]) => {
      if (!active) return;
      if (mRes.kind === "ok") setMembers(mRes.members);
      else setLoadError(mRes.message);
      if (rRes.kind === "ok") setRoomMembers(rRes.members);
    });
    return () => {
      active = false;
    };
  }, [open, channel.roomId, channel.id, isPrivate, canManage]);

  // Dialog 가 열려 있는 동안 참여자 이벤트를 실시간 반영한다 — 닫으면 state 가 리셋되므로
  // open 아닐 때 구독할 필요 없음. MEMBER_JOINED/INVITED 는 upsert (status 승격 포함),
  // MEMBER_LEFT 는 목록에서 제거. 이름/이미지는 BE payload 를 그대로 신뢰 (members API 와 동일 shape).
  useEffect(() => {
    if (!open || channel.myStatus !== "JOINED") return;
    const unsubscribe = listenChannel(channel.id, (event) => {
      if (event.type === "MEMBER_JOINED" || event.type === "MEMBER_INVITED") {
        const incoming = event.payload as ChatChannelMember;
        setMembers((prev) => {
          const list = prev ?? [];
          const idx = list.findIndex((m) => m.accountId === incoming.accountId);
          if (idx >= 0) {
            const next = list.slice();
            next[idx] = { ...list[idx]!, ...incoming };
            return next;
          }
          return [...list, incoming];
        });
        return;
      }
      if (event.type === "MEMBER_LEFT") {
        const payload = event.payload as { accountId?: number };
        if (typeof payload.accountId !== "number") return;
        setMembers((prev) =>
          prev === null ? prev : prev.filter((m) => m.accountId !== payload.accountId),
        );
        return;
      }
    });
    return unsubscribe;
  }, [open, channel.id, channel.myStatus, listenChannel]);

  const joinedIds = useMemo(
    () => new Set((members ?? []).filter((m) => m.status === "JOINED" || m.status === "INVITED").map((m) => m.accountId)),
    [members],
  );
  const inviteCandidates = useMemo(() => {
    const base = (roomMembers ?? []).filter((m) => !joinedIds.has(m.accountId));
    if (!query.trim()) return base;
    const q = query.trim().toLowerCase();
    return base.filter((m) => (m.displayName ?? "").toLowerCase().includes(q));
  }, [roomMembers, joinedIds, query]);

  const toggleInvite = (accountId: number) => {
    setToInvite((prev) => {
      const next = new Set(prev);
      if (next.has(accountId)) next.delete(accountId);
      else next.add(accountId);
      return next;
    });
  };

  const handleInvite = () => {
    if (toInvite.size === 0 || invitePending) return;
    setInviteError(null);
    const accountIds = Array.from(toInvite);
    startInviteTransition(async () => {
      try {
        const res = await addChannelMembersAction({
          roomId: channel.roomId,
          channelId: channel.id,
          accountIds,
        });
        if (res.kind === "ok") {
          toast.success(`${accountIds.length}명을 초대했어요.`);
          setToInvite(new Set());
          // 목록 재조회 — 서버 응답을 반영하지 않고 재fetch 로 상태 정합성.
          const refreshed = await listChannelMembersAction({
            roomId: channel.roomId,
            channelId: channel.id,
          });
          if (refreshed.kind === "ok") setMembers(refreshed.members);
          return;
        }
        setInviteError(res.message);
      } catch (error) {
        console.error("ChannelMembersDialog invite rejected:", error);
        setInviteError("초대를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      }
    });
  };

  const handleKick = (targetAccountId: number) => {
    if (kickPending) return;
    setKickError(null);
    setKickTargetId(targetAccountId);
    startKickTransition(async () => {
      try {
        const res = await kickChannelMemberAction({
          roomId: channel.roomId,
          channelId: channel.id,
          targetAccountId,
        });
        if (res.kind === "ok") {
          setMembers((prev) =>
            (prev ?? []).filter((m) => m.accountId !== targetAccountId),
          );
          toast.success("멤버를 내보냈어요.");
          setKickTargetId(null);
          return;
        }
        setKickError(res.message);
      } catch (error) {
        console.error("ChannelMembersDialog kick rejected:", error);
        setKickError("멤버를 내보내지 못했어요.");
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isPrivate ? <Lock className="size-4" aria-hidden="true" /> : <Users className="size-4" aria-hidden="true" />}
            <span>{channel.name}</span>
            <span className="text-muted-foreground text-xs font-normal">
              참여 멤버 {members?.length ?? 0}명
            </span>
          </DialogTitle>
          <DialogDescription>
            {isPrivate
              ? "비공개 채널은 초대받은 멤버만 볼 수 있어요."
              : "공개 채널은 방 멤버 전원이 자동으로 참여합니다."}
          </DialogDescription>
        </DialogHeader>

        <section aria-label="현재 멤버" className="space-y-2">
          <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
            참여 중
          </h3>
          <div className="border-border max-h-56 overflow-y-auto rounded-control border">
            {!members && !loadError && (
              <p className="text-muted-foreground p-3 text-sm">불러오는 중…</p>
            )}
            {loadError && (
              <p role="alert" className="text-destructive p-3 text-sm">{loadError}</p>
            )}
            {members && members.length === 0 && (
              <p className="text-muted-foreground p-3 text-sm">참여한 멤버가 없어요.</p>
            )}
            {members?.map((m) => (
              <div
                key={m.accountId}
                className="hover:bg-muted flex items-center justify-between px-3 py-2 text-sm"
              >
                <span className="flex items-center gap-2">
                  <span className="bg-secondary text-foreground flex size-6 items-center justify-center rounded-full text-[11px] font-semibold">
                    {(m.displayName ?? "?").slice(0, 1)}
                  </span>
                  <span className="font-medium">{m.displayName}</span>
                  {m.status === "INVITED" && (
                    <span className="text-muted-foreground text-[11px]">초대됨</span>
                  )}
                  {m.accountId === channel.creatorAccountId && (
                    <span className="text-brand text-[11px] font-semibold">생성자</span>
                  )}
                </span>
                {canManage && m.accountId !== meAccountId && m.accountId !== channel.creatorAccountId && (
                  <button
                    type="button"
                    onClick={() => handleKick(m.accountId)}
                    disabled={kickPending && kickTargetId === m.accountId}
                    aria-label={`${m.displayName} 내보내기`}
                    className="text-muted-foreground hover:text-destructive inline-flex size-6 items-center justify-center rounded-sm"
                  >
                    <LogOut className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
          {kickError && (
            <p role="alert" className="text-destructive text-xs">{kickError}</p>
          )}
        </section>

        {isPrivate && canManage && (
          <section aria-label="초대 가능한 멤버" className="space-y-2">
            <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
              초대 가능
            </h3>
            <Input
              type="search"
              placeholder="멤버 이름으로 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="초대 대상 검색"
              disabled={!roomMembers || invitePending}
            />
            <div className="border-border max-h-40 overflow-y-auto rounded-control border">
              {!roomMembers && (
                <p className="text-muted-foreground p-3 text-sm">방 멤버를 불러오는 중…</p>
              )}
              {roomMembers && inviteCandidates.length === 0 && (
                <p className="text-muted-foreground p-3 text-sm">
                  {query.trim() ? "검색 결과가 없어요." : "초대할 수 있는 멤버가 없어요."}
                </p>
              )}
              {inviteCandidates.map((m) => (
                <label
                  key={m.accountId}
                  className={cn(
                    "hover:bg-muted flex cursor-pointer items-center gap-2 px-3 py-2 text-sm",
                    toInvite.has(m.accountId) && "bg-primary/5",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={toInvite.has(m.accountId)}
                    onChange={() => toggleInvite(m.accountId)}
                    disabled={invitePending}
                    className="size-4"
                  />
                  <span className="font-medium">{m.displayName}</span>
                </label>
              ))}
            </div>
            {inviteError && (
              <p role="alert" className="text-destructive text-xs">{inviteError}</p>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground text-xs">
                선택 {toInvite.size}명
              </span>
              <Button
                type="button"
                size="sm"
                onClick={handleInvite}
                disabled={invitePending || toInvite.size === 0}
              >
                <UserPlus className="size-3.5" />
                {invitePending ? "초대 중…" : "초대하기"}
              </Button>
            </div>
          </section>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            닫기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
