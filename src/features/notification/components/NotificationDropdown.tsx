"use client";

import { Bell, CheckCheck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useRealtime } from "@/features/realtime/RealtimeProvider";
import { cn } from "@/lib/utils";
import type { Notification, NotificationGroup } from "@/types/db";

import {
  deleteNotificationAction,
  loadMoreUnreadNotificationsAction,
  markAllNotificationsAsReadAction,
  markNotificationAsReadAction,
} from "../actions";
import {
  NOTIFICATION_GROUP_LABEL,
  NOTIFICATION_GROUP_ORDER,
} from "../lib/category-for-kind";
import { iconForNotificationGroup } from "../lib/icon-for-kind";
import { parseNotificationEvent } from "../lib/notification-event";
import { formatRelativeTime } from "../lib/relative-time";
import { targetUrlOfNotification } from "../lib/target-url";

interface Props {
  /** 전체 최근 N개 — "전체" 탭에서 그대로 쓴다 */
  initialRecent: readonly Notification[];
  /** 읽지 않음 전용 응답 — "읽지 않음" 탭에서 쓴다 (`recent` 와 분리해, size 초과 미읽음이 숨지 않도록) */
  initialUnread: readonly Notification[];
  /** 전역 미읽음 카운트 — 뱃지에 사용. `initialUnread.length` 와 다를 수 있다 */
  initialUnreadCount: number;
  /** 서버가 전달한 "읽지 않음" 첫 페이지의 hasNext — true 면 "더 불러오기" 버튼 노출 */
  initialUnreadHasNext: boolean;
}

type TabKey = "all" | "unread";

/**
 * 헤더의 종 아이콘 + 알림 드로워 (우측 슬라이드).
 *
 * ⚠️ 응답 shape 는 명세 `NotificationResponse` 기준: `group` 으로 섹션 분류, `read`(boolean)
 *    로 읽음 표시, `title + content` 2줄, 이동 목적지는 `room + targetType + targetId` 조합을
 *    FE 가 조립해서 사용 (`lib/target-url.ts`).
 *
 * ⚠️ 서버에서 받은 알림을 **낙관적으로** 읽음 처리한다. 클릭 즉시 로컬 미읽음 수가 줄고,
 *    Server Action 이 뒤에서 커밋한다. 실패 시 이전 state 로 롤백한다. 드로워가 닫혀 있을
 *    때만 props 를 재동기해 다른 세션/탭의 변화를 흡수한다 (열려 있는 동안엔 사용자가
 *    보고 있는 목록을 흔들지 않음).
 *
 * ⚠️ 알림을 **누르면** 읽음 처리하고 targetType+targetId 로 이동한다.
 */
