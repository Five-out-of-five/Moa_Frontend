"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useActionState, useEffect, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  updateGlobalNotificationPreferencesAction,
  updateRoomNotificationPreferencesAction,
} from "@/features/notification/actions";
import {
  NOTIFICATION_GROUP_LABEL,
  NOTIFICATION_GROUP_ORDER,
} from "@/features/notification/lib/category-for-kind";
import type {
  NotificationPreferences,
  RoomNotificationPreferences,
} from "@/features/notification/lib/preferences";
import { cn } from "@/lib/utils";

/** 서버의 \`listMyRooms\` 반환값 중 폼이 쓰는 최소 shape. 전체 type 을 import 하면
 *  room server 모듈을 client bundle 로 끌어오게 되므로 구조 타입으로 받는다. */
interface NotificationRoom {
  id: number;
  name: string;
}

import { updateAccountNameAction } from "../actions";
import { INITIAL_SETTINGS_RESULT, type SettingsResult } from "../settings-types";

export function useSettingsFeedback(result: SettingsResult) {
  useEffect(() => {
    if (!result.message) return;
    if (result.success) toast.success(result.message);
    else toast.error(result.message);
  }, [result]);
}

export function SettingsSubmit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return <Button disabled={pending}>{pending ? "처리 중…" : children}</Button>;
}

export function AccountNameForm({ name }: { name: string }) {
  const [draftName, setDraftName] = useState(name);
  const [result, action, pending] = useActionState(
    async (previous: SettingsResult, data: FormData) => {
      const next = await updateAccountNameAction(previous, data);
      if (next.name) setDraftName(next.name);
      return next;
    },
    INITIAL_SETTINGS_RESULT,
  );
  useSettingsFeedback(result);

  return (
    <form action={action} className="space-y-3">
      <Label htmlFor="account-name">이름</Label>
      <Input
        id="account-name"
        name="name"
        value={draftName}
        onChange={(event) => setDraftName(event.target.value)}
        required
        minLength={2}
        maxLength={20}
        readOnly={pending}
        aria-invalid={Boolean(result.nameError)}
        aria-describedby={result.nameError ? "account-name-error" : undefined}
      />
      {result.nameError && (
        <p id="account-name-error" className="text-destructive text-sm" role="alert">
          {result.nameError}
        </p>
      )}
      <div className="flex justify-end">
        <SettingsSubmit>변경 사항 저장</SettingsSubmit>
      </div>
    </form>
  );
}

/**
 * 알림 설정 — 전역 기본 / 워크스페이스별 세그먼트 + 카테고리 토글.
 *
 * ⚠️ 세그먼트는 **URL 쿼리** (`?scope=workspace[&roomId=...]`) 로 관리한다. Server
 *    Component 가 저장값을 다시 조회해 초기 상태를 서버에서 그린다 — 클라이언트 초기
 *    로딩에서 깜빡임 없고 북마크/새로고침에도 상태 유지.
 * ⚠️ workspace 모드는 URL 로 roomId 가 들어와야 폼이 보인다. 방 목록이 비었거나 방이
 *    선택되지 않으면 안내만 노출.
 */
export function NotificationSettingsForm({
  preferences,
  rooms,
  scope,
  selectedRoomId,
  roomPreferences,
}: {
  preferences: NotificationPreferences;
  rooms: readonly NotificationRoom[];
  scope: "global" | "workspace";
  selectedRoomId: number | null;
  roomPreferences: RoomNotificationPreferences | null;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-sm font-semibold">알림 수신 범위</p>
        <p className="text-muted-foreground text-xs">
          전체 기본값 또는 워크스페이스별 설정을 선택하세요.
        </p>
      </div>
      <ScopeSegment current={scope} />
      {scope === "global" ? (
        <GlobalNotificationFields key="global" preferences={preferences} />
      ) : (
        <WorkspaceNotificationFields
          key={selectedRoomId ?? "no-room"}
          rooms={rooms}
          selectedRoomId={selectedRoomId}
          roomPreferences={roomPreferences}
          fallback={preferences}
        />
      )}
    </div>
  );
}

