import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { PageLoading } from "@/components/common/PageLoading";
import { RoomRealtimeProvider } from "@/features/realtime/RoomRealtimeProvider";
import { getRoomRealtimeConfig } from "@/features/realtime/server";
import { RecordLastRoom } from "@/features/room/components/RecordLastRoom";
import { getRoomPageProfile } from "@/features/room/first-profile/server";

export default function RoomLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ roomId: string }>;
}) {
  return (
    <Suspense fallback={<PageLoading label="워크스페이스를 불러오는 중입니다." />}>
      <RoomContent params={params}>{children}</RoomContent>
    </Suspense>
  );
}

async function RoomContent({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;
  const entry = await getRoomPageProfile(roomId);
  if (entry.setup?.needsSetup) redirect(`/workspaces/${entry.room.id}/first-profile`);
  return (
    <RoomRealtimeProvider key={entry.room.id} roomId={entry.room.id} {...getRoomRealtimeConfig()}>
      <RecordLastRoom roomId={entry.room.id} />
      {children}
    </RoomRealtimeProvider>
  );
}
