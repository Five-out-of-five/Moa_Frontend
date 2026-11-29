import "server-only";

import { api } from "@/lib/api";
import { isNextControlFlowError } from "@/lib/next-redirect";
import { isMock } from "@/mocks/config";
import {
  notificationPreferences,
  notifications,
  roomNotificationPreferences,
} from "@/mocks/db";
import type { components } from "@/types/api";
import type { Notification, NotificationGroup, PageResponse } from "@/types/db";

import { getMyAccount } from "../account/server";
import type {
  NotificationPreferences,
  RoomNotificationPreferences,
} from "./lib/preferences";

type NotificationSettingResponse = components["schemas"]["NotificationSettingResponse"];
type RoomNotificationSettingResponse =
  components["schemas"]["RoomNotificationSettingResponse"];

/**
 * BE `NotificationSettingResponse` → FE `NotificationPreferences` 매핑.
 *
 * ⚠️ BE 응답은 `{ groups: [{ group, enabled, locked }] }` 배열, FE 소비 타입은 group→boolean 레코드.
 *    BE 가 돌려주지 않은 그룹은 기본 활성화(true)로 두어 UI 토글 초기값 꼬임을 막는다.
 *    `locked` 는 FE 가 아직 UI 로 사용하지 않지만, SYSTEM 그룹은 BE 쪽에서 항상 locked 로 내려온다.
 */
function toPreferences(res: NotificationSettingResponse): NotificationPreferences {
  const base: NotificationPreferences = {
    MY_ACTIVITY: true,
    TASK: true,
    VOTE: true,
    SESSION: true,
    MEMBER_ROLE: true,
    SYSTEM: true,
  };
  for (const g of res.groups ?? []) {
    if (g.group) base[g.group as NotificationGroup] = g.enabled ?? true;
  }
  return base;
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  MY_ACTIVITY: true,
  TASK: true,
  VOTE: true,
  SESSION: true,
  MEMBER_ROLE: true,
  SYSTEM: true,
};

/**
 * BE `RoomNotificationSettingResponse` → FE `RoomNotificationPreferences` 매핑.
 *
 * ⚠️ `effective` 는 BE 가 전역·방 설정을 합성해 계산해 주는 "실 적용" 값. UI 토글
 *    체크 상태는 사용자 저장값(`enabled`) 를 쓰고, `effective` 는 보조 표시에 쓴다.
 * ⚠️ BE 가 응답에 포함하지 않은 그룹은 전역 기본값과 같은 "모두 수신" 으로 수렴.
 */
function toRoomPreferences(
  res: RoomNotificationSettingResponse,
): RoomNotificationPreferences {
  const groups: NotificationPreferences = { ...DEFAULT_PREFERENCES };
  const effectiveGroups: NotificationPreferences = { ...DEFAULT_PREFERENCES };
  for (const g of res.groups ?? []) {
    if (!g.group) continue;
    const key = g.group as NotificationGroup;
    groups[key] = g.enabled ?? true;
    effectiveGroups[key] = g.effective ?? g.enabled ?? true;
  }
  return { muted: res.muted ?? false, groups, effectiveGroups };
}

export async function getGlobalNotificationPreferences(): Promise<NotificationPreferences | null> {
  if (isMock) {
    const { id } = await getMyAccount();
    const preferences = notificationPreferences.get(id);
    return {
      ...DEFAULT_PREFERENCES,
      ...preferences,
      SYSTEM: true,
    };
  }
  // ⚠️ 알림 설정 API 장애가 계정 설정 페이지 전체 렌더를 깨뜨리지 않도록 일반 조회 실패는
  //    기존 "미지원" 처리였던 null 로 수렴시킨다. 로그인 만료 같은 Next 리다이렉트 예외는
  //    그대로 전파해야 /login 전환이 정상 실행된다.
  try {
    const res = await api<NotificationSettingResponse>("/api/v1/notification-settings");
    return toPreferences(res);
  } catch (e) {
    if (isNextControlFlowError(e)) throw e;
    return null;
  }
}

