import { scopeThreadRef } from "@cadro/client-runtime/environment";
import type { EnvironmentThreadShell } from "@cadro/client-runtime/state/models";
import type { ScopedThreadRef } from "@cadro/contracts";
import { useGT } from "gt-react";
import { GripHorizontalIcon, Maximize2Icon, XIcon } from "lucide-react";
import { type CSSProperties, type PointerEvent, useLayoutEffect, useRef } from "react";

import { ComposerHandleContext } from "../../composerHandleContext";
import { isElectron } from "../../env";
import type { SideChatParentPanel } from "../../lib/sideChatPane";
import { cn } from "../../lib/utils";
import { useQuietThreadShell, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentShellStatus } from "../../state/shell";
import { useEnvironmentThread } from "../../state/threads";
import {
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
} from "../../threadRoutes";
import {
  otherWorkspaceAxis,
  sameWorkspaceThread,
  workspacePaneRects,
  workspaceSectionRects,
  type WorkspaceAxis,
  type WorkspaceLayout,
  type WorkspacePaneSlot,
  type WorkspaceRect,
} from "../../workspaceTiling.logic";
import { useWorkspaceTilingStore, type WorkspacePaneAction } from "../../workspaceTilingStore";
import ChatView from "../ChatView";
import { useOpenThreadFamily } from "../ThreadRouteView";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BackgroundThreadContext, HiddenThreadContext } from "../chat/backgroundThread";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceFloatingThreadWindow } from "./WorkspaceFloatingThreadWindow";
import { WorkspaceLayoutPicker } from "./WorkspaceLayoutPicker";
import { commitWorkspacePaneDrop } from "./WorkspaceSnapDropOverlay";
import { useWorkspaceThreadNavigator } from "./workspaceTilingNavigation";

function positionStyle({ x, y, width, height }: WorkspaceRect): CSSProperties {
  return {
    left: `${x * 100}%`,
    top: `${y * 100}%`,
    width: `${width * 100}%`,
    height: `${height * 100}%`,
  };
}

const gridRect: WorkspaceRect = { x: 0, y: 0, width: 1, height: 1 };

export function WorkspaceTilingView({
  layout,
  currentThread,
}: {
  readonly layout: WorkspaceLayout;
  readonly currentThread: ScopedThreadRef | null;
}) {
  const panes = workspacePaneRects(layout);
  const focusedPaneId = useWorkspaceTilingStore((state) => state.focusedPaneId);
  const floatingThread = useWorkspaceTilingStore((state) => state.floatingThread);
  const floatingAnchorSide = useWorkspaceTilingStore((state) => state.floatingAnchorSide);
  // oxlint-disable-next-line cadro/no-unreasoned-state-sync -- registers the desktop surface for side-thread opens outside this component
  useLayoutEffect(() => {
    const { setTiledActive } = useWorkspaceTilingStore.getState();
    setTiledActive(true);
    return () => setTiledActive(false);
  }, []);
  const slots = layout.sections.flat();
  const threads = useVisibleThreadShells(slots.some((pane) => pane.threadRef === null));
  const recent = threads
    .filter(
      (thread) =>
        !thread.deletedAt &&
        !thread.archivedAt &&
        !slots.some((pane) =>
          sameWorkspaceThread(pane.threadRef, scopeThreadRef(thread.environmentId, thread.id)),
        ),
    )
    .toSorted((a, b) =>
      (b.latestUserMessageAt ?? b.createdAt).localeCompare(a.latestUserMessageAt ?? a.createdAt),
    )
    .slice(0, 6);
  const gt = useGT();
  return (
    <SidebarInset
      data-workspace-tiling-surface
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="justify-end border-b">
        <div className="[-webkit-app-region:no-drag]">
          <WorkspaceLayoutPicker currentThread={currentThread} />
        </div>
      </WorkspacePageHeader>
      <div className="relative min-h-0 flex-1 overflow-hidden" data-workspace-tiling-grid>
        {panes.map(({ pane, rect }) => (
          <WorkspaceSplitPane
            key={pane.id}
            pane={pane}
            rect={rect}
            focused={focusedPaneId === pane.id}
            currentThread={currentThread}
            recent={recent}
          />
        ))}
        {layout.sections.length === 2 ? (
          <WorkspaceSplitter
            axis={layout.axis}
            rect={gridRect}
            ratio={layout.primaryRatio}
            label={gt("Resize workspace panes")}
            setRatio={(ratio) => useWorkspaceTilingStore.getState().setPrimaryRatio(ratio)}
          />
        ) : null}
        {workspaceSectionRects(layout).map((rect, index) => {
          if (layout.sections[index]?.length !== 2) return null;
          const section = index === 0 ? 0 : 1;
          return (
            <WorkspaceSplitter
              key={section}
              axis={otherWorkspaceAxis(layout.axis)}
              rect={rect}
              ratio={layout.sectionRatios[section]}
              label={gt("Resize workspace panes")}
              setRatio={(ratio) =>
                useWorkspaceTilingStore.getState().setSectionRatio(section, ratio)
              }
            />
          );
        })}
        {floatingThread ? (
          <WorkspaceFloatingThreadWindow
            threadRef={floatingThread}
            anchorSide={floatingAnchorSide}
            currentThread={currentThread}
          />
        ) : null}
      </div>
    </SidebarInset>
  );
}

