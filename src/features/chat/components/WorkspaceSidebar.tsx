"use client";

import {
  ArrowLeft,
  Calendar,
  CheckSquare,
  FolderOpen,
  Home,
  Lightbulb,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Smile,
  Users,
  Vote,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode,useCallback,useEffect, useMemo, useState } from "react";

import { useRealtime } from "@/features/realtime/RealtimeProvider";
import { RoomProfileLink } from "@/features/room/profile/RoomProfileLink";
import type { RoomProfileSummary } from "@/features/room/profile/types";
import { listRoomWidgetsAction } from "@/features/widget/actions-widgets";
import { cn } from "@/lib/utils";
import type { RoomWidget, WidgetType } from "@/types/db";

import { MY_CHANNELS_TOPIC, parseChannelEvent } from "../lib/channel-events";
import type { ChatChannel, DirectMessageThread } from "../types";
import { ChatSidebar } from "./ChatSidebar";

interface Props {
  channels: readonly ChatChannel[];
  dms: readonly DirectMessageThread[];
  profiles: readonly RoomProfileSummary[];
}

/**
 * 공용 사이드바 — 두 모드 (워크스페이스 nav / 채팅).
 *
 * ⚠️ 워크스페이스 모드 (기본): 대시보드 · 멤버 · **방에 실제 배치된 위젯만** 링크로 노출 · 파일 ·
 *    채팅 진입 메뉴. "실제 배치된 위젯" 기준이라 방마다 메뉴가 다르게 보임.
 * ⚠️ 채팅 모드: 기존 `ChatSidebar` 를 그대로 렌더 + 상단에 "← 워크스페이스로 돌아가기".
 * ⚠️ 현재 방 판단은 URL (`/workspaces/{id}`) 로 한다 — 서버에서 넘겨 받으려면 shell layout 이
 *    매번 URL 을 읽어 props 를 바꿔야 해 부담이 큼. URL 파싱으로 동일한 효과.
 */
const COLLAPSED_STORAGE_KEY = "moa.sidebar.collapsed";
const SIDEBAR_WIDTH_EXPANDED = "228px";
const SIDEBAR_WIDTH_COLLAPSED = "64px";