/**
 * 방별 알림 설정 조회 — 명세 `GET /api/v1/rooms/{roomId}/notification-settings`.
 *
 * ⚠️ 저장된 적 없는 방이어도 BE 가 `effective` 를 전역 설정으로 채워 돌려 준다.
 *    목에서는 저장값이 없으면 전역 설정으로 두 값 (`groups`, `effectiveGroups`) 을
 *    같이 채워 UI 가 "전역 상속 중" 과 "저장된 값" 의 차이를 혼동하지 않게 한다.
 * ⚠️ 설정 API 장애가 페이지 전체 렌더를 깨뜨리지 않도록 조회 실패는 null 로 수렴
 *    (global 쪽과 동일 패턴). Next 리다이렉트 예외는 그대로 전파.
 */
export async function getRoomNotificationPreferences(
  roomId: number,
): Promise<RoomNotificationPreferences | null> {
  if (isMock) {
    const { id } = await getMyAccount();
    const saved = roomNotificationPreferences.get(`${id}:${roomId}`);
    const globalSaved = notificationPreferences.get(id);
    const effectiveGroups: NotificationPreferences = {
      ...DEFAULT_PREFERENCES,
      ...globalSaved,
      SYSTEM: true,
    };
    const groups: NotificationPreferences = {
      ...effectiveGroups,
      ...saved?.groups,
      SYSTEM: true,
    };
    return { muted: saved?.muted ?? false, groups, effectiveGroups };
  }
  try {
    const res = await api<RoomNotificationSettingResponse>(
      `/api/v1/rooms/${roomId}/notification-settings`,
    );
    return toRoomPreferences(res);
  } catch (e) {
    if (isNextControlFlowError(e)) throw e;
    return null;
  }
}

/**
 * 알림 목록 — 명세 `GET /api/v1/notifications`, `PageResponse<NotificationResponse>`.
 *
 * ⚠️ 호출부(헤더 드로워) 는 최근 N개만 표시하지만, 서버는 "최근 몇 개를 쓰는지" 모른다.
 *    목에서는 unreadOnly 만 분기하고 페이지는 통째로 돌려준다.
 * ⚠️ 목 모드에선 홍근 계정(id=1) 의 알림만 저장소에 깔려 있다. BE 가 붙으면 세션에서
 *    accountId 를 뽑는다.
 */
export interface ListNotificationsOptions {
  unreadOnly?: boolean;
  page?: number;
  size?: number;
}

export async function listMyNotifications(
  opts: ListNotificationsOptions = {},
): Promise<PageResponse<Notification>> {
  const { unreadOnly = false, page = 0, size = 50 } = opts;

  if (isMock) {
    const base = unreadOnly
      ? notifications.filter((n) => !n.read)
      : notifications;
    const sorted = [...base].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    const effectiveSize = Math.max(1, size);
    const totalElements = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalElements / effectiveSize));
    const start = page * effectiveSize;
    const content = sorted.slice(start, start + effectiveSize);
    return {
      content,
      page,
      size: effectiveSize,
      totalElements,
      totalPages,
      hasNext: page + 1 < totalPages,
    };
  }

  // ⚠️ size 는 항상 전달한다. BE 기본값(20) 과 FE 기본값(50) 이 달라 생략하면
  //    헤더 드로워의 첫 페이지 노출 분량이 쪼그라든다.
  const query = new URLSearchParams();
  if (unreadOnly) query.set("unreadOnly", "true");
  if (page > 0) query.set("page", String(page));
  query.set("size", String(size));
  return api<PageResponse<Notification>>(
    `/api/v1/notifications?${query.toString()}`,
  );
}

/** 미읽음 알림 개수 — 헤더 배지에 표시. 99 초과는 FE 가 "99+" 로 축약. */
export async function getUnreadNotificationCount(): Promise<number> {
  if (isMock) {
    return notifications.filter((n) => !n.read).length;
  }
  const res = await api<{ count: number }>(
    "/api/v1/notifications/unread-count",
  );
  return res.count;
}
