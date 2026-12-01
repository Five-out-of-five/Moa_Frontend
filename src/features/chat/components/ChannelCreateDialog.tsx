"use client";

import { Hash, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode,useState, useTransition } from "react";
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
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

import { createChannelAction } from "../actions";

interface Props {
  roomId: number;
  /** 사이드바의 섹션별 "+" 는 각 타입을 기본으로 열고, 상단 "+" 는 PUBLIC 기본. */
  defaultType?: "PUBLIC" | "PRIVATE";
  trigger: ReactNode;
}

/**
 * 새 채널 만들기 Dialog — `createChannelAction` 을 감싼 Client UI.
 *
 * ⚠️ 채널명은 `trim` 뒤 1~30자. BE 스키마와 맞춤.
 * ⚠️ 생성 성공 시 **방금 만든 채널 라우트로 자동 이동** — 사용자가 사이드바에서 또 찾아 들어가는
 *    수고를 줄이고, 바로 첫 메시지 입력 가능 상태로 떨어뜨린다.
 * ⚠️ 비공개 채널의 초대 멤버는 이 Dialog 에서 받지 않는다 — 후속 PR(채널 멤버 관리 UI) 범위.
 */
export function ChannelCreateDialog({ roomId, defaultType = "PUBLIC", trigger }: Props) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [channelType, setChannelType] = useState<"PUBLIC" | "PRIVATE">(defaultType);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function reset() {
    setName("");
    setChannelType(defaultType);
    setFieldError(null);
    setSubmitError(null);
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
    else setChannelType(defaultType);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFieldError("채널 이름을 입력해 주세요.");
      return;
    }
    if (pending) return;
    setFieldError(null);
    setSubmitError(null);
    startTransition(async () => {
      const result = await createChannelAction({
        roomId,
        name: trimmed,
        channelType,
      });
      if (result.kind === "ok") {
        toast.success(`# ${result.channel.name} 채널을 만들었어요.`);
        setOpen(false);
        reset();
        router.push(`/workspaces/${roomId}/channels/${result.channel.id}`);
        return;
      }
      if (result.fieldErrors?.name) {
        setFieldError(result.fieldErrors.name);
        return;
      }
      setSubmitError(result.message);
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-[420px]">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>새 채널 만들기</DialogTitle>
            <DialogDescription>
              채널명과 공개 범위를 선택하면 바로 만들어지고, 그 채널로 이동해요.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="channel-name">채널 이름</Label>
            <Input
              id="channel-name"
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={30}
              autoFocus
              required
              disabled={pending}
              placeholder="예: 공지"
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? "channel-name-error" : undefined}
            />
            {fieldError && (
              <p id="channel-name-error" role="alert" className="text-destructive text-sm">
                {fieldError}
              </p>
            )}
          </div>

          <fieldset className="space-y-2" disabled={pending}>
            <legend className="text-sm font-medium">공개 범위</legend>
            <div className="grid grid-cols-2 gap-2">
              <TypeOption
                checked={channelType === "PUBLIC"}
                onSelect={() => setChannelType("PUBLIC")}
                icon={<Hash className="size-4" />}
                title="공개 채널"
                desc="방 멤버 전원 자동 참여"
              />
              <TypeOption
                checked={channelType === "PRIVATE"}
                onSelect={() => setChannelType("PRIVATE")}
                icon={<Lock className="size-4" />}
                title="비공개 채널"
                desc="초대한 멤버만 참여"
              />
            </div>
          </fieldset>

          {submitError && (
            <p role="alert" className="text-destructive text-sm">{submitError}</p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending ? "만드는 중…" : "만들기"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TypeOption({
  checked,
  onSelect,
  icon,
  title,
  desc,
}: {
  checked: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer flex-col gap-1 rounded-control border px-3 py-2 text-left transition-colors",
        checked ? "border-primary bg-primary/5" : "border-border hover:border-primary/50",
      )}
    >
      <input
        type="radio"
        name="channelType"
        className="sr-only"
        checked={checked}
        onChange={onSelect}
      />
      <span className="flex items-center gap-1.5 text-sm font-semibold">
        {icon}
        {title}
      </span>
      <span className="text-muted-foreground text-xs">{desc}</span>
    </label>
  );
}
