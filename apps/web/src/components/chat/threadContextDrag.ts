import { scopedThreadKey } from "@cadro/client-runtime/environment";
import type { EnvironmentId } from "@cadro/contracts";
import { type RefObject, useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { SidebarPointerSensor } from "../Sidebar.pointer";
import type { ThreadContextDropRef } from "./threadContextDrop.logic";

export const THREAD_CONTEXT_DROP_EVENT = "t3-thread-context-drop";

export function useThreadContextDrop(
  targetRef: RefObject<EventTarget | null>,
  environmentId: EnvironmentId,
  targetKey: string,
  onDrop: (refs: ReadonlyArray<ThreadContextDropRef>, isActive: () => boolean) => void,
) {
  const handleDrop = useEffectEvent(onDrop);
  // oxlint-disable-next-line cadro/no-unreasoned-state-sync -- subscribes the target element to thread-context drop events and marks old drops inactive
  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    let active = true;
    const listener = (event: Event) =>
      handleDrop((event as CustomEvent<ReadonlyArray<ThreadContextDropRef>>).detail, () => active);
    target.addEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    return () => {
      active = false;
      target.removeEventListener(THREAD_CONTEXT_DROP_EVENT, listener);
    };
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A new environment or target ends the previous listener, so isActive reports false to drops still in flight for it.
    environmentId,
    targetKey,
    targetRef,
  ]);
}

const DROP_TARGET_ATTRIBUTE = "data-thread-context-drop";
const DROP_OVER_ATTRIBUTE = "data-thread-context-over";

export interface ThreadContextDragGhost {
  readonly x: number;
  readonly y: number;
  readonly title: string;
  readonly count: number;
  readonly overComposer: boolean;
  readonly projectDropLabel?: string | null;
  readonly threads: ReadonlyArray<ThreadContextDropRef>;
}

let ghost: ThreadContextDragGhost | null = null;
const listeners = new Set<() => void>();

function setGhost(next: ThreadContextDragGhost | null) {
  if (ghost === next) return;
  ghost = next;
  for (const listener of listeners) listener();
}

export function useThreadContextDragGhost(): ThreadContextDragGhost | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => ghost,
    () => null,
  );
}

type WorkspaceDropHandler = (
  point: { x: number; y: number },
  threads: ReadonlyArray<ThreadContextDropRef>,
) => boolean;

let workspaceDropHandler: WorkspaceDropHandler | undefined;

export function registerWorkspaceSnapDropHandler(handler: WorkspaceDropHandler) {
  workspaceDropHandler = handler;
  return () => {
    if (workspaceDropHandler === handler) workspaceDropHandler = undefined;
  };
}

export interface SidebarProjectDropHandler {
  onMove: (
    point: { x: number; y: number },
    threads: ReadonlyArray<ThreadContextDropRef>,
  ) => { label: string } | null;
  onDrop: WorkspaceDropHandler;
  onEnd: () => void;
}

let sidebarProjectDropHandler: SidebarProjectDropHandler | undefined;

export function registerSidebarProjectDropHandler(handler: SidebarProjectDropHandler) {
  sidebarProjectDropHandler = handler;
  return () => {
    if (sidebarProjectDropHandler === handler) {
      sidebarProjectDropHandler = undefined;
      stopSidebarScroll();
      handler.onEnd();
    }
  };
}

let overTarget: HTMLElement | null = null;
let scrollFrame: number | undefined;

function stopSidebarScroll() {
  if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
  scrollFrame = undefined;
}

function scrollSidebarAtEdge(hit: Element | null, y: number, refresh: () => void) {
  stopSidebarScroll();
  const viewport = hit
    ?.closest('[data-slot="sidebar-content"]')
    ?.closest('[data-slot="scroll-area-viewport"]');
  if (!viewport || viewport.scrollHeight <= viewport.clientHeight) return;
  const { top, bottom } = viewport.getBoundingClientRect();
  const edge = Math.min(36, (bottom - top) * 0.1);
  const delta = Math.max(0, y - bottom + edge) - Math.max(0, top + edge - y);
  if (!delta) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = undefined;
    const previous = viewport.scrollTop;
    viewport.scrollTop += Math.sign(delta) * Math.ceil(Math.abs(delta) / 6);
    // A stationary pointer can now be over a different folder.
    if (viewport.scrollTop !== previous) refresh();
  });
}

function findDropTarget(hit: Element | null): HTMLElement | null {
  return hit?.closest<HTMLElement>(`[${DROP_TARGET_ATTRIBUTE}="true"]`) ?? null;
}

export function moveThreadContextDrag(
  point: { x: number; y: number },
  label: { title: string; count: number },
  threads: ReadonlyArray<ThreadContextDropRef>,
) {
  const hit = document.elementFromPoint(point.x, point.y);
  const target = findDropTarget(hit);
  if (target !== overTarget) {
    overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
    target?.setAttribute(DROP_OVER_ATTRIBUTE, "true");
    overTarget = target;
  }
  const project = sidebarProjectDropHandler?.onMove(point, threads);
  if (sidebarProjectDropHandler) {
    scrollSidebarAtEdge(hit, point.y, () => moveThreadContextDrag(point, label, threads));
  }
  setGhost({
    x: point.x,
    y: point.y,
    ...label,
    overComposer: target !== null,
    projectDropLabel: project?.label ?? null,
    threads,
  });
}

export function endThreadContextDrag() {
  stopSidebarScroll();
  sidebarProjectDropHandler?.onEnd();
  overTarget?.removeAttribute(DROP_OVER_ATTRIBUTE);
  overTarget = null;
  setGhost(null);
}

export function dropThreadContext(
  point: { x: number; y: number },
  threads: ReadonlyArray<ThreadContextDropRef>,
): boolean {
  if (threads.length === 0) return false;
  const target = findDropTarget(document.elementFromPoint(point.x, point.y));
  if (target) {
    target.dispatchEvent(new CustomEvent(THREAD_CONTEXT_DROP_EVENT, { detail: threads }));
    return true;
  }
  if (sidebarProjectDropHandler?.onDrop(point, threads)) return true;
  return workspaceDropHandler?.(point, threads) ?? false;
}

export function threadContextDropTargetProps() {
  return { [DROP_TARGET_ATTRIBUTE]: "true" } as const;
}

export function startThreadContextPointerDrag(
  event: PointerEvent,
  threads: ReadonlyArray<ThreadContextDropRef>,
  title: string,
  onStart: () => void = () => {},
) {
  const first = threads[0];
  if (!first || !event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
  return new SidebarPointerSensor({
    event,
    active: scopedThreadKey(first),
    options: {
      distance: 6,
      onAttach: () => {},
      onFinish: endThreadContextDrag,
      onDrop: (point) => dropThreadContext(point, threads),
    },
    onStart,
    onMove: (point) => moveThreadContextDrag(point, { title, count: threads.length }, threads),
    onPending: () => {},
    onAbort: () => {},
    onCancel: () => {},
    onEnd: () => {},
  });
}
