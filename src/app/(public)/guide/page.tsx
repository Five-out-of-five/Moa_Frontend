import { ArrowRight, ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { MoaLogo } from "@/components/common/MoaLogo";
import { Button } from "@/components/ui/button";
import { getFeedbackFormUrl } from "@/lib/feedback";

import { guideFeatures, guideQuestions, guideSteps, guideTerms } from "./content";

export const metadata: Metadata = { title: "MOA 시작 가이드", robots: { index: false } };

const guideContents = [
  { id: "terms", title: "기본 용어" },
  ...guideSteps,
  { id: "features", title: "다른 기능 둘러보기" },
  { id: "faq", title: "자주 묻는 질문" },
];

export default function GuidePage() {
  const feedbackUrl = getFeedbackFormUrl();
  return (
    <div className="bg-background min-h-dvh">
      <header className="bg-surface border-border border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link href="/" aria-label="MOA 홈" className="focus-visible:ring-ring rounded-sm focus-visible:ring-2"><MoaLogo /></Link>
          <Button asChild size="sm"><Link href="/workspaces">워크스페이스로 <ArrowRight aria-hidden="true" /></Link></Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 pt-9 pb-24 sm:px-8 sm:pt-14">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">MOA 시작 가이드</h1>
        <p className="text-muted-foreground mt-3 max-w-2xl leading-relaxed break-keep">
          팀의 의견과 회의 기록을 한곳에 모아 보세요. 워크스페이스를 만들고 팀원을 초대하는 것부터 첫 회의 내용을 할 일로 옮기는 방법까지 안내해요.
        </p>

        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
          <nav id="guide-contents" tabIndex={-1} aria-labelledby="guide-contents-title" className="border-border bg-card scroll-mt-4 rounded-xl border p-4 lg:sticky lg:top-5">
            <h2 id="guide-contents-title" className="font-semibold">목차</h2>
            <ul className="mt-2 flex flex-wrap gap-x-4 lg:flex-col lg:gap-0">
              {guideContents.map(({ id, title }) => (
                <li key={id}><a href={`#${id}`} className="text-muted-foreground hover:text-primary focus-visible:ring-ring inline-block rounded-sm py-1.5 text-sm hover:underline focus-visible:ring-2">{title}</a></li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0 space-y-8 sm:space-y-10">
            <section id="terms" aria-labelledby="guide-terms-title" className="scroll-mt-5">
              <h2 id="guide-terms-title" className="text-xl font-bold">기본 용어</h2>
              <dl className="border-border bg-card divide-border mt-3 divide-y rounded-xl border">
                {guideTerms.map(([term, description]) => (
                  <div key={term} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
                    <dt className="font-semibold">{term}</dt>
                    <dd className="text-muted-foreground">{description}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {guideSteps.map(({ id, title, steps }, index) => (
              <section key={id} id={id} aria-labelledby={`guide-${id}-title`} className="border-border scroll-mt-5 border-t pt-6">
                <h2 id={`guide-${id}-title`} className="text-xl font-bold break-keep">{index + 1}단계. {title}</h2>
                <ol className="text-muted-foreground marker:text-primary mt-3 list-decimal space-y-2 pl-6 text-sm leading-relaxed break-keep">
                  {steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
              </section>
            ))}

            <section id="features" aria-labelledby="guide-features-title" className="border-border scroll-mt-5 border-t pt-6">
              <h2 id="guide-features-title" className="text-xl font-bold">다른 기능 둘러보기</h2>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                {guideFeatures.map(([feature, description]) => (
                  <div key={feature} className="border-border bg-card rounded-xl border p-4 text-sm">
                    <dt className="font-semibold">{feature}</dt>
                    <dd className="text-muted-foreground mt-1.5 leading-relaxed break-keep">{description}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section id="faq" aria-labelledby="guide-faq-title" className="border-border scroll-mt-5 border-t pt-6">
              <h2 id="guide-faq-title" className="text-xl font-bold">자주 묻는 질문</h2>
              <div className="border-border bg-card divide-border mt-3 divide-y rounded-xl border">
                {guideQuestions.map(([question, answer]) => (
                  <details key={question} className="group px-4 py-3">
                    <summary className="focus-visible:ring-ring flex cursor-pointer list-none items-start justify-between gap-3 rounded-sm text-sm font-semibold focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
                      {question}<ChevronDown aria-hidden="true" className="text-muted-foreground size-4 shrink-0 group-open:rotate-180" />
                    </summary>
                    <p className="text-muted-foreground mt-2 text-sm leading-relaxed break-keep">{answer}</p>
                  </details>
                ))}
              </div>
            </section>
            {feedbackUrl && (
              <div className="border-border border-t pt-6">
                <Button asChild variant="outline">
                  <a href={feedbackUrl} target="_blank" rel="noopener noreferrer">의견 보내기</a>
                </Button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
