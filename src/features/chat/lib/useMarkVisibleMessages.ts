"use client";

import { useEffect, useRef } from "react";

import { markReadAction } from "../message-actions";

export function useMarkVisibleMessages(roomId: number | undefined, channelId: number | undefined, messageId: number) {
  const lastRead = useRef({ channelId, messageId: 0 });
  useEffect(() => {
    if (roomId === undefined || channelId === undefined || messageId <= 0) return;
    const prior = lastRead.current.channelId === channelId ? lastRead.current.messageId : 0;
    if (prior >= messageId) return;

    let active = true;
    let timeout: number | undefined;
    const schedule = () => {
      window.clearTimeout(timeout);
      if (document.visibilityState !== "visible") return;
      timeout = window.setTimeout(() => {
        void markReadAction({ roomId, channelId, lastReadMessageId: messageId }).then((result) => {
          if (active && result.kind === "ok") lastRead.current = { channelId, messageId };
        }).catch(() => {});
      }, 1_000);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [roomId, channelId, messageId]);
}