export function NotificationDropdown({
  initialRecent,
  initialUnread,
  initialUnreadCount,
  initialUnreadHasNext,
}: Props) {
  const router = useRouter();
  const subscribe = useRealtime()?.subscribe;
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState(initialRecent);
  const [unreadList, setUnreadList] = useState(initialUnread);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [unreadHasNext, setUnreadHasNext] = useState(initialUnreadHasNext);
  const [unreadNextPage, setUnreadNextPage] = useState(1);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("all");
  const [pendingLoadMore, startLoadMoreTransition] = useTransition();
  const [, startTransition] = useTransition();

  useEffect(() => {
    setRecent(initialRecent);
    setUnreadList(initialUnread);
    setUnreadCount(initialUnreadCount);
    setUnreadHasNext(initialUnreadHasNext);
    setUnreadNextPage(1);
    setLoadMoreError(null);
  }, [
    initialRecent,
    initialUnread,
    initialUnreadCount,
    initialUnreadHasNext,
  ]);

  useEffect(() => subscribe?.("/user/queue/notifications", (body) => {
    const event = parseNotificationEvent(body);
    if (!event) return;
    const { notification, unreadCount: count } = event;
    setRecent((list) => [notification, ...list.filter((item) => item.notificationId !== notification.notificationId)].slice(0, 50));
    setUnreadList((list) => {
      const rest = list.filter((item) => item.notificationId !== notification.notificationId);
      return notification.read ? rest : [notification, ...rest];
    });
    setUnreadCount(count);
  }), [subscribe]);

  // "전체" 탭은 최근 50 만, "읽지 않음" 탭은 서버가 돌려준 unread 전체를 쓴다.
  // 이렇게 두 소스를 분리하면 size 를 초과한 미읽음이 "읽지 않음" 탭에서 숨지 않는다.
  const visible = useMemo(
    () => (tab === "unread" ? unreadList : recent),
    [recent, unreadList, tab],
  );

  const grouped = useMemo(() => {
    const map = new Map<NotificationGroup, Notification[]>();
    for (const n of visible) {
      const bucket = map.get(n.group);
      if (bucket) bucket.push(n);
      else map.set(n.group, [n]);
    }
    return NOTIFICATION_GROUP_ORDER.filter((g) => map.has(g)).map((group) => ({
      group,
      items: map.get(group)!,
    }));
  }, [visible]);

  const markOneRead = (id: number) => {
    const prevRecent = recent;
    const prevUnreadList = unreadList;
    const prevUnreadCount = unreadCount;
    setRecent(
      prevRecent.map((n) =>
        n.notificationId === id && !n.read ? { ...n, read: true } : n,
      ),
    );
    setUnreadList(prevUnreadList.filter((n) => n.notificationId !== id));
    setUnreadCount(Math.max(0, prevUnreadCount - 1));
    startTransition(() => {
      markNotificationAsReadAction({ notificationId: id }).catch(() => {
        setRecent(prevRecent);
        setUnreadList(prevUnreadList);
        setUnreadCount(prevUnreadCount);
      });
    });
  };

  const handleItemClick = (n: Notification) => {
    if (!n.read) markOneRead(n.notificationId);
    setOpen(false);
    router.push(targetUrlOfNotification(n));
  };

  /**
   * 알림 한 건 삭제 — 낙관적 제거 + 실패 시 복원. 미읽음 알림을 삭제하면 카운트도 함께 보정한다.
   */
  const removeOne = (id: number) => {
    const prevRecent = recent;
    const prevUnreadList = unreadList;
    const prevUnreadCount = unreadCount;
    const wasUnread = prevRecent.find((n) => n.notificationId === id)?.read === false
      || prevUnreadList.some((n) => n.notificationId === id);
    setRecent(prevRecent.filter((n) => n.notificationId !== id));
    setUnreadList(prevUnreadList.filter((n) => n.notificationId !== id));
    if (wasUnread) setUnreadCount(Math.max(0, prevUnreadCount - 1));
    startTransition(() => {
      deleteNotificationAction({ notificationId: id }).catch(() => {
        setRecent(prevRecent);
        setUnreadList(prevUnreadList);
        setUnreadCount(prevUnreadCount);
      });
    });
  };

  const handleLoadMoreUnread = () => {
    if (pendingLoadMore || !unreadHasNext) return;
    setLoadMoreError(null);
    const requestedPage = unreadNextPage;
    startLoadMoreTransition(async () => {
      try {
        const { items, hasNext } = await loadMoreUnreadNotificationsAction({
          page: requestedPage,
        });
        // 이미 있는 id 를 제외하고 append — 사용자가 중간에 읽음 처리한 알림이 겹치지 않도록.
        setUnreadList((prev) => {
          const existing = new Set(prev.map((n) => n.notificationId));
          const next = items.filter((n) => !existing.has(n.notificationId));
          return [...prev, ...next];
        });
        setUnreadHasNext(hasNext);
        setUnreadNextPage(requestedPage + 1);
      } catch {
        setLoadMoreError("이전 알림을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      }
    });
  };

  const handleMarkAllRead = () => {
    const prevRecent = recent;
    const prevUnreadList = unreadList;
    const prevUnreadCount = unreadCount;
    setRecent(prevRecent.map((n) => (n.read ? n : { ...n, read: true })));
    setUnreadList([]);
    setUnreadCount(0);
    startTransition(() => {
      markAllNotificationsAsReadAction().catch(() => {
        setRecent(prevRecent);
        setUnreadList(prevUnreadList);
        setUnreadCount(prevUnreadCount);
      });
    });
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={
            unreadCount > 0 ? `알림 (미읽음 ${unreadCount}개)` : "알림"
          }
          className="relative"
        >
          <Bell className="size-5" />
          {unreadCount > 0 && (
            <span
              aria-hidden="true"
              className="bg-danger absolute top-1 right-1 flex min-h-[1.1rem] min-w-[1.1rem] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
            >
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </Button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="bg-surface flex w-full flex-col gap-0 p-0 sm:max-w-[400px]"
      >
        <SheetHeader className="border-border-soft gap-1 border-b px-5 py-4">
          <SheetTitle className="text-foreground text-lg font-semibold">
            알림
          </SheetTitle>
          <SheetDescription className="text-muted-foreground mt-0.5 text-xs">
            방마다 쌓인 소식을 한눈에 확인하세요.
          </SheetDescription>
          {/* ⚠️ 알림 설정 아이콘은 /account/notifications 전역·방별 설정 페이지가 생길 때 추가한다. */}
        </SheetHeader>

        <div className="border-border-soft flex items-center justify-between border-b px-5 py-2">
          <div
            role="tablist"
            aria-label="알림 필터"
            className="flex items-center gap-1"
          >
            <TabButton
              active={tab === "all"}
              onClick={() => setTab("all")}
              label="전체"
            />
            <TabButton
              active={tab === "unread"}
              onClick={() => setTab("unread")}
              label="읽지 않음"
              badge={unreadCount}
            />
          </div>
          <button
            type="button"
            onClick={handleMarkAllRead}
            disabled={unreadCount === 0}
            className="text-accent-teal hover:text-brand disabled:text-muted-foreground inline-flex items-center gap-1 text-xs font-medium disabled:cursor-not-allowed"
          >
            <CheckCheck className="size-3.5" />
            모두 읽음
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 ? (
            <EmptyState tab={tab} />
          ) : (
            <>
              {grouped.map(({ group, items: groupItems }) => (
                <section key={group}>
                  <h3 className="text-muted-foreground px-5 pt-4 pb-1.5 text-xs font-medium">
                    {NOTIFICATION_GROUP_LABEL[group]}
                  </h3>
                  <ul>
                    {groupItems.map((n) => (
                      <NotificationItem
                        key={n.notificationId}
                        notification={n}
                        onClick={() => handleItemClick(n)}
                        onDelete={() => removeOne(n.notificationId)}
                      />
                    ))}
                  </ul>
                </section>
              ))}
              {tab === "unread" && unreadHasNext && (
                <div className="border-border-soft flex flex-col items-center gap-1 border-t px-5 py-3">
                  <button
                    type="button"
                    onClick={handleLoadMoreUnread}
                    disabled={pendingLoadMore}
                    aria-busy={pendingLoadMore}
                    className="text-brand hover:text-brand-dark disabled:text-muted-foreground text-xs font-medium disabled:cursor-not-allowed"
                  >
                    {pendingLoadMore ? "불러오는 중…" : "이전 알림 더 보기"}
                  </button>
                  {loadMoreError && (
                    <p className="text-destructive text-[11px]">
                      {loadMoreError}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function TabButton({
  active,
  onClick,
  label,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  badge?: number;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 py-1 text-xs font-medium transition-colors",
        active
          ? "bg-secondary text-brand"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
      {badge !== undefined && badge > 0 && (
        <span
          className={cn(
            "inline-flex min-w-[1.1rem] items-center justify-center rounded-full px-1.5 text-[10px] font-semibold",
            active ? "bg-brand text-white" : "bg-muted text-muted-foreground",
          )}
        >
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </button>
  );
}

function NotificationItem({
  notification,
  onClick,
  onDelete,
}: {
  notification: Notification;
  onClick: () => void;
  onDelete: () => void;
}) {
  const Icon = iconForNotificationGroup(notification.group);
  const isUnread = !notification.read;

  return (
    // ⚠️ 삭제 버튼을 아이템 **본문 버튼 안**에 두면 button 중첩이 금지되어 렌더 경고가 뜬다.
    //    group 호버에 맞춰 우상단에 absolute 로 띄우고 클릭 전파만 차단한다.
    <li className="group relative">
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "border-border-soft hover:bg-secondary flex w-full items-start gap-3 border-b px-5 py-3 pr-10 text-left transition-colors last:border-b-0",
          isUnread && "bg-background",
        )}
      >
        <span
          aria-hidden="true"
          className="bg-secondary text-brand mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-control)]"
        >
          <Icon className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-1.5">
            <p
              className={cn(
                "text-foreground flex-1 text-sm leading-snug",
                isUnread ? "font-semibold" : "font-medium",
              )}
            >
              {notification.title}
            </p>
            {isUnread && (
              <span
                aria-label="읽지 않음"
                className="bg-accent-teal mt-1.5 size-1.5 shrink-0 rounded-full"
              />
            )}
          </div>
          <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs leading-snug">
            {notification.content}
          </p>
          <p className="text-muted-foreground/80 mt-1 text-[11px]">
            {notification.room?.name ?? "MOA"} · {formatRelativeTime(notification.createdAt)}
          </p>
        </div>
      </button>
      <button
        type="button"
        aria-label="알림 삭제"
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 focus-visible:text-destructive absolute right-3 top-3 grid size-6 place-items-center rounded-md opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
      >
        <X className="size-3.5" />
      </button>
    </li>
  );
}

function EmptyState({ tab }: { tab: TabKey }) {
  return (
    <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 px-6 py-16 text-center">
      <Bell className="size-8 opacity-40" aria-hidden="true" />
      <p className="text-sm">
        {tab === "unread" ? "읽지 않은 알림이 없습니다." : "새 알림이 없습니다."}
      </p>
    </div>
  );
}
