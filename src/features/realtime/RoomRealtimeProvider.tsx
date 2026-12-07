"use client";

import { Client, type StompSubscription } from "@stomp/stompjs";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";

import { parsePresenceEvent, parseRoomEvent, type PresenceEvent, type RoomEvent } from "./room-event";

type Listener = (event: RoomEvent) => void;
type PresenceListener = (event: PresenceEvent, generation: number) => void;
type ChannelListener = (event: RoomEvent) => void;
type Connection = "disabled" | "connecting" | "connected" | "reconnecting";
type RoomRealtime = {
  connection: Connection;
  connectionGeneration: number;
  listen: (listener: Listener) => () => void;
  listenPresence: (listener: PresenceListener) => () => void;
  /**
   * `/topic/channels/{channelId}` 를 구독한다. BE 는 같은 토픽에 메시지(MESSAGE_CREATED/UPDATED/DELETED),
   * 채널(CHANNEL_UPDATED/DELETED), 참여자(MEMBER_JOINED/INVITED/LEFT) 이벤트를 모두 발행.
   * 같은 채널에 여러 listener 등록 가능. 반환 함수로 해제.
   */
  listenChannel: (channelId: number, listener: ChannelListener) => () => void;
  publish: (destination: string, payload: object) => void;
};

const RoomRealtimeContext = createContext<RoomRealtime | null>(null);

export function useRoomRealtime() {
  return useContext(RoomRealtimeContext);
}

export function RoomRealtimeProvider({ roomId, enabled, url, local, children }: {
  roomId: number; enabled: boolean; url: string | null; local: boolean; children: ReactNode;
}) {
  const [connection, setConnection] = useState<Connection>(enabled ? "connecting" : "disabled");
  const [connectionGeneration, setConnectionGeneration] = useState(0);
  const socket = useRef<Client | null>(null);
  const listeners = useRef(new Set<Listener>());
  const presenceListeners = useRef(new Set<PresenceListener>());
  const presenceSubscription = useRef<StompSubscription | null>(null);
  const channelListeners = useRef(new Map<number, Set<ChannelListener>>());
  const channelSubscriptions = useRef(new Map<number, StompSubscription>());
  const generation = useRef(0);

  const listen = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => { listeners.current.delete(listener); };
  }, []);

  const subscribePresence = useCallback(() => {
    const client = socket.current;
    if (!client?.connected || presenceSubscription.current || !presenceListeners.current.size) return;
    const currentGeneration = generation.current;
    presenceSubscription.current = client.subscribe(`/topic/rooms/${roomId}/presence`, ({ body }) => {
      const event = parsePresenceEvent(body);
      if (event) for (const listener of presenceListeners.current) listener(event, currentGeneration);
    });
  }, [roomId]);

  const listenPresence = useCallback((listener: PresenceListener) => {
    presenceListeners.current.add(listener);
    subscribePresence();
    return () => {
      presenceListeners.current.delete(listener);
      if (presenceListeners.current.size) return;
      if (socket.current?.connected) presenceSubscription.current?.unsubscribe();
      presenceSubscription.current = null;
    };
  }, [subscribePresence]);

  const subscribeChannel = useCallback((channelId: number) => {
    const client = socket.current;
    if (!client?.connected || channelSubscriptions.current.has(channelId)) return;
    channelSubscriptions.current.set(
      channelId,
      client.subscribe(`/topic/channels/${channelId}`, ({ body }) => {
        const event = parseRoomEvent(body);
        if (!event) return;
        for (const listener of channelListeners.current.get(channelId) ?? []) {
          listener(event);
        }
      }),
    );
  }, []);

  const listenChannel = useCallback(
    (channelId: number, listener: ChannelListener) => {
      let set = channelListeners.current.get(channelId);
      if (!set) {
        set = new Set();
        channelListeners.current.set(channelId, set);
      }
      set.add(listener);
      subscribeChannel(channelId);
      return () => {
        const current = channelListeners.current.get(channelId);
        if (!current) return;
        current.delete(listener);
        if (current.size) return;
        channelListeners.current.delete(channelId);
        // STOMP 소켓이 살아 있을 때만 unsubscribe 를 보낸다 — 끊긴 뒤의 call 은 예외.
        if (socket.current?.connected) {
          channelSubscriptions.current.get(channelId)?.unsubscribe();
        }
        channelSubscriptions.current.delete(channelId);
      };
    },
    [subscribeChannel],
  );

  const publish = useCallback((destination: string, payload: object) => {
    const client = socket.current;
    if (client?.connected) client.publish({ destination, body: JSON.stringify(payload) });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const { protocol, host, hostname } = window.location;
    const scheme = protocol === "https:" ? "wss:" : "ws:";
    const brokerURL = url ?? (local ? `${scheme}//${hostname}:8080/ws` : `${scheme}//${host}/ws`);
    const lifetime = new AbortController();
    let shouldRefresh = false;
    let refreshed = false;
    const client = new Client({
      brokerURL,
      heartbeatOutgoing: 20_000,
      heartbeatIncoming: 20_000,
      connectionTimeout: 10_000,
      reconnectDelay: 5_000,
      beforeConnect: async () => {
        if (!shouldRefresh || refreshed || lifetime.signal.aborted) return;
        try {
          const response = await fetch("/api/auth/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ returnPath: window.location.pathname + window.location.search }),
            signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)]),
          });
          refreshed = response.ok || response.status === 401 || response.status === 403;
        } catch {
          // 다음 연결에서 아직 유효한 쿠키를 먼저 시도한다.
        }
      },
      onConnect: () => {
        if (lifetime.signal.aborted) return;
        shouldRefresh = refreshed = false;
        generation.current += 1;
        client.subscribe(`/topic/rooms/${roomId}`, ({ body }) => {
          const event = parseRoomEvent(body);
          if (event) for (const listener of listeners.current) listener(event);
        });
        subscribePresence();
        // 재연결 시: 이전 구독 핸들은 끊긴 WebSocket 에 묶여 있어 무효. 지우고 현재 등록된
        // listener 가 있는 채널만 다시 구독한다.
        channelSubscriptions.current.clear();
        for (const channelId of channelListeners.current.keys()) {
          subscribeChannel(channelId);
        }
        setConnection("connected");
        setConnectionGeneration(generation.current);
      },
      onStompError: () => {
        if (lifetime.signal.aborted) return;
        if (!client.connected) shouldRefresh = true;
        setConnection("reconnecting");
        client.forceDisconnect();
      },
      onWebSocketClose: () => {
        if (lifetime.signal.aborted) return;
        presenceSubscription.current = null;
        channelSubscriptions.current.clear();
        setConnection("reconnecting");
      },
    });
    socket.current = client;
    client.activate();
    // ref 를 effect scope 로 캡처 — cleanup 시점에 Map/Ref 인스턴스가 새 Client 로 교체되었을
    // 가능성을 React Hook lint 가 걱정하지만, Map 자체는 재할당되지 않으므로 해당 캡처가 안전.
    const channelSubs = channelSubscriptions.current;
    return () => {
      lifetime.abort();
      if (socket.current === client) {
        presenceSubscription.current = null;
        channelSubs.clear();
        socket.current = null;
      }
      void client.deactivate({ force: true });
    };
  }, [enabled, local, roomId, subscribeChannel, subscribePresence, url]);

  return <RoomRealtimeContext.Provider value={{ connection, connectionGeneration, listen, listenPresence, listenChannel, publish }}>
    {children}
  </RoomRealtimeContext.Provider>;
}
