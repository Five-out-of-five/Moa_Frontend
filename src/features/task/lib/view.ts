/**
 * 업무 보드의 뷰 축 — 서버가 받는 `?view=` searchParam 과 Client 가 쓰는 selected 상태의
 * 공용 모델. BE 가 지원하는 세 범위와 1:1:
 *
 * - `sprint`  : 활성 스프린트 업무만 (`?sprintId={active}`). 활성이 없으면 빈 보드.
 * - `backlog` : 스프린트에 묶이지 않은 업무 (`?backlog=true`). 진척도 바는 숨긴다.
 * - `closed`  : 지난 스프린트 스냅샷 (`?sprintId=<closed-id>`). 쓰기 액션은 UI 로 가린다.
 */
export type BoardView =
  | { kind: "sprint"; sprintId?: number }
  | { kind: "backlog" }
  | { kind: "closed"; sprintId: number };

/**
 * URL searchParam 값 → BoardView. 알 수 없는 값은 기본 `sprint` 로 수렴한다.
 */
export function parseBoardView(raw: string | string[] | undefined): BoardView {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === "backlog") return { kind: "backlog" };
  const match = /^(sprint|closed):([1-9]\d*)$/.exec(value ?? "");
  if (match) {
    const sprintId = Number(match[2]);
    if (Number.isSafeInteger(sprintId)) {
      return { kind: match[1] === "closed" ? "closed" : "sprint", sprintId };
    }
  }
  return { kind: "sprint" };
}

/** BoardView → URL searchParam 문자열 (Client 가 라우팅할 때 사용). */
export function serializeBoardView(view: BoardView): string {
  if (view.kind === "backlog") return "backlog";
  if (view.kind === "closed") return `closed:${view.sprintId}`;
  return view.sprintId === undefined ? "sprint" : `sprint:${view.sprintId}`;
}
