import { ArrowDown, ArrowRight, Grip, Lightbulb, ListTodo, MoveDiagonal, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { MoaLogo } from "@/components/common/MoaLogo";
import { Button } from "@/components/ui/button";
import { DashboardPreview } from "@/features/landing/DashboardPreview";

import ideaWidgetScreenshot from "../../public/moa-idea-widget-example.jpg";

export const metadata: Metadata = {
  title: "MOA · 회고에서 다음 할 일까지",
  description: "회고에서 나온 아이디어를 카드로 남기고 업무와 투표로 이어가세요. MOA는 팀의 협업을 한 워크스페이스에 모읍니다.",
};

const FEATURES = [
  {
    icon: Lightbulb,
    title: "아이디어 보드",
    description: "회고를 시작하면 팀원들이 좋았던 점이나 개선할 점을 각자 카드로 남길 수 있어요. 댓글과 리액션으로 의견을 나누고 회고가 끝난 뒤에도 지난 회차에서 논의한 내용을 다시 볼 수 있어요.",
  },
  {
    icon: ListTodo,
    title: "업무와 투표",
    description: "실행하기로 한 아이디어는 업무로 바꿔 담당자와 마감일을 정하세요. 여러 의견 중 하나를 골라야 할 때는 안건 카드를 투표로 전환해 팀의 의견을 모을 수 있어요.",
  },
  {
    icon: Sparkles,
    title: "AI 회의 요약",
    description: "회차에 쌓인 카드의 주요 내용을 AI로 요약할 수 있어요. 생성된 요약을 읽고 필요한 부분을 직접 수정한 뒤 팀원들이 다시 볼 수 있도록 아이디어 보드에 카드로 저장하세요.",
  },
];

export default function HomePage() {
  return (
    <div className="bg-background text-foreground min-h-dvh">
      <header className="border-border bg-surface border-b">
        <nav aria-label="주 메뉴" className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link href="/" aria-label="MOA 홈" className="focus-visible:ring-ring shrink-0 rounded-sm focus-visible:ring-2 focus-visible:ring-offset-2">
            <MoaLogo />
          </Link>
          <div className="flex items-center gap-4 sm:gap-7">
            <Button asChild size="sm" variant="outline">
              <Link href="/login">로그인</Link>
            </Button>
          </div>
        </nav>
      </header>

      <main>
        <section aria-labelledby="landing-title" className="from-surface via-background to-secondary/70 bg-linear-to-br">
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12 lg:py-20">
            <div className="min-w-0">
              <h1 id="landing-title" className="text-[clamp(2rem,4.4vw,4.25rem)] leading-[1.13] font-extrabold tracking-tight break-keep">
                팀의 아이디어부터<br />
                다음 할 일까지<br />
                <span className="text-brand">한곳에 모아</span>
              </h1>
              <p className="text-muted-foreground mt-5 max-w-lg text-base leading-relaxed break-keep sm:text-lg">
                <strong className="text-foreground font-semibold">MOA(Mind On Agile)</strong>는 팀 회고와 후속 업무를 한 워크스페이스에서 관리하는 협업 도구예요. 회고에서 모은 의견을 바탕으로 다음 할 일을 정하고 팀 대시보드에서 진행 상황을 확인할 수 있어요.
              </p>
              <div className="mt-7 flex flex-wrap gap-2.5">
                <Button asChild size="lg">
                  <Link href="/login">시작하기 <ArrowRight aria-hidden="true" /></Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="#features">기능 둘러보기 <ArrowDown aria-hidden="true" /></Link>
                </Button>
              </div>
            </div>

            <div className="relative min-w-0">
              <div aria-hidden="true" className="pointer-events-none absolute -inset-x-2 -inset-y-4 [background-image:radial-gradient(var(--accent-teal)_1px,transparent_1px)] [background-size:16px_16px] opacity-20 sm:-inset-4" />
              <DashboardPreview />
            </div>
          </div>
        </section>

        <section id="features" aria-labelledby="features-title" className="border-border bg-surface scroll-mt-6 border-y">
          <div className="mx-auto max-w-7xl px-5 py-11 sm:px-8 sm:py-14">
            <h2 id="features-title" className="text-2xl font-bold tracking-tight break-keep sm:text-3xl">회고에서 나온 의견을 다음 할 일로</h2>
            <p className="text-muted-foreground mt-3 mb-6 max-w-2xl text-sm leading-relaxed break-keep sm:text-base">
              예를 들어 회고에서 ‘첫 화면 안내가 길어요’라는 의견이 나오면 카드로 남겨 보세요.
              <br />
              팀원들과 어떤 문구를 줄일지 논의하고 정한 내용을 담당자와 마감일이 있는 업무로 이어갈 수 있어요.
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, description }) => (
                <article key={title} className="border-border bg-background/60 rounded-xl border p-5">
                  <div className="flex items-center gap-3">
                    <span className="bg-secondary text-primary grid size-9 shrink-0 place-items-center rounded-lg">
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <h3 className="font-semibold">{title}</h3>
                  </div>
                  <p className="text-muted-foreground mt-3 text-sm leading-relaxed break-keep">{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="widget-layout" aria-labelledby="widget-layout-title" className="bg-secondary/50 scroll-mt-6">
          <div className="mx-auto grid max-w-7xl items-center gap-8 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-14">
            <div>
              <h2 id="widget-layout-title" className="text-2xl font-bold tracking-tight break-keep sm:text-3xl">대시보드 위젯 배치</h2>
              <p className="text-muted-foreground mt-3 leading-relaxed break-keep">PC에서 자주 보는 위젯을 원하는 위치에 놓고 크기도 조절할 수 있어요.</p>
              <dl className="mt-6 space-y-4 text-sm">
                <div className="grid grid-cols-[2.25rem_1fr] gap-x-3">
                  <dt className="contents">
                    <span className="bg-card text-primary row-span-2 grid size-9 place-items-center rounded-lg"><Grip aria-hidden="true" className="size-4" /></span>
                    <span className="font-semibold">위치 옮기기</span>
                  </dt>
                  <dd className="text-muted-foreground col-start-2 leading-relaxed break-keep">위젯 제목 옆의 점 모양 손잡이를 잡고 원하는 자리로 드래그하세요.</dd>
                </div>
                <div className="grid grid-cols-[2.25rem_1fr] gap-x-3">
                  <dt className="contents">
                    <span className="bg-card text-primary row-span-2 grid size-9 place-items-center rounded-lg"><MoveDiagonal aria-hidden="true" className="size-4" /></span>
                    <span className="font-semibold">크기 조절하기</span>
                  </dt>
                  <dd className="text-muted-foreground col-start-2 leading-relaxed break-keep">위젯 왼쪽 아래의 대각선 화살표를 잡고 드래그하세요.</dd>
                </div>
              </dl>
              <p className="text-muted-foreground mt-4 text-sm leading-relaxed break-keep">키보드로는 Tab으로 각 손잡이를 선택한 뒤 방향키를 사용하세요.</p>
            </div>
            <figure className="border-border bg-card min-w-0 rounded-2xl border p-3 shadow-sm sm:p-4">
              <Image
                src={ideaWidgetScreenshot}
                alt="MOA 아이디어 보드 위젯 화면. 제목 옆에 이동 손잡이가 있고 왼쪽 아래에 크기 조절 손잡이가 있어요."
                sizes="(min-width: 1280px) 630px, (min-width: 1024px) 52vw, 100vw"
                className="h-auto w-full rounded-lg"
              />
            </figure>
          </div>
        </section>
      </main>
    </div>
  );
}
