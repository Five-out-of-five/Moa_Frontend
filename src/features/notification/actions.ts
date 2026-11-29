"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { api } from "@/lib/api";
import { isNextControlFlowError } from "@/lib/next-redirect";
import { isMock } from "@/mocks/config";
import {
  deleteNotificationFromMock,
  notificationPreferences,
  notifications,
  roomNotificationPreferences,
} from "@/mocks/db";
import type { components } from "@/types/api";
import type { Notification } from "@/types/db";

import { getMyAccount } from "../account/server";
import type { SettingsResult } from "../account/settings-types";
import { NOTIFICATION_GROUP_ORDER } from "./lib/category-for-kind";
import { listMyNotifications } from "./server";

type NotificationSettingUpdateRequest = components["schemas"]["NotificationSettingUpdateRequest"];
type RoomNotificationSettingUpdateRequest =
  components["schemas"]["RoomNotificationSettingUpdateRequest"];

export async function updateGlobalNotificationPreferencesAction(
  _previous: SettingsResult,
  formData: FormData,
): Promise<SettingsResult> {
  // SYSTEM 그룹은 사용자 토글 없이 항상 켜 둔다 (BE 쪽도 locked=true 로 내려옴).
  const groups = NOTIFICATION_GROUP_ORDER.map((group) => ({
    group,
    enabled: group === "SYSTEM" || formData.get(group) === "on",
  }));

  if (isMock) {
    const { id } = await getMyAccount();
    notificationPreferences.set(id, Object.fromEntries(groups.map((g) => [g.group, g.enabled])));
    revalidatePath("/account/settings");
    return { success: true, message: "알림 설정을 저장했습니다." };
  }

  try {
    const payload: NotificationSettingUpdateRequest = { groups };
    await api<unknown>("/api/v1/notification-settings", {
      method: "PUT",
      json: payload,
    });
  } catch (e) {
    // ⚠️ 토큰 만료로 api 가 로그인 전환을 위해 던진 Next 리다이렉트 예외는 다시 던진다.
    //    실패 결과로 변환하면 사용자가 인증 쿠키가 비워진 채 설정 화면에 그대로 남는다.
    if (isNextControlFlowError(e)) throw e;
    return {
      success: false,
      message: e instanceof Error ? e.message : "알림 설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
    };
  }
  revalidatePath("/account/settings");
  return { success: true, message: "알림 설정을 저장했습니다." };
}

/**
 * 방별 알림 설정 저장 — 명세 `PUT /api/v1/rooms/{roomId}/notification-settings`.
 *
 * ⚠️ FormData 에 `roomId` 를 함께 실어 보낸다 (useActionState 는 바인딩 인자를 추가로 받지
 *    않으므로). 숫자 파싱 실패하면 저장하지 않고 에러 반환.
 * ⚠️ `muted` 체크박스가 체크면 "음소거 ON" → BE `muted: true`. 그룹 토글과는 독립.
 * ⚠️ SYSTEM 그룹은 전역과 동일하게 항상 활성 (BE 쪽도 lock).
 */
export async function updateRoomNotificationPreferencesAction(
  _previous: SettingsResult,
  formData: FormData,
): Promise<SettingsResult> {
  const roomIdRaw = formData.get("roomId");
  const roomId = Number(roomIdRaw);
  if (!Number.isFinite(roomId) || roomId <= 0) {
    return { success: false, message: "방 정보를 확인하지 못했어요. 다시 시도해 주세요." };
  }

  const muted = formData.get("muted") === "on";
  const groups = NOTIFICATION_GROUP_ORDER.map((group) => ({
    group,
    enabled: group === "SYSTEM" || formData.get(group) === "on",
  }));

  if (isMock) {
    const { id } = await getMyAccount();
    roomNotificationPreferences.set(`${id}:${roomId}`, {
      muted,
      groups: Object.fromEntries(groups.map((g) => [g.group, g.enabled])),
    });
    revalidatePath("/account/settings");
    return { success: true, message: "방별 알림 설정을 저장했습니다." };
  }

  try {
    const payload: RoomNotificationSettingUpdateRequest = { muted, groups };
    await api<unknown>(`/api/v1/rooms/${roomId}/notification-settings`, {
      method: "PUT",
      json: payload,
    });
  } catch (e) {
    if (isNextControlFlowError(e)) throw e;
    return {
      success: false,
      message: e instanceof Error ? e.message : "방별 알림 설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
    };
  }
  revalidatePath("/account/settings");
  return { success: true, message: "방별 알림 설정을 저장했습니다." };
}

const notificationIdSchema = z.object({
  notificationId: z.number().int().positive(),
});

const loadMoreUnreadSchema = z.object({
  page: z.number().int().nonnegative(),
  size: z.number().int().positive().max(100).optional(),
});

/**
 * 드로워의 "더 불러오기" 가 호출하는 Server Action — 읽지 않음 전용 다음 페이지를
 * 받아와 클라이언트에 append 하도록 돌려준다.
 *
 * ⚠️ 재리뷰에서 "unread 50+ 접근 불가" 지적을 받아 추가. Loader 는 첫 페이지만 미리
 *    받고, 그 이상은 사용자 액션으로 요청해 네트워크·메모리를 아낀다.
 */
export async function loadMoreUnreadNotificationsAction(input: unknown): Promise<{
  items: Notification[];
  hasNext: boolean;
}> {
  const { page, size = 50 } = loadMoreUnreadSchema.parse(input);
  const res = await listMyNotifications({ unreadOnly: true, page, size });
  return { items: res.content, hasNext: res.hasNext };
}

/**
 * 알림 하나를 읽음 처리.
 *
 * ⚠️ 명세의 `read` 는 boolean 이다. 같은 알림을 다시 눌러도 결과가 같도록 **멱등**으로
 *    처리한다 — 이미 읽음이면 아무 일도 안 하고 성공 반환.
 */
export async function markNotificationAsReadAction(input: unknown) {
  const { notificationId } = notificationIdSchema.parse(input);

  if (isMock) {
    const found = notifications.find((n) => n.notificationId === notificationId);
    if (found && !found.read) found.read = true;
  } else {
    await api<void>(`/api/v1/notifications/${notificationId}/read`, {
      method: "PATCH",
    });
  }

  revalidatePath("/", "layout");
}

/** 내 모든 알림을 한 번에 읽음 처리 */
export async function markAllNotificationsAsReadAction() {
  if (isMock) {
    for (const n of notifications) {
      if (!n.read) n.read = true;
    }
  } else {
    await api<void>("/api/v1/notifications/read-all", { method: "PATCH" });
  }

  revalidatePath("/", "layout");
}

/**
 * 알림 한 건 삭제 — 명세 `DELETE /api/v1/notifications/{notificationId}`.
 *
 * ⚠️ 복구 UI 는 없다. 호출 전 사용자 확인 책임은 호출부에 있다.
 */
export async function deleteNotificationAction(input: unknown) {
  const { notificationId } = notificationIdSchema.parse(input);

  if (isMock) {
    deleteNotificationFromMock(notificationId);
  } else {
    await api<void>(`/api/v1/notifications/${notificationId}`, {
      method: "DELETE",
    });
  }

  revalidatePath("/", "layout");
}
