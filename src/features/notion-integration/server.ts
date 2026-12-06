import "server-only";

import { api, ApiError } from "@/lib/api";
import { isMock } from "@/mocks/config";
import type { components } from "@/types/api";
import type { PageResponse } from "@/types/db";

import type {
  ClosedSession,
  NotionDatabase,
  NotionExport,
  NotionIntegration,
} from "./types";

const EMPTY_INTEGRATION: NotionIntegration = {
  connected: false,
  workspaceName: null,
  targetDatabase: null,
  exportMode: "MANUAL",
  enabled: true,
  tokenExpired: false,
};

/**
 * 방의 노션 연동 상태 — 명세 `GET /api/v1/rooms/{roomId}/integrations/notion`.
 *
 * ⚠️ 목 모드는 "아직 연결 안 함" 기본값. 설정 화면이 "노션 연결" 버튼만 있는 상태로 열린다.
 * ⚠️ BE 가 연동 레코드 없을 때 404 로 응답할 수도 있어 안전망으로 수렴.
 */
export async function getNotionIntegration(roomId: number): Promise<NotionIntegration> {
  if (isMock) return EMPTY_INTEGRATION;
  try {
    const res = await api<NotionIntegration>(
      `/api/v1/rooms/${roomId}/integrations/notion`,
      { cache: "no-store" },
    );
    return {
      connected: res.connected ?? false,
      workspaceName: res.workspaceName ?? null,
      targetDatabase: res.targetDatabase ?? null,
      exportMode: res.exportMode ?? "MANUAL",
      enabled: res.enabled ?? true,
      tokenExpired: res.tokenExpired ?? false,
    };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return EMPTY_INTEGRATION;
    throw e;
  }
}

/**
 * 연결된 노션 워크스페이스의 DB 목록 — 명세 `GET /api/v1/rooms/{roomId}/integrations/notion/databases`.
 * OAuth 미완료 상태에서 호출하면 BE 가 거절하므로 UI 는 `connected=true` 일 때만 쿼리.
 */
export async function listNotionDatabases(roomId: number): Promise<NotionDatabase[]> {
  if (isMock) return [];
  try {
    return await api<NotionDatabase[]>(
      `/api/v1/rooms/${roomId}/integrations/notion/databases`,
      { cache: "no-store" },
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return [];
    throw e;
  }
}

/**
 * 노션 내보내기 이력 — 명세 `GET /api/v1/rooms/{roomId}/integrations/notion/exports`.
 * 최신 exportedAt 역순. page/size 는 BE default 0/20.
 */
export async function listNotionExports(
  roomId: number,
  params: { page?: number; size?: number } = {},
): Promise<PageResponse<NotionExport>> {
  const empty: PageResponse<NotionExport> = {
    content: [],
    page: 0,
    size: params.size ?? 20,
    totalElements: 0,
    totalPages: 0,
    hasNext: false,
  };
  if (isMock) return empty;

  const qs = new URLSearchParams();
  if (params.page != null) qs.set("page", String(params.page));
  if (params.size != null) qs.set("size", String(params.size));
  const suffix = qs.toString() ? `?${qs}` : "";
  try {
    return await api<PageResponse<NotionExport>>(
      `/api/v1/rooms/${roomId}/integrations/notion/exports${suffix}`,
      { cache: "no-store" },
    );
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return empty;
    throw e;
  }
}

/**
 * '지금 내보내기' 에 쓸 **마감된 회차 목록** — 명세 `GET /api/v1/rooms/{roomId}/sessions`.
 *
 * ⚠️ BE `SessionService.getClosed` 가 **CLOSED 만** 반환하므로 FE 쪽 상태 필터 불필요.
 * ⚠️ 응답 정렬은 BE Pageable 기본이지만 보드가 "최근 회차부터" 를 쓰므로 호출부에서 closedAt
 *    역순 정렬을 다시 걸어 UI 상단에 최신이 오도록 한다. page=0&size=20 으로 충분 (현장 운영
 *    기준 회차 자동 마감 주기가 길어 20개가 선택지로는 과함).
 */
export async function listClosedSessions(
  roomId: number,
  size = 20,
): Promise<ClosedSession[]> {
  if (isMock) return [];
  try {
    const res = await api<
      components["schemas"]["PageResponseSessionSummaryResponse"]
    >(`/api/v1/rooms/${roomId}/sessions?page=0&size=${size}`, {
      cache: "no-store",
    });
    const items: ClosedSession[] = [];
    for (const s of res.content ?? []) {
      if (!s.sessionId) continue;
      items.push({
        id: s.sessionId,
        sessionNo: s.sessionNo ?? null,
        title: s.title ?? "회차",
        closedAt: s.closedAt ?? "",
      });
    }
    items.sort((a, b) => (a.closedAt < b.closedAt ? 1 : -1));
    return items;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return [];
    throw e;
  }
}
