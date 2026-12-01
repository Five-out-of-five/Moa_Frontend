"use client";

import { Search, User } from "lucide-react";
import { useRouter } from "next/navigation";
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
import { cn } from "@/lib/utils";
import type { MemberRef } from "@/types/db";

import { listRoomMembersForDmAction } from "../actions";
import { createDirectChannelAction } from "../direct-actions";

interface Props {
  roomId: number;
  trigger: ReactNode;
}

/**
 * 1:1 메시지 시작 Dialog — 방 멤버 중 상대를 선택해 `createDirectChannelAction` 호출.
 *
 * ⚠️ 멤버 리스트는 **Dialog 가 열리는 순간 Server Action 으로 조회**. 사이드바가 전역 shell
 *    아래 있어 매 방마다 미리 들고 있으면 메모리·성능 낭비 — 열 때만 가져오는 게 가볍다.
 * ⚠️ BE 는 **이미 있는 DIRECT 채널이면 재생성 없이 기존 채널을 돌려준다** (upsert). 그래서
 *    "같은 상대 중복 시작" 을 FE 가 막지 않아도 된다 (`direct-actions.ts` 주석 참조).
 * ⚠️ 성공 시 그 DM 라우트로 바로 이동 — 사이드바에서 방금 만든 DM 을 다시 찾아 들어가지 않도록.
 */
export function DmStartDialog({ roomId, trigger }: Props) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<MemberRef[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!open) {
      setMembers(null);
      setSelected(null);
      setQuery("");
      setLoadError(null);
      setSubmitError(null);
      return;
    }
    let active = true;
    listRoomMembersForDmAction({ roomId }).then((res) => {
      if (!active) return;
      if (res.kind === "ok") setMembers(res.members);
      else setLoadError(res.message);
    });
    return () => {
      active = false;
    };
  }, [open, roomId]);

  const filtered = useMemo(() => {
    if (!members) return [];
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => (m.displayName ?? "").toLowerCase().includes(q));
  }, [members, query]);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (selected == null || pending) return;
    setSubmitError(null);
    startTransition(async () => {
      const res = await createDirectChannelAction({ roomId, targetAccountId: selected });
      if (res.kind === "ok") {
        toast.success("대화를 시작했어요.");
        setOpen(false);
        router.push(`/workspaces/${roomId}/channels/${res.channel.id}`);
        return;
      }
      setSubmitError(res.message);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-[420px]">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>새 1:1 메시지</DialogTitle>
            <DialogDescription>
              대화할 멤버를 선택하세요. 이미 대화가 있다면 그 대화로 이동해요.
            </DialogDescription>
          </DialogHeader>

          <label className="relative block">
            <Search aria-hidden="true" className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="멤버 이름으로 검색"
              className="pl-8"
              aria-label="멤버 검색"
              disabled={pending || !members}
            />
          </label>

          <div
            role="radiogroup"
            aria-label="대화 상대"
            className="border-border max-h-72 overflow-y-auto rounded-control border"
          >
            {!members && !loadError && (
              <p className="text-muted-foreground p-3 text-sm">멤버 목록을 불러오는 중…</p>
            )}
            {loadError && (
              <p role="alert" className="text-destructive p-3 text-sm">{loadError}</p>
            )}
            {members && filtered.length === 0 && (
              <p className="text-muted-foreground p-3 text-sm">
                {query.trim() ? "검색된 멤버가 없어요." : "대화할 수 있는 멤버가 없어요."}
              </p>
            )}
            {filtered.map((m) => (
              <label
                key={m.accountId}
                className={cn(
                  "flex cursor-pointer items-center gap-2 px-3 py-2 text-sm",
                  "hover:bg-muted",
                  selected === m.accountId && "bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name="dm-target"
                  value={m.accountId}
                  checked={selected === m.accountId}
                  onChange={() => setSelected(m.accountId)}
                  disabled={pending}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full",
                    selected === m.accountId ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  <User className="size-3.5" />
                </span>
                <span className="font-medium">{m.displayName ?? `사용자 ${m.accountId}`}</span>
              </label>
            ))}
          </div>

          {submitError && (
            <p role="alert" className="text-destructive text-sm">{submitError}</p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending || selected == null}>
              {pending ? "시작 중…" : "대화 시작"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
