"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo } from "react";

import { useRealtime } from "./RealtimeProvider";
import { parsePresenceEvent, parseRoomEvent, type PresenceEvent, type RoomEvent } from "./room-event";

const RoomContext = createContext<number | null>(null);

export function RoomRealtimeProvider({ roomId, children }: { roomId: number; children: ReactNode }) {
  const subscribe = useRealtime()?.subscribe;
  useEffect(() => subscribe?.(`/topic/rooms/${roomId}`, () => {}), [roomId, subscribe]);
  return <RoomContext.Provider value={roomId}>{children}</RoomContext.Provider>;
}

export function useChannelListener() {
  const subscribe = useRealtime()?.subscribe;
  return useCallback((channelId: number, listener: (event: RoomEvent) => void) => (
    subscribe?.(`/topic/channels/${channelId}`, (body) => {
      const event = parseRoomEvent(body);
      if (event) listener(event);
    }) ?? (() => {})
  ), [subscribe]);
}

export function useRoomRealtime() {
  const roomId = useContext(RoomContext);
  const realtime = useRealtime();
  const subscribe = realtime?.subscribe;
  const listen = useCallback((listener: (event: RoomEvent) => void) => (
    subscribe?.(`/topic/rooms/${roomId}`, (body) => {
      const event = parseRoomEvent(body);
      if (event) listener(event);
    }) ?? (() => {})
  ), [roomId, subscribe]);
  const listenPresence = useCallback((listener: (event: PresenceEvent, generation: number) => void) => (
    subscribe?.(`/topic/rooms/${roomId}/presence`, (body, generation) => {
      const event = parsePresenceEvent(body);
      if (event) listener(event, generation);
    }) ?? (() => {})
  ), [roomId, subscribe]);
  return useMemo(
    () => roomId === null || !realtime ? null : { ...realtime, listen, listenPresence },
    [roomId, realtime, listen, listenPresence],
  );
}
