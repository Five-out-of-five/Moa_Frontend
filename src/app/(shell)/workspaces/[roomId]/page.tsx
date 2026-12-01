import { Suspense } from "react";

import { Assistant } from "@/features/ai/Assistant";
import { getRoomPageProfile } from "@/features/room/first-profile/server";
import { DashboardHeader } from "@/features/widget/DashboardHeader";
import { RoomDashboard } from "@/features/widget/RoomDashboard";
import { WidgetLoading } from "@/features/widget/WidgetSummary";

export default async function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  const { room, setup } = await getRoomPageProfile(roomId);

  return (
    <section className="mx-auto w-full max-w-7xl">
      <Assistant key={room.id} roomId={room.id} />
      <Suspense fallback={<><DashboardHeader room={room} /><WidgetLoading /></>}>
        <RoomDashboard room={room} accountId={setup.account.id} />
      </Suspense>
    </section>
  );
}