export function WorkspaceSidebar({ channels, dms, profiles }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const subscribe = useRealtime()?.subscribe;
  const [unreadCounts, setUnreadCounts] = useState<Record<number, number>>({});
  useEffect(() => setUnreadCounts({}), [channels, dms]);
  useEffect(() => subscribe?.(MY_CHANNELS_TOPIC, (body) => {
    const event = parseChannelEvent(body);
    if (!event) return;
    if (event.type === "UNREAD_CHANGED") {
      setUnreadCounts((previous) => ({ ...previous, [event.channelId]: event.unreadCount }));
    } else {
      router.refresh();
    }
  }), [router, subscribe]);
  const channelRows = channels.map((channel) => ({ ...channel, unreadCount: unreadCounts[channel.id] ?? channel.unreadCount }));
  const dmRows = dms.map((thread) => ({ ...thread, unreadCount: unreadCounts[thread.id] ?? thread.unreadCount }));
  const [mode, setMode] = useState<"nav" | "chat">("nav");
  const [widgets, setWidgets] = useState<RoomWidget[]>([]);
  // SSR 과 CSR 의 초깃값이 어긋나면 레이아웃이 튀므로 CSR hydrate 뒤 localStorage 를 읽어
  // 적용한다 — 서버 렌더는 항상 펼친 상태로 내보낸다.
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(COLLAPSED_STORAGE_KEY) === "1") setCollapsed(true);
  }, []);

  // Header 로고 영역과 사이드바는 같은 `--sidebar-width` 를 바라본다 — 이 변수만 바꾸면
  // 두 영역이 함께 반응한다. 채팅 모드는 ChatSidebar 가 폭 가정 아래 설계돼 있어 접기
  // 적용 대상에서 제외 — nav 모드만 토글의 영향을 받는다.
  //
  // Header 안의 로고 자산은 가로 비율이 커 접힌 폭(64px)에 눌려 찌그러지므로 `html` 에
  // `data-sidebar-collapsed` 속성을 함께 노출해 globals.css 가 로고를 숨기게 한다.
  useEffect(() => {
    const root = document.documentElement;
    const collapsedActive = mode === "nav" && collapsed;
    root.style.setProperty(
      "--sidebar-width",
      collapsedActive ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH_EXPANDED,
    );
    if (collapsedActive) root.dataset.sidebarCollapsed = "";
    else delete root.dataset.sidebarCollapsed;
    return () => {
      root.style.removeProperty("--sidebar-width");
      delete root.dataset.sidebarCollapsed;
    };
  }, [collapsed, mode]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // 시크릿 모드 등 storage 접근이 막힌 환경 — persist 는 포기하고 세션 내 상태만 유지
      }
      return next;
    });
  }, []);

  // 채팅 사이드바에서 접기 버튼을 누르면 사용자는 "똑같이 접힘" 을 기대한다. 채팅 사이드바
  // 자체는 넓은 폭 설계라 그대로는 접을 수 없으므로 nav 모드로 되돌리면서 collapsed 를 켠다.
  const collapseFromChat = useCallback(() => {
    setMode("nav");
    setCollapsed(true);
    try {
      localStorage.setItem(COLLAPSED_STORAGE_KEY, "1");
    } catch {
      // storage 차단 환경 — 세션 내 상태만 유지
    }
  }, []);

  const currentRoomId = useMemo(() => {
    const match = pathname.match(/^\/workspaces\/(\d+)(?:\/|$)/);
    return match ? Number(match[1]) : null;
  }, [pathname]);

  // 방이 바뀔 때마다 그 방의 widgets 를 lazy fetch — ServerComponent 쉘은 URL 을 모르므로
  // Client 에서 roomId 가 정해질 때만 Action 호출. 실패해도 nav 기본 메뉴는 보여야 하니 조용히 폴백.
  useEffect(() => {
    if (currentRoomId == null) {
      setWidgets([]);
      return;
    }
    let active = true;
    listRoomWidgetsAction({ roomId: currentRoomId }).then((res) => {
      if (!active) return;
      if (res.kind === "ok") setWidgets(res.widgets);
      else setWidgets([]);
    });
    return () => {
      active = false;
    };
  }, [currentRoomId]);

  const profile = profiles.find((p) => p.roomId === currentRoomId);

  // 방 밖 (/account 등) 이면 위젯 섹션은 안내만 노출.
  const inRoom = currentRoomId != null;

  // 방마다 어떤 위젯이 배치됐는지 다름 — 배치된 종류만 네비에 노출.
  const widgetTypes = useMemo(() => {
    const set = new Set<WidgetType>();
    for (const w of widgets) set.add(w.widgetType);
    return set;
  }, [widgets]);

  const chatCount = channels.length + dms.length;

  if (mode === "chat") {
    return (
      <nav
        aria-label="채팅 사이드바"
        className="bg-surface flex h-[calc(100dvh-var(--header-height))] w-[var(--sidebar-width)] shrink-0 flex-col border-r border-border"
      >
        <div className="border-border-soft flex items-center gap-1 border-b px-3 py-2">
          <button
            type="button"
            onClick={() => setMode("nav")}
            className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] px-2 text-xs font-medium"
          >
            <ArrowLeft className="size-3.5" />
            워크스페이스로
          </button>
        </div>
        <div className="flex-1 min-h-0">
          <ChatSidebar channels={channelRows} dms={dmRows} profiles={profiles} onToggleCollapsed={collapseFromChat} />
        </div>
      </nav>
    );
  }

  return (
    <nav
      aria-label="워크스페이스 사이드바"
      data-collapsed={collapsed ? "" : undefined}
      className="bg-surface flex h-[calc(100dvh-var(--header-height))] w-[var(--sidebar-width)] shrink-0 flex-col border-r border-border"
    >
      <div
        className={cn(
          "border-border-soft flex items-center border-b py-3",
          collapsed ? "justify-center px-2" : "justify-between px-4",
        )}
      >
        {!collapsed && (
          <h2 className="text-foreground text-base font-semibold">워크스페이스</h2>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
          aria-expanded={!collapsed}
          className="text-muted-foreground hover:bg-secondary hover:text-foreground inline-flex size-7 items-center justify-center rounded-[var(--radius-control)]"
          title={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-4" />
          ) : (
            <PanelLeftClose className="size-4" />
          )}
        </button>
      </div>

      <div className={cn("flex-1 overflow-y-auto py-3 space-y-4", collapsed ? "px-1" : "px-2")}>
        {!inRoom && !collapsed && (
          <p className="text-muted-foreground px-2 text-xs">
            방에 들어가면 그 워크스페이스의 기능 메뉴가 여기에 나타나요.
          </p>
        )}

        {inRoom && currentRoomId != null && (
          <>
            <Section label="워크스페이스" collapsed={collapsed}>
              <NavLink
                href={`/workspaces/${currentRoomId}`}
                active={pathname === `/workspaces/${currentRoomId}`}
                icon={<Home className="size-3.5" />}
                label="대시보드"
                collapsed={collapsed}
              />
              <NavLink
                href={`/workspaces/${currentRoomId}/members`}
                active={pathname === `/workspaces/${currentRoomId}/members`}
                icon={<Users className="size-3.5" />}
                label="멤버"
                collapsed={collapsed}
              />
            </Section>

            {widgetTypes.size > 0 && (
              <Section label="활성 위젯" collapsed={collapsed}>
                {widgetTypes.has("TASK_BOARD") && (
                  <NavLink
                    href={`/workspaces/${currentRoomId}/boards/task`}
                    active={pathname.startsWith(`/workspaces/${currentRoomId}/boards/task`)}
                    icon={<CheckSquare className="size-3.5" />}
                    label="업무 보드"
                    collapsed={collapsed}
                  />
                )}
                {widgetTypes.has("IDEA_BOARD") && (
                  <NavLink
                    href={`/workspaces/${currentRoomId}/boards/idea`}
                    active={pathname.startsWith(`/workspaces/${currentRoomId}/boards/idea`)}
                    icon={<Lightbulb className="size-3.5" />}
                    label="아이디어 보드"
                    collapsed={collapsed}
                  />
                )}
                {widgetTypes.has("VOTE") && (
                  <NavLink
                    href={`/workspaces/${currentRoomId}/votes`}
                    active={pathname.startsWith(`/workspaces/${currentRoomId}/votes`)}
                    icon={<Vote className="size-3.5" />}
                    label="투표"
                    collapsed={collapsed}
                  />
                )}
                {widgetTypes.has("MOOD") && (
                  <NavLink
                    href={`/workspaces/${currentRoomId}/moods`}
                    active={pathname.startsWith(`/workspaces/${currentRoomId}/moods`)}
                    icon={<Smile className="size-3.5" />}
                    label="상태값"
                    collapsed={collapsed}
                  />
                )}
                {widgetTypes.has("CATCHUP_BRIEFING") && (
                  <NavLink
                    href={`/workspaces/${currentRoomId}/briefing`}
                    active={pathname.startsWith(`/workspaces/${currentRoomId}/briefing`)}
                    icon={<Calendar className="size-3.5" />}
                    label="캐치업 브리핑"
                    collapsed={collapsed}
                  />
                )}
                {widgetTypes.has("MEDIATION") && (
                  <NavLink
                    href={`/workspaces/${currentRoomId}/mediation`}
                    active={pathname.startsWith(`/workspaces/${currentRoomId}/mediation`)}
                    icon={<Scale className="size-3.5" />}
                    label="중재"
                    collapsed={collapsed}
                  />
                )}
              </Section>
            )}

            <Section label="협업" collapsed={collapsed}>
              <NavLink
                href={`/workspaces/${currentRoomId}/files`}
                active={pathname.startsWith(`/workspaces/${currentRoomId}/files`)}
                icon={<FolderOpen className="size-3.5" />}
                label="파일"
                collapsed={collapsed}
              />
              <button
                type="button"
                onClick={() => setMode("chat")}
                aria-label={collapsed ? "채팅" : undefined}
                title={collapsed ? "채팅" : undefined}
                className={cn(
                  "group text-muted-foreground hover:bg-muted hover:text-foreground flex h-8 w-full items-center gap-2 rounded-control text-sm",
                  collapsed ? "justify-center px-0" : "justify-between px-2",
                  pathname.startsWith(`/workspaces/${currentRoomId}/channels`) && "bg-secondary text-secondary-foreground font-semibold",
                )}
              >
                <span className="flex items-center gap-2">
                  <MessageSquare aria-hidden="true" className="size-3.5" />
                  {!collapsed && "채팅"}
                </span>
                {!collapsed && chatCount > 0 && (
                  <span className="text-muted-foreground group-hover:text-foreground text-[11px]">
                    {chatCount}
                  </span>
                )}
              </button>
            </Section>
          </>
        )}
      </div>

      {profile && !collapsed && <RoomProfileLink profile={profile} />}
    </nav>
  );
}

function Section({
  label,
  collapsed,
  children,
}: {
  label: string;
  collapsed?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="space-y-0.5">
      {!collapsed && (
        <div className="text-muted-foreground px-2 pb-1 text-[11px] font-medium uppercase tracking-wide">
          {label}
        </div>
      )}
      {children}
    </section>
  );
}

function NavLink({
  href,
  active,
  icon,
  label,
  collapsed,
}: {
  href: string;
  active: boolean;
  icon: ReactNode;
  label: string;
  collapsed?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        "text-muted-foreground hover:bg-muted hover:text-foreground flex h-8 items-center gap-2 rounded-control text-sm",
        collapsed ? "justify-center px-0" : "px-2",
        active && "bg-secondary text-secondary-foreground font-semibold",
      )}
    >
      {icon}
      {!collapsed && label}
    </Link>
  );
}
