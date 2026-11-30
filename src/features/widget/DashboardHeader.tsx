import type { ReactNode } from "react";

import type { Room } from "@/types/db";

export function DashboardHeader({ room, children }: {
  room: Pick<Room, "name" | "description">;
  children?: ReactNode;
}) {
  return (
    <header className="mb-4 flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-64">
        <h1 className="text-foreground text-2xl leading-8 font-bold tracking-tight wrap-anywhere">{room.name}</h1>
        {room.description && <p className="text-muted-foreground mt-1 text-sm wrap-anywhere">{room.description}</p>}
      </div>
      {children}
    </header>
  );
}
