import type { NotificationGroup } from "@/types/db";

export type NotificationPreferences = Record<NotificationGroup, boolean>;

/**
 * 방별 알림 설정.
 * - `muted` : 방 전체 알림 음소거. true 면 그룹 개별 설정이 어떻든 알림이 오지 않음.
 * - `groups` : 그룹별 사용자 저장값. 저장된 적 없으면 전역 기본값으로 채워 둠.
 * - `effectiveGroups` : BE 가 전역·방 설정을 종합해 돌려 준 "실제로 적용될" 상태.
 *   UI 라벨 보조용으로 남겨 두되 토글 체크 상태에는 쓰지 않는다 (`groups` 를 쓴다).
 */
export interface RoomNotificationPreferences {
  muted: boolean;
  groups: NotificationPreferences;
  effectiveGroups: NotificationPreferences;
}
