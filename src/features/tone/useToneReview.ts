"use client";

import { useEffect, useRef, useState } from "react";

import { reviewToneAction } from "./actions";
import type { ToneTarget } from "./model";
import { useToneMode } from "./ToneProvider";

/**
 * 톤앤매너 검토 훅.
 *
 * ⚠️ 응답 대기 중에도 다이얼로그를 닫을 수 있어야 한다 (#277). 이전에는 `useTransition` 의
 *    `isPending` 을 그대로 외부에 노출해 호출부가 X·onOpenChange·버튼 모두 그걸로 가드했는데,
 *    AI 응답이 길면 30초까지 창이 잠기는 문제가 있었다. 이제 **요청 시퀀스 번호** 로 늦게 도착한
 *    응답을 무시하고, 외부에는 `isReviewing` 만 노출한다 (버튼 disable 용). 호출부는 더 이상
 *    "응답 올 때까지 닫지 못하게" 막지 않는다. `cancel()` 로 명시적 취소도 가능.
 *
 * ⚠️ Server Action 특성상 BE 응답은 끝까지 흐르고 결과만 버려진다. AbortController 미지원.
 */
export function useToneReview(
  target: ToneTarget,
  value: string,
  maxLength: number,
  onApply: (text: string) => void,
) {
  const mode = useToneMode();
  const [isReviewing, setIsReviewing] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [result, setResult] = useState<{
    original: string;
    suggestion: string;
    needsChange: boolean;
  } | null>(null);
  const [error, setError] = useState<string>();
  const latest = useRef(value);
  latest.current = value;
  const mounted = useRef(true);
  const reqSeq = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const unavailable = mode === null || mode === "OFF";
  const hasChanged = Boolean(result && result.original !== value);

  function review() {
    if (isReviewing || unavailable || !value.trim()) return;
    const original = value;
    const seq = ++reqSeq.current;
    setIsOpen(true);
    setError(undefined);
    setResult(null);
    setIsReviewing(true);
    void (async () => {
      try {
        const response = await reviewToneAction(target, original, maxLength);
        // 늦게 도착한 응답은 버린다 — 사용자가 이미 닫았거나 다음 요청을 시작한 상태일 수 있다.
        if (!mounted.current || reqSeq.current !== seq) return;
        if (!response.ok) setError(response.error);
        else if (response.suggestion.length > maxLength)
          setError("제안이 입력 가능한 길이를 넘었어요. 원문을 줄인 뒤 다시 검토해 주세요.");
        else
          setResult({
            original,
            suggestion: response.suggestion,
            needsChange: response.needsChange,
          });
      } catch {
        if (mounted.current && reqSeq.current === seq)
          setError("검토하지 못했어요. 원문을 유지하고 다시 시도해 주세요.");
      } finally {
        if (mounted.current && reqSeq.current === seq) setIsReviewing(false);
      }
    })();
  }

  /** 명시적 취소 — 다이얼로그 닫기와 함께 쓴다. 이후 도착한 응답은 seq 가 어긋나 무시된다. */
  function cancel() {
    reqSeq.current += 1;
    setIsReviewing(false);
    setResult(null);
    setError(undefined);
    setIsOpen(false);
  }

  function apply() {
    if (!result?.needsChange || unavailable || isReviewing) return;
    if (latest.current !== result.original) {
      setError("원문이 변경됐어요. 다시 검토해 주세요.");
      return;
    }
    onApply(result.suggestion);
    setIsOpen(false);
  }
  return {
    mode,
    unavailable,
    hasChanged,
    isReviewing,
    isOpen,
    setIsOpen,
    result,
    error,
    review,
    apply,
    cancel,
  };
}
