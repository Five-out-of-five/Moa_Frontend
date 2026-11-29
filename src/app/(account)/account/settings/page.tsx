import { NotificationSettingsForm } from "@/features/account/components/SettingsForms";
import {
  getGlobalNotificationPreferences,
  getRoomNotificationPreferences,
} from "@/features/notification/server";
import { listMyRooms } from "@/features/room/server";
import { getToneMode } from "@/features/tone/server";
import { ToneSettingsForm } from "@/features/tone/ToneSettingsForm";

interface Props {
  searchParams: Promise<{
    /** "global" (기본) | "workspace" — 알림 수신 범위 세그먼트 상태. */
    scope?: string;
    /** scope=workspace 일 때 선택된 방 ID. */
    roomId?: string;
  }>;
}

export default async function AccountNotificationSettingsPage({ searchParams }: Props) {
  const { scope: scopeRaw, roomId: roomIdRaw } = await searchParams;
  const scope: "global" | "workspace" = scopeRaw === "workspace" ? "workspace" : "global";
  const parsedRoomId = Number(roomIdRaw);
  const requestedRoomId =
    scope === "workspace" && Number.isFinite(parsedRoomId) && parsedRoomId > 0
      ? parsedRoomId
      : null;

  // ⚠️ 방 목록 조회가 실패해도 **전역 설정은 노출되어야** 한다 — 사이드바·헤더에서 쓰는 패턴과 동일.
  //    실패 시 빈 배열로 떨어뜨리고 세그먼트 "워크스페이스별" 쪽을 자연스럽게 비활성 안내로 전환.
  const [preferences, toneMode, rooms] = await Promise.all([
    getGlobalNotificationPreferences(),
    getToneMode().catch(() => null),
    listMyRooms().catch((e) => {
      console.error("AccountNotificationSettingsPage listMyRooms failed:", e);
      return [];
    }),
  ]);

  // requestedRoomId 가 멤버가 아닌 방을 가리키면 선택을 무효화 — URL 조작 방어.
  const selectedRoomId =
    requestedRoomId !== null && rooms.some((r) => r.id === requestedRoomId)
      ? requestedRoomId
      : null;
  const roomPreferences =
    selectedRoomId !== null
      ? await getRoomNotificationPreferences(selectedRoomId)
      : null;

  return (
    <div className="min-w-0 space-y-5">
    <section className="bg-card rounded-xl border p-5">
      <h2 className="font-semibold">톤앤매너 순화</h2>
      <p className="text-muted-foreground mt-1 mb-4 text-sm">카드와 방 채팅에서 직접 검토를 요청할 때 적용돼요. 원문을 자동으로 바꾸거나 전송하지 않아요.</p>
      {toneMode ? <ToneSettingsForm mode={toneMode} /> : <p role="alert" className="text-destructive text-sm">순화 설정을 불러오지 못했어요. 새로고침해 주세요.</p>}
    </section>
    <section className="bg-card min-w-0 self-start rounded-xl border p-5">
      <h2 className="font-semibold">알림 설정</h2>
      <p className="text-muted-foreground mt-1 mb-4 text-sm">
        전체 기본값 또는 워크스페이스별 설정을 선택하세요.
      </p>
      {preferences ? (
        <NotificationSettingsForm
          preferences={preferences}
          rooms={rooms}
          scope={scope}
          selectedRoomId={selectedRoomId}
          roomPreferences={roomPreferences}
        />
      ) : (
        <p className="text-muted-foreground text-sm">
          현재 환경에서는 알림 설정을 불러올 수 없습니다.
        </p>
      )}
    </section>
    </div>
  );
}
