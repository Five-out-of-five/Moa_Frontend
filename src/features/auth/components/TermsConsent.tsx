"use client";

import { ArrowRight, ExternalLink } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

import { completeMockSignupAction } from "../actions";
import { BETA_PRIVACY_RETENTION_NOTICE } from "../consent-copy";

const REQUIRED_CONSENTS = [
  { id: "ageConfirmed", label: "만 14세 이상입니다" },
  { id: "terms", label: "서비스 이용약관에 동의합니다", href: "/terms", document: "서비스 이용약관" },
  { id: "privacy", label: "개인정보 수집·이용에 동의합니다", href: "/privacy", document: "개인정보 처리방침" },
] as const;

const EMPTY_CONSENTS = { ageConfirmed: false, terms: false, privacy: false };

export function TermsConsent({ ticket, next, defaultName }: { ticket: string; next?: string; defaultName: string }) {
  const nameId = useId();
  const consentId = useId();
  const [name, setName] = useState(defaultName);
  const [consents, setConsents] = useState(EMPTY_CONSENTS);
  const [result, action, pending] = useActionState(completeMockSignupAction.bind(null, ticket, next), {});
  const hasAcceptedAll = REQUIRED_CONSENTS.every(({ id }) => consents[id]);

  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      if (pending || !hasAcceptedAll) return;
      const data = new FormData(event.currentTarget);
      startTransition(() => action(data));
    }} className="grid gap-3">
      <div className="grid gap-2 text-left text-sm font-medium">
        <label htmlFor={nameId}>기본 이름</label>
        <Input id={nameId} name="name" value={name} onChange={(event) => setName(event.target.value)} readOnly={pending} required minLength={2} maxLength={20} aria-invalid={Boolean(result.nameError)} aria-describedby={result.nameError ? `${nameId}-error` : undefined} />
        {result.nameError && <p id={`${nameId}-error`} role="alert" className="text-destructive text-sm">{result.nameError}</p>}
      </div>
      <fieldset disabled={pending} className="rounded-card border-border bg-card text-card-foreground min-w-0 divide-y border">
        <legend className="sr-only">필수 약관 동의</legend>
        <div className="flex min-h-11 items-center gap-3 px-3 py-2">
          <Checkbox
            id={`${consentId}-all`}
            checked={hasAcceptedAll}
            onCheckedChange={(checked) => {
              const accepted = checked === true;
              setConsents({ ageConfirmed: accepted, terms: accepted, privacy: accepted });
            }}
          />
          <label htmlFor={`${consentId}-all`} className="flex-1 cursor-pointer text-sm font-semibold">전체 동의합니다</label>
        </div>
        {REQUIRED_CONSENTS.map((consent) => {
          const id = `${consentId}-${consent.id}`;
          return (
            <div key={consent.id} className="px-3 py-2 text-left">
              <div className="flex min-h-7 items-center gap-3">
                <Checkbox
                  id={id}
                  name={consent.id}
                  required
                  checked={consents[consent.id]}
                  aria-describedby={consent.id === "terms" ? undefined : `${id}-description`}
                  onCheckedChange={(checked) => setConsents((current) => ({ ...current, [consent.id]: checked === true }))}
                />
                <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer text-sm font-medium">
                  <span className="text-primary mr-1 text-xs">필수</span>{consent.label}
                </label>
                {"href" in consent && (
                  <Button asChild variant="ghost" size="sm" className="text-muted-foreground shrink-0">
                    <Link href={consent.href} target="_blank" rel="noopener noreferrer" aria-label={`${consent.document} 전문 보기 (새 탭)`}>
                      보기 <ExternalLink aria-hidden="true" />
                    </Link>
                  </Button>
                )}
              </div>
              {consent.id === "ageConfirmed" && (
                <p id={`${id}-description`} className="text-muted-foreground ml-7 mt-1 text-xs">만 14세 미만은 모아에 가입할 수 없습니다.</p>
              )}
              {consent.id === "privacy" && (
                <ul id={`${id}-description`} className="text-muted-foreground ml-7 mt-1 space-y-1 text-xs leading-relaxed break-keep">
                  <li><strong>수집 항목</strong> · 소셜 계정 고유 식별자, 이메일, 이름</li>
                  <li><strong>수집 목적</strong> · 회원 식별과 가입 관리, 서비스 제공, 부정 이용 방지</li>
                  <li><strong>보유 기간</strong> · {BETA_PRIVACY_RETENTION_NOTICE}</li>
                  <li>동의를 거부할 수 있으며, 거부하면 회원 가입을 할 수 없습니다.</li>
                </ul>
              )}
            </div>
          );
        })}
      </fieldset>

      {result.error && <p role="alert" className="text-destructive text-sm">{result.error}</p>}
      {result.traceId && <p className="text-muted-foreground text-xs">오류 확인 번호: {result.traceId}</p>}
      <Button
        type="submit"
        className="rounded-control h-11 w-full"
        disabled={!hasAcceptedAll || pending}
      >
        {pending ? "처리 중…" : "계속하기"} <ArrowRight aria-hidden="true" />
      </Button>
    </form>
  );
}
