import { ArrowUpRight, Ellipsis, Grip, Lightbulb, MessageCircle, MoveDiagonal, Plus, ThumbsUp } from "lucide-react";

const EXAMPLE_CARDS = [
  { title: "첫 화면 안내 줄이기", author: "김길동", likes: 3, comments: 2 },
  { title: "업무 요청을 한곳에 모으기", author: "이길동", likes: 1, comments: 0 },
  { title: "알림 없는 집중 시간 정하기", author: "김길동", likes: 1, comments: 2 },
] as const;

export function IdeaWidgetPreview() {
  return (
    <figure aria-label="아이디어 보드 위젯 예시" className="border-border bg-card pointer-events-none min-w-0 rounded-2xl border p-3 shadow-sm select-none sm:p-4">
      <div className="rounded-card border-border space-y-2 border p-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <span className="bg-secondary text-primary rounded-control grid size-7 shrink-0 place-items-center">
            <Lightbulb aria-hidden="true" className="size-4" />
          </span>
          <Grip aria-hidden="true" className="bg-secondary text-primary rounded size-6 shrink-0 p-1" />
          <span>아이디어 보드</span>
          <Ellipsis aria-hidden="true" className="text-muted-foreground ml-auto size-4 shrink-0" />
        </div>

        <div className="bg-secondary/55 rounded-control flex items-center gap-2 p-2.5">
          <Lightbulb aria-hidden="true" className="text-primary size-4 shrink-0" />
          <div>
            <p className="text-primary text-xs">진행 중인 회차</p>
            <p className="text-sm font-semibold">이번 주 제품 회고</p>
          </div>
        </div>

        <span aria-hidden="true" className="border-border rounded-control inline-flex items-center gap-1.5 border px-2 py-1 text-xs font-medium">
          <Plus className="size-3.5" /> 카드 추가
        </span>

        <ul className="divide-border divide-y">
          {EXAMPLE_CARDS.map(({ title, author, likes, comments }, index) => (
            <li key={title} className="flex items-center gap-2 py-2 text-xs">
              <span aria-hidden="true" className="text-muted-foreground tabular-nums">{String(index + 1).padStart(2, "0")}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold break-keep">{title}</p>
                <p className="text-muted-foreground">{author}</p>
              </div>
              <span aria-label={`좋아요 ${likes}개`} className="text-muted-foreground flex shrink-0 items-center gap-0.5">
                <ThumbsUp aria-hidden="true" className="size-3" />{likes}
              </span>
              <span aria-label={`댓글 ${comments}개`} className="text-muted-foreground flex shrink-0 items-center gap-0.5">
                <MessageCircle aria-hidden="true" className="size-3" />{comments}
              </span>
            </li>
          ))}
        </ul>

        <div aria-hidden="true" className="flex items-center justify-between">
          <MoveDiagonal className="bg-secondary text-primary rounded-control size-7 p-1.5" />
          <ArrowUpRight className="text-primary size-4" />
        </div>
      </div>
    </figure>
  );
}
