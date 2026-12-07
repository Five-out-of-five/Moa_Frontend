"use client";

import { Send } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useRoomRealtime } from "@/features/realtime/RoomRealtimeProvider";
import { ToneReview } from "@/features/tone/ToneReview";
import { cn } from "@/lib/utils";

interface Props {
  /** placeholder — 채널은 "제품-논의 채널에 메시지 보내기", DM 은 "이주은 님에게 메시지 보내기" 류. */
  placeholder: string;
  /** 비활성 안내 — 읽기 전용 채널이거나 상대가 탈퇴한 DM 등. 메시지는 있지만 입력은 막을 때. */
  disabledReason?: string;
  /** 전송 핸들러. 로컬 낙관적 추가는 상위가 책임진다. */
  onSend(content: string): void;
  toneTarget?: { kind: "CHAT"; roomId: number; channelId: number };
  /**
   * 타이핑 발행 대상 — BE `/app/channels/{channelId}/typing`. channelId 가 들어오면 입력
   * 중에 true, 멈추거나 clear/blur/언마운트 시 false 를 발행. DM 은 BE 가 typing 을 보내지
   * 않는 곳이 있어 호출부가 넘겨 주지 않으면 조용히 비활성화.
   */
  typingChannelId?: number;
}

/** typing publish 주기 — true 를 이 간격으로 다시 보내 "아직 타이핑 중" 유지, 멈추면 false. */
const TYPING_IDLE_MS = 3_000;
const TYPING_REFRESH_MS = 2_000;

const MAX_LENGTH = 2000;

/**
 * 메시지 입력창 — 멀티라인 textarea + 전송.
 *
 * ⚠️ 전송 규칙 (Figma Make):
 *   - **Enter** → 전송 (단, IME 조합 중이면 무시 — 한글 입력 끝맺음까지 "Enter" 가 두 번 들어옴)
 *   - **Shift+Enter** → 줄바꿈
 *   - 공백만 있는 메시지는 전송 금지
 */
export function MessageComposer({ placeholder, disabledReason, onSend, toneTarget, typingChannelId }: Props) {
  const [value, setValue] = useState("");
  const [isComposing, setIsComposing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const disabled = Boolean(disabledReason);
  const canSend = !disabled && value.trim().length > 0;

  const realtime = useRoomRealtime();
  // 현재 publish 된 typing 상태. publish 중복 호출을 막기 위한 ref — rerender 를 유발하지 않는다.
  const typingState = useRef(false);
  // 입력이 멈춘 걸 감지하기 위한 idle 타이머. keystroke 마다 리셋.
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // "아직 타이핑 중" 리프레시 — 수신 측이 네트워크 손실로 state 를 잃어버려도 다시 복구되도록.
  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTypingTimers = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (refreshTimerRef.current) {
      clearInterval(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const setTyping = useCallback(
    (next: boolean) => {
      if (!realtime || typingChannelId === undefined) return;
      // publish 가 같은 값으로 반복 호출되지 않도록 ref 로 가드. true → true 는 refresh 타이머가 담당.
      if (typingState.current === next) return;
      typingState.current = next;
      realtime.publish(`/app/channels/${typingChannelId}/typing`, { typing: next });
      if (next) {
        // refresh: 상대방이 네트워크 손실로 "true" 를 놓쳤을 때 복구.
        if (!refreshTimerRef.current) {
          refreshTimerRef.current = setInterval(() => {
            if (!typingState.current || !realtime || typingChannelId === undefined) return;
            realtime.publish(`/app/channels/${typingChannelId}/typing`, { typing: true });
          }, TYPING_REFRESH_MS);
        }
      } else {
        // 타이핑 종료 — refresh 타이머도 멈춘다.
        if (refreshTimerRef.current) {
          clearInterval(refreshTimerRef.current);
          refreshTimerRef.current = null;
        }
      }
    },
    [realtime, typingChannelId],
  );

  const bumpTyping = useCallback(() => {
    setTyping(true);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      setTyping(false);
    }, TYPING_IDLE_MS);
  }, [setTyping]);

  // 언마운트 시에는 반드시 false 를 쏴 준다 — 다른 채널로 이동했는데 수신자 UI 에
  // "입력 중" 이 남아 있으면 오해.
  useEffect(() => {
    return () => {
      if (typingState.current) {
        setTyping(false);
      }
      stopTypingTimers();
    };
  }, [setTyping, stopTypingTimers]);

  const handleSend = () => {
    if (!canSend) return;
    onSend(value.trim());
    setValue("");
    // 전송 직후엔 "타이핑 중" 이 아니므로 즉시 false. idle 타이머도 리셋.
    setTyping(false);
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    // 포커스 유지 — 연속 전송 UX.
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter") return;
    if (e.shiftKey) return; // Shift+Enter 는 줄바꿈 유지
    // 한글 IME 조합 중엔 Enter 가 조합 완료 역할이라 전송하지 않는다 (CodeRabbit 류 리스크).
    if (isComposing || e.nativeEvent.isComposing) return;
    e.preventDefault();
    handleSend();
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value.slice(0, MAX_LENGTH);
    setValue(next);
    // 완전히 비면 "입력 중" 으로 보낼 이유 없음.
    if (next.trim().length === 0) {
      setTyping(false);
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    } else {
      bumpTyping();
    }
  };

  const handleBlur = () => {
    // 입력창을 벗어나면 즉시 false — 다른 사람 UI 에서 "입력 중" 이 길게 남지 않도록.
    setTyping(false);
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  };

  return (
    <div className="border-border bg-surface mx-auto w-full max-w-[720px] rounded-[var(--radius-card)] border px-3 pb-2 pt-2 shadow-sm">
      <Textarea
        ref={textareaRef}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onCompositionStart={() => setIsComposing(true)}
        onCompositionEnd={() => setIsComposing(false)}
        placeholder={disabledReason ?? placeholder}
        disabled={disabled}
        rows={2}
        aria-label="메시지 입력"
        className={cn(
          // ⚠️ 공용 Textarea 에 `field-sizing-content` 가 걸려 있어 `rows={2}` 는 상한이
          //    아니다. 100줄 붙여넣기 같은 입력이 들어오면 textarea 가 화면 높이를 넘어
          //    메시지 목록을 삼키므로 `max-h` 와 세로 스크롤로 상한을 건다 (CodeRabbit).
          "min-h-[2.75rem] max-h-32 resize-none overflow-y-auto border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0",
          disabled && "cursor-not-allowed",
        )}
      />
      <div className="mt-1 flex items-center justify-between">
        <div className="text-muted-foreground inline-flex items-center gap-1">
          {toneTarget && <ToneReview target={toneTarget} value={value} onApply={setValue} maxLength={MAX_LENGTH} disabled={disabled} />}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground hidden text-[11px] sm:inline">
            {disabled
              ? disabledReason
              : "Enter 로 전송 · Shift+Enter 로 줄바꿈"}
          </span>
          <Button
            type="button"
            size="sm"
            onClick={handleSend}
            disabled={!canSend}
            aria-label="메시지 전송"
            className="h-8"
          >
            <Send className="size-3.5" />
            보내기
          </Button>
        </div>
      </div>
    </div>
  );
}

