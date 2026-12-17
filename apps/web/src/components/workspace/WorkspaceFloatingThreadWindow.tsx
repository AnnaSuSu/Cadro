import { scopedThreadKey } from "@cadro/client-runtime/environment";
import { sideThreadKindOf } from "@cadro/client-runtime/side-thread";
import { formatSubagentDisplayTitle } from "@cadro/client-runtime/state/subagent-display";
import type { ScopedThreadRef } from "@cadro/contracts";
import { useGT } from "gt-react";
import { Columns2Icon, GripHorizontalIcon, Maximize2Icon, XIcon } from "lucide-react";
import { type PointerEvent, useLayoutEffect, useRef, useState } from "react";

import { ComposerHandleContext } from "../../composerHandleContext";
import { observeResize } from "../../lib/observeResize";
import type { SideChatParentPanel } from "../../lib/sideChatPane";
import { useQuietThreadProjection, useQuietThreadShell } from "../../state/entities";
import { useEnvironmentShellStatus } from "../../state/shell";
import { useEnvironmentThread } from "../../state/threads";
import {
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
} from "../../threadRoutes";
import type { WorkspacePoint, WorkspaceRect } from "../../workspaceTiling.logic";
import { type WorkspacePaneAction, useWorkspaceTilingStore } from "../../workspaceTilingStore";
import ChatView from "../ChatView";
import { useOpenThreadFamily } from "../ThreadRouteView";
import { BackgroundThreadContext, HiddenThreadContext } from "../chat/backgroundThread";
import { Button } from "../ui/button";
import { useWorkspaceThreadNavigator } from "./workspaceTilingNavigation";

type GridSize = Pick<WorkspaceRect, "width" | "height">;
type WindowGesture = "move" | "left" | "right" | "bottom" | "corner";

const MIN_WIDTH = 340;
const MIN_HEIGHT = 280;
const EDGE_GAP = 16;
const ESCAPE_OWNER_SELECTOR =
  '[data-thread-find-bar], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot$="-popup"], [aria-haspopup][aria-expanded="true"], [role="combobox"][aria-expanded="true"]';

const resizeHandles = [
  ["left", "inset-y-2 left-0 w-2 cursor-ew-resize"],
  ["right", "inset-y-2 right-0 w-2 cursor-ew-resize"],
  ["bottom", "inset-x-2 bottom-0 h-2 cursor-ns-resize"],
  ["corner", "right-0 bottom-0 size-4 cursor-nwse-resize"],
] as const;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function clampWindow(rect: WorkspaceRect, grid: GridSize): WorkspaceRect {
  const width = Math.min(rect.width, grid.width);
  const height = Math.min(rect.height, grid.height);
  return {
    width,
    height,
    x: clamp(rect.x, 0, grid.width - width),
    y: clamp(rect.y, 0, grid.height - height),
  };
}

function initialWindow(grid: GridSize, side: "left" | "right" | null): WorkspaceRect {
  const width = Math.min(620, Math.max(360, grid.width * 0.48));
  const height = Math.min(760, Math.max(340, grid.height * 0.82));
  const x =
    side === "left"
      ? EDGE_GAP
      : side === "right"
        ? grid.width - width - EDGE_GAP
        : (grid.width - width) / 2;
  return clampWindow({ x, y: (grid.height - height) / 2, width, height }, grid);
}

function moveWindow(
  rect: WorkspaceRect,
  grid: GridSize,
  gesture: WindowGesture,
  dx: number,
  dy: number,
): WorkspaceRect {
  if (gesture === "move") {
    return clampWindow({ ...rect, x: rect.x + dx, y: rect.y + dy }, grid);
  }

  const minWidth = Math.min(MIN_WIDTH, grid.width);
  const minHeight = Math.min(MIN_HEIGHT, grid.height);
  if (gesture === "left") {
    const right = rect.x + rect.width;
    const x = clamp(rect.x + dx, 0, right - minWidth);
    return { ...rect, x, width: right - x };
  }

  return {
    ...rect,
    width:
      gesture === "bottom" ? rect.width : clamp(rect.width + dx, minWidth, grid.width - rect.x),
    height:
      gesture === "right" ? rect.height : clamp(rect.height + dy, minHeight, grid.height - rect.y),
  };
}