function WorkspaceSplitter({
  axis,
  rect,
  ratio,
  label,
  setRatio,
}: {
  readonly axis: WorkspaceAxis;
  readonly rect: WorkspaceRect;
  readonly ratio: number;
  readonly label: string;
  readonly setRatio: (ratio: number) => void;
}) {
  const horizontal = axis === "horizontal";
  const bounds = horizontal ? rect.width : rect.height;
  const offset = horizontal ? rect.x : rect.y;
  const boundary = offset + bounds * ratio;
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={horizontal ? "vertical" : "horizontal"}
      aria-valuemin={25}
      aria-valuemax={75}
      aria-valuenow={Math.round(ratio * 100)}
      className={cn(
        "absolute z-10 flex touch-none items-center justify-center outline-none hover:bg-primary/10 focus-visible:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        horizontal
          ? "w-2 -translate-x-1/2 cursor-col-resize"
          : "h-2 -translate-y-1/2 cursor-row-resize",
      )}
      style={
        horizontal
          ? { left: `${boundary * 100}%`, top: `${rect.y * 100}%`, height: `${rect.height * 100}%` }
          : { top: `${boundary * 100}%`, left: `${rect.x * 100}%`, width: `${rect.width * 100}%` }
      }
      onPointerDown={(event) => {
        if (event.isPrimary && event.button === 0)
          event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const grid = event.currentTarget.parentElement?.getBoundingClientRect();
        if (!grid) return;
        const position = horizontal
          ? (event.clientX - grid.x) / grid.width
          : (event.clientY - grid.y) / grid.height;
        setRatio((position - offset) / bounds);
      }}
      onKeyDown={(event) => {
        const step =
          event.key === (horizontal ? "ArrowLeft" : "ArrowUp")
            ? -0.05
            : event.key === (horizontal ? "ArrowRight" : "ArrowDown")
              ? 0.05
              : 0;
        if (!step) return;
        event.preventDefault();
        setRatio(ratio + step);
      }}
    >
      <span
        className={cn("pointer-events-none bg-border", horizontal ? "h-full w-px" : "h-px w-full")}
      />
    </div>
  );
}

