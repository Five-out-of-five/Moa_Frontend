import "server-only";

import { roomWidgets } from "@/mocks/db";
import type { WidgetType } from "@/types/db";

import { findOpenPlacement, WIDGET_MINIMUM } from "./grid";
import type { DashboardSnapshot } from "./live-types";

const EDIT_TIMEOUT_MS = 10_000;
type Editing = { widgetId: number; sessionId: string; expiresAt: number };
type RoomLayout = { revision: number; editors: Map<string, Editing> };
const runtime = globalThis as typeof globalThis & {
  moaDashboardLayouts?: Map<number, RoomLayout>;
};
const layouts = (runtime.moaDashboardLayouts ??= new Map());

export function getMockLayout(roomId: number) {
  let layout = layouts.get(roomId);
  if (!layout) {
    layout = { revision: 0, editors: new Map() };
    layouts.set(roomId, layout);
  }
  return layout;
}

export function setMockEditing(
  roomId: number,
  accountId: number,
  sessionId: string,
  widgetId: number | null,
) {
  const { editors } = getMockLayout(roomId);
  const key = `${accountId}:${sessionId}`;
  if (widgetId === null) editors.delete(key);
  else editors.set(key, { widgetId, sessionId, expiresAt: Date.now() + EDIT_TIMEOUT_MS });
}

export function changeMockWidgets(roomId: number, add: WidgetType[], remove: WidgetType[]) {
  const widgets = roomWidgets.filter((widget) => widget.roomId === roomId);
  const placed = new Set(widgets.map((widget) => widget.widgetType));
  const addedTypes = add.filter((type) => !placed.has(type));
  const removed = widgets.filter((widget) => remove.includes(widget.widgetType));
  const removedIds = new Set(removed.map((widget) => widget.id));
  if (widgets.length - removedIds.size + addedTypes.length === 0) return null;
  if (addedTypes.length === 0 && removedIds.size === 0) {
    return { hasChanged: false, shouldRefreshMediation: false };
  }

  const next = widgets.filter((widget) => !removedIds.has(widget.id));
  const firstAddedIndex = next.length;
  let id = roomWidgets.reduce((max, widget) => Math.max(max, widget.id), 0);
  for (const widgetType of addedTypes) {
    const [width, height] = WIDGET_MINIMUM[widgetType];
    const placement = findOpenPlacement(next, width, height);
    next.push({ id: ++id, roomId, widgetType, ...placement });
  }

  // 새 배치를 모두 결정한 뒤 저장한다. 중간 상태에는 배치 버전을 발행하지 않는다.
  for (let index = roomWidgets.length - 1; index >= 0; index--) {
    if (removedIds.has(roomWidgets[index].id)) roomWidgets.splice(index, 1);
  }
  roomWidgets.push(...next.slice(firstAddedIndex));
  const layout = getMockLayout(roomId);
  for (const [key, editor] of layout.editors) {
    if (removedIds.has(editor.widgetId)) layout.editors.delete(key);
  }
  layout.revision += 1;
  return { hasChanged: true, shouldRefreshMediation: addedTypes.includes("MEDIATION") || removed.some((widget) => widget.widgetType === "MEDIATION") };
}

export function getMockDashboardSnapshot(roomId: number): DashboardSnapshot {
  const { revision, editors } = getMockLayout(roomId);
  const now = Date.now();
  for (const [key, editor] of editors) {
    if (editor.expiresAt <= now) editors.delete(key);
  }
  return {
    revision,
    widgets: roomWidgets.filter((widget) => widget.roomId === roomId).map((widget) => ({ ...widget })),
    editors: Array.from(editors.values(), ({ widgetId, sessionId }) => ({ widgetId, sessionId })),
  };
}
