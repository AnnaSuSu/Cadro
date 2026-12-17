import type { ScopedThreadRef } from "@cadro/contracts";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent } from "react";
import { createPortal } from "react-dom";
import { useQuietThreadShell } from "../../state/entities";
import {
  resolveWorkspaceSnapDrop,
  workspacePanes,
  type WorkspacePoint,
  type WorkspaceSnapSource,
} from "../../workspaceTiling.logic";
import { useWorkspaceTilingStore } from "../../workspaceTilingStore";
import {
  registerWorkspaceSnapDropHandler,
  useThreadContextDragGhost,
} from "../chat/threadContextDrag";
import { useWorkspaceThreadNavigator } from "./workspaceTilingNavigation";

function resolveDrop(
  point: WorkspacePoint,
  source: WorkspaceSnapSource,
  currentThread: ScopedThreadRef | null,
) {
  const surface = document
    .elementFromPoint(point.x, point.y)
    ?.closest("[data-workspace-tiling-surface]");
  if (!surface) return null;
  const rect = surface.getBoundingClientRect();
  // The split grid and the normal chat body start below the same titlebar.
  const content = surface.querySelector("[data-workspace-tiling-grid], [data-chat-header]");
  const top =
    content?.matches("[data-chat-header]") === true
      ? content.getBoundingClientRect().bottom
      : (content?.getBoundingClientRect().top ?? rect.top);
  const { layout, maximizedPaneId } = useWorkspaceTilingStore.getState();
  return resolveWorkspaceSnapDrop({
    bounds: { x: rect.x, y: top, width: rect.width, height: rect.bottom - top },
    point: { x: point.x, y: Math.max(top, point.y) },
    source,
    layout: maximizedPaneId === null ? layout : null,
    currentThread,
  });
}

export function commitWorkspacePaneDrop(
  point: WorkspacePoint,
  paneId: string,
  currentThread: ScopedThreadRef | null,
) {
  const target = resolveDrop(point, { kind: "pane", paneId }, currentThread);
  return target ? useWorkspaceTilingStore.getState().snapDrop(target) : null;
}

export function WorkspaceSnapDropOverlay({
  currentThread,
}: {
  readonly currentThread: ScopedThreadRef | null;
}) {
  const navigate = useWorkspaceThreadNavigator();
  const sidebarDrag = useThreadContextDragGhost();
  const paneDrag = useWorkspaceTilingStore((state) => state.draggingPane);
  const drop = useEffectEvent((point: WorkspacePoint, threads: ReadonlyArray<ScopedThreadRef>) => {
    const target = resolveDrop(point, { kind: "threads", threads }, currentThread);
    if (!target) return false;
    navigate(useWorkspaceTilingStore.getState().snapDrop(target));
    return true;
  });
  // oxlint-disable-next-line cadro/no-unreasoned-state-sync -- registers this route's workspace fallback for pointer drops outside composer targets
  useEffect(() => {
    const unregister = registerWorkspaceSnapDropHandler((point, threads) => drop(point, threads));
    return () => {
      unregister();
      useWorkspaceTilingStore.getState().endPaneDrag();
    };
  }, []);

  if (paneDrag) {
    return (
      <SnapPreview
        point={paneDrag.point}
        source={{ kind: "pane", paneId: paneDrag.paneId }}
        currentThread={currentThread}
      />
    );
  }
  if (!sidebarDrag || sidebarDrag.overComposer) return null;
  return (
    <SnapPreview
      point={sidebarDrag}
      source={{ kind: "threads", threads: sidebarDrag.threads }}
      currentThread={currentThread}
    />
  );
}

function SnapPreview({
  point,
  source,
  currentThread,
}: {
  readonly point: WorkspacePoint;
  readonly source: WorkspaceSnapSource;
  readonly currentThread: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const target = resolveDrop(point, source, currentThread);
  const labels = {
    half: gt("Snap to half"),
    quarter: gt("Snap to corner"),
    split: gt("Split pane"),
    replace: gt("Replace pane"),
    swap: gt("Swap panes"),
    fill: gt("Fill pane"),
  };
  return createPortal(
    <>
      {target ? (
        <div
          data-workspace-snap-preview={target.kind}
          className="pointer-events-none fixed z-100 grid place-items-center rounded-md bg-primary/15 ring-2 ring-primary/70 ring-inset"
          style={{
            left: target.rect.x,
            top: target.rect.y,
            width: target.rect.width,
            height: target.rect.height,
          }}
        >
          <span className="rounded-md bg-background/90 px-3 py-1.5 text-sm font-medium text-foreground">
            {labels[target.kind]}
          </span>
        </div>
      ) : null}
      {source.kind === "pane" ? <PaneDragGhost paneId={source.paneId} point={point} /> : null}
    </>,
    document.body,
  );
}

function PaneDragGhost({
  paneId,
  point,
}: {
  readonly paneId: string;
  readonly point: WorkspacePoint;
}) {
  const gt = useGT();
  const threadRef = useWorkspaceTilingStore(
    (state) => workspacePanes(state.layout).find((pane) => pane.id === paneId)?.threadRef ?? null,
  );
  const shell = useQuietThreadShell(threadRef);
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 z-101 max-w-60 truncate rounded-md border bg-popover px-3 py-1.5 text-sm shadow-md"
      style={{ transform: `translate(${point.x + 12}px, ${point.y + 12}px)` }}
    >
      {shell?.title ?? gt("Empty pane")}
    </div>
  );
}