function WorkspaceSplitPane({
  pane,
  rect,
  focused,
  currentThread,
  recent,
}: {
  readonly pane: WorkspacePaneSlot;
  readonly rect: WorkspaceRect;
  readonly focused: boolean;
  readonly currentThread: ScopedThreadRef | null;
  readonly recent: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const navigate = useWorkspaceThreadNavigator();
  const shell = useQuietThreadShell(pane.threadRef);
  const title = shell?.title ?? (pane.threadRef ? gt("Thread") : gt("Empty pane"));
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  const focus = () => {
    const store = useWorkspaceTilingStore.getState();
    if (store.focusedPaneId !== pane.id) navigate(store.focusPane(pane.id));
  };
  const maximize = (action?: WorkspacePaneAction) =>
    navigate(useWorkspaceTilingStore.getState().toggleMaximizePane(pane.id, action));
  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
    dragStart.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const start = dragStart.current;
    if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const point = { x: event.clientX, y: event.clientY };
    const store = useWorkspaceTilingStore.getState();
    if (store.draggingPane) store.movePaneDrag(point);
    else if (Math.hypot(point.x - start.x, point.y - start.y) >= 6)
      store.startPaneDrag(pane.id, point);
  };
  const endDrag = () => {
    dragStart.current = null;
    const store = useWorkspaceTilingStore.getState();
    if (store.draggingPane?.paneId === pane.id) store.endPaneDrag();
  };
  return (
    <section
      aria-label={title}
      data-workspace-pane={pane.id}
      data-workspace-pane-focused={focused}
      className={cn(
        "absolute flex min-h-0 min-w-0 flex-col overflow-hidden bg-background",
        focused &&
          "after:pointer-events-none after:absolute after:inset-0 after:z-10 after:ring-2 after:ring-primary/60 after:ring-inset",
      )}
      style={positionStyle(rect)}
      onPointerDownCapture={(event) => {
        if (
          event.button !== 0 ||
          (event.target instanceof Element && event.target.closest("[data-workspace-pane-control]"))
        )
          return;
        focus();
      }}
      onFocusCapture={(event) => {
        if (event.target.closest("[data-workspace-pane-control]")) return;
        focus();
      }}
    >
      <header
        className={cn(
          "flex h-8 shrink-0 items-center gap-0.5 border-b px-1",
          focused ? "bg-primary/5" : "bg-muted/35",
        )}
      >
        <button
          type="button"
          data-workspace-pane-drag
          className="flex h-full min-w-0 flex-1 cursor-grab touch-none select-none items-center gap-1.5 px-1.5 text-start text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:cursor-grabbing"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={(event) => {
            if (useWorkspaceTilingStore.getState().draggingPane?.paneId === pane.id) {
              navigate(
                commitWorkspacePaneDrop(
                  { x: event.clientX, y: event.clientY },
                  pane.id,
                  currentThread,
                ),
              );
            }
            endDrag();
          }}
          onLostPointerCapture={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={(event) => {
            if (event.key === "Escape" && dragStart.current) {
              endDrag();
              event.stopPropagation();
            }
          }}
        >
          <GripHorizontalIcon
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground"
          />
          <span className="truncate">{title}</span>
        </button>
        {pane.threadRef ? (
          <Button
            size="icon-xs"
            variant="ghost"
            data-workspace-pane-control
            aria-label={gt("Maximize pane")}
            title={gt("Maximize pane")}
            onClick={() => maximize()}
          >
            <Maximize2Icon />
          </Button>
        ) : null}
        <Button
          size="icon-xs"
          variant="ghost"
          data-workspace-pane-control
          aria-label={gt("Close pane")}
          title={gt("Close pane")}
          onClick={() => {
            const next = useWorkspaceTilingStore.getState().closePane(pane.id);
            navigate(next, useWorkspaceTilingStore.getState().layout === null);
          }}
        >
          <XIcon />
        </Button>
      </header>
      {pane.threadRef ? (
        <WorkspacePaneChat
          paneId={pane.id}
          threadRef={pane.threadRef}
          background={!focused}
          maximize={maximize}
        />
      ) : (
        <WorkspaceEmptyPaneSlot
          recent={recent}
          onPick={(threadRef) =>
            navigate(useWorkspaceTilingStore.getState().assignPaneThread(pane.id, threadRef))
          }
        />
      )}
    </section>
  );
}

function WorkspacePaneChat({
  paneId,
  threadRef,
  background,
  maximize,
}: {
  readonly paneId: string;
  readonly threadRef: ScopedThreadRef;
  readonly background: boolean;
  readonly maximize: (action: WorkspacePaneAction) => void;
}) {
  const gt = useGT();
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
  const panel: SideChatParentPanel = {
    hostRef: threadRef,
    openToolDiff: (target) => maximize({ kind: "diff", target }),
    runShellCommand: (command) => maximize({ kind: "shell", command }),
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-side-chat-pane={paneId}>
      {renderState === "ready" || (shell !== null && renderState === "loading") ? (
        <BackgroundThreadContext value={true}>
          <HiddenThreadContext value={background}>
            <ComposerHandleContext value={null}>
              <ChatView
                key={paneId}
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
  );
}

function WorkspaceEmptyPaneSlot({
  recent,
  onPick,
}: {
  readonly recent: ReadonlyArray<EnvironmentThreadShell>;
  readonly onPick: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto scrollbar-gutter-both">
      <div className="m-auto w-full max-w-72 px-5 py-4">
        <p className="text-sm text-muted-foreground">
          {gt("Drop a thread here or choose a recent thread.")}
        </p>
        {recent.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1">
            {recent.map((thread) => (
              <li key={`${thread.environmentId}:${thread.id}`}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onPick(scopeThreadRef(thread.environmentId, thread.id))}
                >
                  <span className="truncate">{thread.title}</span>
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