export function WorkspaceFloatingThreadWindow({
  threadRef,
  anchorSide,
  currentThread,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly anchorSide: "left" | "right" | null;
  readonly currentThread: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const navigate = useWorkspaceThreadNavigator();
  const windowRef = useRef<HTMLElement>(null);
  const dragStart = useRef<{ point: WorkspacePoint; rect: WorkspaceRect } | null>(null);
  const [grid, setGrid] = useState<GridSize | null>(null);
  const [placedRect, setPlacedRect] = useState<WorkspaceRect | null>(null);
  // oxlint-disable-next-line cadro/no-unreasoned-state-sync -- keeps the floating window inside the live workspace grid bounds
  useLayoutEffect(() => {
    const container = windowRef.current?.parentElement;
    if (!container) return;
    return observeResize(container, ([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setGrid({ width, height });
    });
  }, []);

  const rect = grid
    ? placedRect
      ? clampWindow(placedRect, grid)
      : initialWindow(grid, anchorSide)
    : null;
  const shell = useQuietThreadShell(threadRef);
  const bootstrapComplete = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(threadRef.environmentId),
  );
  const unlistedThreadDetail = useEnvironmentThread(
    shell === null ? threadRef.environmentId : null,
    shell === null ? threadRef.threadId : null,
  );
  useOpenThreadFamily(threadRef, bootstrapComplete && shell === null);
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete,
    serverThreadExists: shell !== null,
    serverThreadDeleted: shell?.deletedAt != null,
    unlistedThreadDetail,
    draftThreadExists: false,
  });
  const projection = useQuietThreadProjection(threadRef)?.projection;
  const thread = shell ?? projection?.thread;
  const kind = sideThreadKindOf(thread);
  const title = thread
    ? kind === "subagent" || kind === "provider-subagent"
      ? formatSubagentDisplayTitle(thread.title)
      : thread.title
    : gt("Thread");

  const close = () => useWorkspaceTilingStore.getState().closeFloatingThread();
  const openFull = (action?: WorkspacePaneAction) => {
    useWorkspaceTilingStore.getState().exitSplit(action ? { threadRef, action } : null);
    navigate(threadRef);
  };
  const panel: SideChatParentPanel = {
    hostRef: threadRef,
    openToolDiff: (target) => openFull({ kind: "diff", target }),
    runShellCommand: (command) => openFull({ kind: "shell", command }),
  };

  const start = (event: PointerEvent<HTMLElement>) => {
    if (!rect || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = { rect, point: { x: event.clientX, y: event.clientY } };
  };
  const move = (event: PointerEvent<HTMLElement>, gesture: WindowGesture) => {
    const origin = dragStart.current;
    if (!origin || !grid || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const dx = event.clientX - origin.point.x;
    const dy = event.clientY - origin.point.y;
    setPlacedRect(moveWindow(clampWindow(origin.rect, grid), grid, gesture, dx, dy));
  };
  const stop = () => {
    dragStart.current = null;
  };
  return (
    <section
      ref={windowRef}
      aria-label={title}
      data-workspace-floating-window
      className="absolute z-30 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl ring-1 ring-border/60 ring-inset"
      style={
        rect
          ? { left: rect.x, top: rect.y, width: rect.width, height: rect.height }
          : { visibility: "hidden" }
      }
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229 ||
          !(event.target instanceof Element) ||
          !event.currentTarget.contains(event.target) ||
          event.target.closest(ESCAPE_OWNER_SELECTOR)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <header className="flex h-8 shrink-0 items-center gap-0.5 border-b bg-muted/35 px-2">
        <button
          type="button"
          data-workspace-floating-drag
          className="flex h-full min-w-0 flex-1 cursor-grab touch-none select-none items-center gap-1.5 px-1 text-start text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:cursor-grabbing"
          onPointerDown={start}
          onPointerMove={(event) => move(event, "move")}
          onLostPointerCapture={stop}
        >
          <GripHorizontalIcon
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground"
          />
          <span className="truncate">{title}</span>
        </button>
        <Button
          size="icon-xs"
          variant="ghost"
          type="button"
          aria-label={gt("Open in split")}
          title={gt("Open in split")}
          onClick={() => {
            const tiling = useWorkspaceTilingStore.getState();
            const next = tiling.openInSplit(threadRef, currentThread);
            tiling.closeFloatingThread();
            navigate(next);
          }}
        >
          <Columns2Icon />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          type="button"
          aria-label={gt("Open full thread")}
          title={gt("Open full thread")}
          onClick={() => openFull()}
        >
          <Maximize2Icon />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          type="button"
          aria-label={gt("Close floating window")}
          title={gt("Close floating window")}
          onClick={close}
        >
          <XIcon />
        </Button>
      </header>
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        data-side-chat-pane="workspace-floating"
      >
        {renderState === "ready" || (thread && renderState === "loading") ? (
          <BackgroundThreadContext value={true}>
            <HiddenThreadContext value={false}>
              <ComposerHandleContext value={null}>
                <ChatView
                  key={scopedThreadKey(threadRef)}
                  environmentId={threadRef.environmentId}
                  threadId={threadRef.threadId}
                  routeKind="server"
                  embedded={panel}
                />
              </ComposerHandleContext>
            </HiddenThreadContext>
          </BackgroundThreadContext>
        ) : (
          <p
            role="status"
            className="m-3 rounded-md border bg-muted/25 p-3 text-xs text-muted-foreground"
          >
            {renderState === "loading"
              ? gt("Loading the thread…")
              : gt("This thread is no longer available.")}
          </p>
        )}
      </div>
      {resizeHandles.map(([handle, className]) => (
        <div
          key={handle}
          data-workspace-floating-resize={handle}
          aria-hidden="true"
          className={`absolute z-10 touch-none ${className}`}
          onPointerDown={start}
          onPointerMove={(event) => move(event, handle)}
          onLostPointerCapture={stop}
        />
      ))}
    </section>
  );
}
