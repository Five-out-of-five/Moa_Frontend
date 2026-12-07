import { notFound } from "next/navigation";

import { getMyAccount } from "@/features/account/server";
import { BriefingFocus } from "@/features/briefing/BriefingFocus";
import { readBriefingFocus } from "@/features/briefing/model";
import { ChannelPageClient } from "@/features/chat/components/ChannelPageClient";
import { getChannel, getChannelMessages, listMyChannels } from "@/features/chat/server";
import { listMyRooms } from "@/features/room/server";

interface Props {
  params: Promise<{ roomId: string; channelId: string }>;
  searchParams: Promise<{ briefingFocus?: string | string[] }>;
}

/**
 * 방 안 채널의 메시지 페이지 — `ChatSidebar` 가 가리키는 라우트.
 *
 * ⚠️ WebSocket 연결은 아직 없음 — 초기 메시지만 서버에서 선패치해 넘기고, 전송은 client 에서
 *    로컬 state 로만 반영한다. 소켓 전환은 BE 토큰/엔드포인트 확정 뒤 후속 PR.
 * ⚠️ 채널 조회가 null (사이드바에 남아 있지만 서버에서 지워진 등) 이면 404 로 떨어뜨린다.
 */
export default async function RoomChannelPage({ params, searchParams }: Props) {
  const [{ roomId: roomIdParam, channelId: channelIdParam }, query] = await Promise.all([params, searchParams]);
  const roomId = Number(roomIdParam);
  const channelId = Number(channelIdParam);
  if (!Number.isFinite(roomId) || !Number.isFinite(channelId)) notFound();

  const channelPromise = getChannel(roomId, channelId);
  const [channel, messages, meResult, isRoomOwner, defaultChannel] = await Promise.all([
    channelPromise,
    channelPromise.then((channel) => channel?.myStatus === "JOINED" ? getChannelMessages(roomId, channelId) : []).catch((e) => {
      console.error(
        `RoomChannelPage getChannelMessages failed (roomId=${roomId}, channelId=${channelId}):`,
        e,
      );
      return null;
    }),
    (async () => {
      try {
        const me = await getMyAccount();
        return { accountId: me.id, displayName: me.name };
      } catch (e) {
        console.error("RoomChannelPage getMyAccount failed:", e);
        return null;
      }
    })(),
    // 채널 멤버 관리(초대·내보내기) 권한 체크용 — 방 OWNER 여부. 실패해도 멤버 리스트 자체는
    // 열려야 하므로 false 폴백.
    (async (): Promise<boolean> => {
      try {
        const rooms = await listMyRooms();
        return rooms.find((r) => r.id === roomId)?.myRole === "OWNER";
      } catch (e) {
        console.error(`RoomChannelPage listMyRooms failed (roomId=${roomId}):`, e);
        return false;
      }
    })(),
    listMyChannels().then((channels) => channels.find((item) => item.roomId === roomId && item.isDefault)).catch(() => undefined),
  ]);

  if (!channel) notFound();

  return (
    <>
      <ChannelPageClient
        key={channel.id}
        channel={channel}
        initialMessages={messages}
        me={meResult}
        isRoomOwner={isRoomOwner}
        defaultChannelHref={defaultChannel ? `/workspaces/${roomId}/channels/${defaultChannel.id}` : `/workspaces/${roomId}`}
      />
      <BriefingFocus ids={readBriefingFocus(query.briefingFocus)} />
    </>
  );
}
