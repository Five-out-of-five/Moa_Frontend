"use client";

import { Client, type StompSubscription } from "@stomp/stompjs";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

type Listener = (body: string, generation: number) => void;
type Connection = "disabled" | "connecting" | "connected" | "reconnecting";

interface Realtime {
  connection: Connection;
  connectionGeneration: number;
  subscribe: (destination: string, listener: Listener) => () => void;
  publish: (destination: string, payload: object) => void;
}

const RealtimeContext = createContext<Realtime | null>(null);

export function useRealtime() {
  return useContext(RealtimeContext);
}

export function RealtimeProvider({ enabled, local, url, children }: {
  enabled: boolean;
  local: boolean;
  url: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const socket = useRef<Client | null>(null);
  const destinations = useRef(new Map<string, Set<Listener>>());
  const subscriptions = useRef(new Map<string, StompSubscription>());
  const generation = useRef(0);
  const [connection, setConnection] = useState<Connection>(enabled ? "connecting" : "disabled");
  const [connectionGeneration, setConnectionGeneration] = useState(0);

  const attach = useCallback((destination: string) => {
    const client = socket.current;
    if (!client?.connected || subscriptions.current.has(destination)) return;
    subscriptions.current.set(destination, client.subscribe(destination, ({ body }) => {
      for (const listener of destinations.current.get(destination) ?? []) listener(body, generation.current);
    }));
  }, []);

  const subscribe = useCallback((destination: string, listener: Listener) => {
    const listeners = destinations.current.get(destination) ?? new Set<Listener>();
    destinations.current.set(destination, listeners);
    listeners.add(listener);
    attach(destination);
    return () => {
      listeners.delete(listener);
      if (listeners.size || destinations.current.get(destination) !== listeners) return;
      destinations.current.delete(destination);
      if (socket.current?.connected) subscriptions.current.get(destination)?.unsubscribe();
      subscriptions.current.delete(destination);
    };
  }, [attach]);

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
    const activeSubscriptions = subscriptions.current;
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
          // 다음 연결에 현재 세션을 다시 사용한다.
        }
      },
      onConnect: () => {
        if (lifetime.signal.aborted) return;
        shouldRefresh = refreshed = false;
        activeSubscriptions.clear();
        generation.current += 1;
        for (const destination of destinations.current.keys()) attach(destination);
        setConnectionGeneration(generation.current);
        setConnection("connected");
        if (generation.current > 1) router.refresh();
      },
      onStompError: () => {
        if (lifetime.signal.aborted) return;
        if (!client.connected) shouldRefresh = true;
        else router.refresh();
        setConnection("reconnecting");
        client.forceDisconnect();
      },
      onWebSocketClose: () => {
        if (lifetime.signal.aborted) return;
        activeSubscriptions.clear();
        setConnection("reconnecting");
      },
    });
    socket.current = client;
    client.activate();
    return () => {
      lifetime.abort();
      activeSubscriptions.clear();
      if (socket.current === client) socket.current = null;
      void client.deactivate({ force: true });
    };
  }, [attach, enabled, local, router, url]);

  const value = useMemo(() => ({ connection, connectionGeneration, subscribe, publish }), [connection, connectionGeneration, subscribe, publish]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}