function ScopeSegment({ current }: { current: "global" | "workspace" }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // 세그먼트는 scope 만 교체. roomId 같은 다른 쿼리는 scope 가 global 로 바뀌면 떨어뜨리고
  // workspace 로 돌아오면 이전 선택값을 복원하진 않는다 — 단순성 우선.
  const globalHref = pathname;
  const workspaceParams = new URLSearchParams(searchParams);
  workspaceParams.set("scope", "workspace");
  const workspaceHref = `${pathname}?${workspaceParams.toString()}`;
  const base =
    "flex-1 rounded-md px-3 py-2 text-center text-sm font-medium transition-colors";
  return (
    <div
      role="tablist"
      aria-label="알림 수신 범위"
      className="bg-muted inline-flex w-full gap-1 rounded-lg p-1"
    >
      <Link
        role="tab"
        aria-selected={current === "global"}
        href={globalHref}
        className={cn(base, current === "global" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
      >
        전체 기본 설정
      </Link>
      <Link
        role="tab"
        aria-selected={current === "workspace"}
        href={workspaceHref}
        className={cn(base, current === "workspace" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
      >
        워크스페이스별 설정
      </Link>
    </div>
  );
}

/** 각 그룹의 체크박스 토글 — 전역/방 폼에서 공용으로 쓴다. */
function GroupToggleRow({
  group,
  checked,
  onChange,
  disabled = false,
}: {
  group: (typeof NOTIFICATION_GROUP_ORDER)[number];
  checked: boolean;
  onChange(next: boolean): void;
  disabled?: boolean;
}) {
  const isSystem = group === "SYSTEM";
  return (
    <label className="flex items-center justify-between gap-4 py-4">
      <span className="text-sm font-medium">
        {isSystem ? "관리자·시스템" : NOTIFICATION_GROUP_LABEL[group]}
        {isSystem && (
          <span className="text-muted-foreground mt-1 block text-xs">
            서비스 공지와 계정 관련 안내는 항상 수신합니다.
          </span>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        name={group}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        disabled={disabled || isSystem}
        className="border-border bg-muted checked:bg-primary focus-visible:ring-ring after:bg-background relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full border transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:transition-transform after:content-[''] checked:after:translate-x-4 focus-visible:ring-2 disabled:cursor-default disabled:opacity-65"
      />
    </label>
  );
}

function GlobalNotificationFields({
  preferences,
}: {
  preferences: NotificationPreferences;
}) {
  const [draft, setDraft] = useState(preferences);
  const [result, action, pending] = useActionState(
    updateGlobalNotificationPreferencesAction,
    INITIAL_SETTINGS_RESULT,
  );
  useSettingsFeedback(result);
  return (
    <form action={action} className="space-y-4">
      <p className="text-muted-foreground text-sm">
        방별 설정이 없는 워크스페이스에 적용할 기본 알림을 선택하세요.
      </p>
      <fieldset disabled={pending} className="divide-border divide-y">
        <legend className="sr-only">그룹별 알림 수신 여부</legend>
        {NOTIFICATION_GROUP_ORDER.map((group) => (
          <GroupToggleRow
            key={group}
            group={group}
            checked={draft[group]}
            onChange={(next) => setDraft({ ...draft, [group]: next })}
          />
        ))}
      </fieldset>
      <div className="flex justify-end">
        <SettingsSubmit>알림 설정 저장</SettingsSubmit>
      </div>
    </form>
  );
}

function WorkspaceNotificationFields({
  rooms,
  selectedRoomId,
  roomPreferences,
  fallback,
}: {
  rooms: readonly NotificationRoom[];
  selectedRoomId: number | null;
  roomPreferences: RoomNotificationPreferences | null;
  fallback: NotificationPreferences;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const selectRoom = (value: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("scope", "workspace");
    if (value) params.set("roomId", value);
    else params.delete("roomId");
    router.push(`${pathname}?${params.toString()}`);
  };

  if (rooms.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        아직 참여 중인 워크스페이스가 없어요. 방에 참여하면 방별 알림을 설정할 수 있어요.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Label htmlFor="notification-room-select" className="text-sm font-medium">
          워크스페이스 선택
        </Label>
        <select
          id="notification-room-select"
          value={selectedRoomId ?? ""}
          onChange={(event) => selectRoom(event.target.value)}
          className="border-input bg-background focus-visible:ring-ring h-10 w-full rounded-md border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          <option value="">— 방을 선택하세요 —</option>
          {rooms.map((room) => (
            <option key={room.id} value={room.id}>
              {room.name}
            </option>
          ))}
        </select>
      </div>
      {selectedRoomId !== null && (
        roomPreferences ? (
          <RoomNotificationForm
            roomId={selectedRoomId}
            preferences={roomPreferences}
          />
        ) : (
          <p role="alert" className="text-destructive text-sm">
            이 방의 알림 설정을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.
          </p>
        )
      )}
      {selectedRoomId === null && (
        <p className="text-muted-foreground text-sm">
          방을 선택하면 해당 방의 알림 수신 여부를 조정할 수 있어요.
          {/* 선택 전에는 저장 폼을 띄우지 않는다 — 어떤 방에 저장되는지 혼란 방지 */}
        </p>
      )}
      <div className="sr-only" aria-hidden>
        {/* fallback 는 이후 effective 라벨 보조용. 지금은 참조 안 함. */}
        {Object.values(fallback).length}
      </div>
    </div>
  );
}

function RoomNotificationForm({
  roomId,
  preferences,
}: {
  roomId: number;
  preferences: RoomNotificationPreferences;
}) {
  const [muted, setMuted] = useState(preferences.muted);
  const [draft, setDraft] = useState(preferences.groups);
  const [result, action, pending] = useActionState(
    updateRoomNotificationPreferencesAction,
    INITIAL_SETTINGS_RESULT,
  );
  useSettingsFeedback(result);
  // ⚠️ muted 가 켜지면 그룹 토글은 모두 비활성 — 상위 음소거가 이기므로 토글을 바꿔도 체감 변화가 없다.
  const groupsDisabled = muted;
  const scopeKey = useMemo(() => `room-${roomId}`, [roomId]);
  return (
    <form key={scopeKey} action={action} className="space-y-4">
      <input type="hidden" name="roomId" value={roomId} />
      <div className="bg-muted/40 flex items-start justify-between gap-4 rounded-lg px-4 py-3">
        <div className="space-y-1">
          <p className="text-sm font-medium">이 방 전체 음소거</p>
          <p className="text-muted-foreground text-xs">
            음소거하면 아래 그룹 설정과 상관없이 이 방의 알림을 받지 않아요.
          </p>
        </div>
        <input
          type="checkbox"
          role="switch"
          name="muted"
          checked={muted}
          onChange={(event) => setMuted(event.target.checked)}
          disabled={pending}
          className="border-border bg-muted checked:bg-primary focus-visible:ring-ring after:bg-background relative h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full border transition-colors after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:transition-transform after:content-[''] checked:after:translate-x-4 focus-visible:ring-2 disabled:cursor-default disabled:opacity-65"
        />
      </div>
      <fieldset disabled={pending || groupsDisabled} className="divide-border divide-y">
        <legend className="sr-only">방별 그룹별 알림 수신 여부</legend>
        {NOTIFICATION_GROUP_ORDER.map((group) => (
          <GroupToggleRow
            key={group}
            group={group}
            checked={draft[group]}
            onChange={(next) => setDraft({ ...draft, [group]: next })}
            disabled={groupsDisabled}
          />
        ))}
      </fieldset>
      <div className="flex justify-end">
        <SettingsSubmit>이 방의 알림 설정 저장</SettingsSubmit>
      </div>
    </form>
  );
}
