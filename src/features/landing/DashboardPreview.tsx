import { ArrowUpRight, Bell, ChevronDown, Clock3, Grip, Hash, Megaphone, Plus, RotateCcw, Search, Sparkles, ThumbsUp } from "lucide-react";
import type { ReactNode } from "react";

import { MoaLogo } from "@/components/common/MoaLogo";
import { WIDGET_ICONS, WIDGET_TITLES } from "@/features/widget/widget-info";
import type { WidgetType } from "@/types/db";

function PreviewWidget({ type, className, children }: { type: WidgetType; className?: string; children: ReactNode }) {
  const Icon = WIDGET_ICONS[type];
  return (
    <article className={`border-border bg-card text-card-foreground rounded-control flex min-w-0 flex-col border p-2 ${className ?? ""}`}>
      <h3 className="flex items-center gap-1 text-[10px] leading-tight font-semibold">
        <span className="bg-secondary text-primary grid size-4 shrink-0 place-items-center rounded">
          <Icon aria-hidden="true" className="size-2.5" />
        </span>
        <Grip aria-hidden="true" className="text-muted-foreground hidden size-2.5 shrink-0 @lg:block" />
        {WIDGET_TITLES[type]}
      </h3>
      <div className="mt-2 flex-1">{children}</div>
      <ArrowUpRight aria-hidden="true" className="text-muted-foreground mt-1 ml-auto size-3" />
    </article>
  );
}

export function DashboardPreview() {
  return (
    <figure className="@container border-border bg-card pointer-events-none relative min-w-0 overflow-hidden rounded-2xl border shadow-[0_24px_65px_-30px_var(--brand)] select-none">
      <figcaption className="sr-only">가상 데이터를 사용한 MOA 워크스페이스 대시보드 화면 예시</figcaption>
      <div className="bg-surface border-border grid grid-cols-[4rem_minmax(0,1fr)] items-center border-b @lg:grid-cols-[6.25rem_minmax(0,1fr)]">
        <div className="border-border flex h-9 items-center justify-start border-r px-2 @lg:px-3 [&_img]:h-4">
          <MoaLogo />
        </div>
        <div className="flex h-9 min-w-0 items-center justify-between gap-2 px-2.5">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold">
            <span aria-hidden="true" className="bg-brand text-primary-foreground grid size-4 shrink-0 place-items-center rounded text-[9px]">제</span>
            <span className="truncate">제품팀 워크스페이스</span>
            <ChevronDown aria-hidden="true" className="text-muted-foreground size-2.5 shrink-0" />
          </div>
          <div aria-hidden="true" className="text-muted-foreground flex shrink-0 items-center gap-2">
            <Megaphone className="size-3" /><Bell className="size-3" />
            <span className="bg-brand text-primary-foreground grid size-4 place-items-center rounded-full text-[8px]">김</span>
          </div>
        </div>
      </div>

      <div className="grid @lg:grid-cols-[6.25rem_minmax(0,1fr)]">
        <aside aria-label="채팅 화면 예시" className="bg-surface border-border hidden space-y-2 border-r px-2.5 py-3 text-[9px] @lg:block">
          <div className="flex items-center justify-between text-[11px] font-semibold">채팅 <Plus aria-hidden="true" className="size-3" /></div>
          <p className="border-border text-muted-foreground flex items-center gap-1 rounded border px-1.5 py-1">
            <Search aria-hidden="true" className="size-2.5 shrink-0" /> 채널 검색
          </p>
          <div className="space-y-1">
            <p className="text-muted-foreground">공개 채널</p>
            <p className="text-secondary-foreground bg-secondary flex items-center gap-1 rounded px-1 py-1"><Hash aria-hidden="true" className="size-2.5" /> 전체</p>
            <p className="flex items-center gap-1 px-1"><Hash aria-hidden="true" className="size-2.5" /> 제품 개선</p>
          </div>
          <p className="text-muted-foreground">비공개 채널</p>
          <p className="text-muted-foreground">1:1 메시지</p>
        </aside>

        <div className="bg-background min-w-0 space-y-2.5 p-2.5 @lg:p-3">
          <div className="flex flex-wrap items-start justify-between gap-1.5">
            <div>
              <h2 className="text-base leading-tight font-bold">제품팀 워크스페이스</h2>
              <p className="text-muted-foreground mt-0.5 text-[10px]">제품 회고와 개선 업무를 모아요.</p>
            </div>
            <div aria-hidden="true" className="flex flex-wrap gap-1 text-[8px] font-medium whitespace-nowrap">
              <span className="bg-primary text-primary-foreground flex items-center gap-1 rounded px-1.5 py-1"><Sparkles className="size-2.5" /> 인공지능 레이아웃 추천</span>
              <span className="bg-card border-border flex items-center gap-1 rounded border px-1.5 py-1"><RotateCcw className="size-2.5" /> 레이아웃 초기화</span>
            </div>
          </div>

          <div className="grid grid-cols-2 items-start gap-1.5 @lg:grid-cols-4">
            <PreviewWidget type="MOOD">
              <p className="text-muted-foreground text-[9px]">오늘 4명 참여</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="border-accent-teal grid size-6 shrink-0 place-items-center rounded-full border-2 text-[8px] font-bold">4.0</span>
                <span className="text-muted-foreground text-[9px]">평균</span>
              </div>
            </PreviewWidget>
            <PreviewWidget type="IDEA_BOARD" className="@lg:col-span-2">
              <div className="bg-secondary/55 rounded p-1.5 text-[9px]">
                <p className="text-primary text-[8px]">진행 중인 회차</p>
                <p className="font-semibold">이번 주 제품 회고</p>
              </div>
              <p className="border-border mt-1.5 border-t pt-1.5 text-[9px] font-medium wrap-anywhere">첫 화면 안내 줄이기</p>
              <p className="text-muted-foreground mt-1 flex items-center justify-between gap-1 text-[8px]">
                김모아 <span className="flex items-center gap-0.5"><ThumbsUp aria-hidden="true" className="size-2.5" /> 3</span>
              </p>
            </PreviewWidget>
            <PreviewWidget type="CATCHUP_BRIEFING">
              <p className="bg-secondary text-primary rounded px-1 py-1 text-[8px] font-medium">내가 할 일 1</p>
              <p className="mt-1.5 flex items-start gap-1 text-[9px] wrap-anywhere">
                <Clock3 aria-hidden="true" className="text-warning mt-0.5 size-2.5 shrink-0" />
                첫 화면 문구 수정
              </p>
            </PreviewWidget>
            <PreviewWidget type="TASK_BOARD" className="@lg:col-start-2 @lg:col-span-2">
              <p className="text-muted-foreground text-[9px]">진행 중 · 첫 화면 안내 문구 수정</p>
            </PreviewWidget>
          </div>

          <div aria-hidden="true" className="flex justify-end">
            <span className="bg-primary text-primary-foreground inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] font-medium">
              <Sparkles className="size-2.5" /> AI 어시스턴트
            </span>
          </div>
        </div>
      </div>
    </figure>
  );
}
