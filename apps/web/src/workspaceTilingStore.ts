import type { ScopedThreadRef } from "@cadro/contracts";
import { create } from "zustand";
import type { ToolCallDiffTarget } from "./diffPanelStore";
import {
  applyWorkspacePreset,
  applyWorkspaceSnapDrop,
  assignThreadToPane,
  clampWorkspaceRatio,
  closePane,
  openThreadInSplit,
  sameWorkspaceThread,
  workspacePaneRects,
  workspacePanes,
  type WorkspaceLayout,
  type WorkspacePoint,
  type WorkspacePreset,
  type WorkspaceSelection,
  type WorkspaceSnapTarget,
} from "./workspaceTiling.logic";

export type WorkspacePaneAction =
  | { readonly kind: "diff"; readonly target: ToolCallDiffTarget }
  | { readonly kind: "shell"; readonly command: string };

type FloatingAnchorSide = "left" | "right" | null;

const closedFloatingWindow = { floatingThread: null, floatingAnchorSide: null };

interface WorkspaceTilingState {
  readonly layout: WorkspaceLayout | null;
  readonly focusedPaneId: string | null;
  readonly maximizedPaneId: string | null;
  readonly tiledActive: boolean;
  readonly floatingThread: ScopedThreadRef | null;
  readonly floatingAnchorSide: FloatingAnchorSide;
  readonly draggingPane: { readonly paneId: string; readonly point: WorkspacePoint } | null;
  readonly paneAction: {
    readonly threadRef: ScopedThreadRef;
    readonly action: WorkspacePaneAction;
  } | null;
  applyPreset(preset: WorkspacePreset, current: ScopedThreadRef | null): ScopedThreadRef | null;
  openInSplit(thread: ScopedThreadRef, current: ScopedThreadRef | null): ScopedThreadRef | null;
  snapDrop(target: WorkspaceSnapTarget): ScopedThreadRef | null;
  focusPane(id: string): ScopedThreadRef | null;
  assignFocusedPaneThread(thread: ScopedThreadRef): void;
  assignPaneThread(id: string, thread: ScopedThreadRef): ScopedThreadRef | null;
  closePane(id: string): ScopedThreadRef | null;
  toggleMaximizePane(id: string, action?: WorkspacePaneAction): ScopedThreadRef | null;
  exitSplit(paneAction?: WorkspaceTilingState["paneAction"]): void;
  setTiledActive(active: boolean): void;
  openFloatingThread(thread: ScopedThreadRef, source?: ScopedThreadRef | null): void;
  closeFloatingThread(): void;
  setPrimaryRatio(ratio: number): void;
  setSectionRatio(index: 0 | 1, ratio: number): void;
  startPaneDrag(id: string, point: WorkspacePoint): void;
  movePaneDrag(point: WorkspacePoint): void;
  endPaneDrag(): void;
  takePaneAction(threadRef: ScopedThreadRef): WorkspacePaneAction | null;
}

export const useWorkspaceTilingStore = create<WorkspaceTilingState>((set, get) => {
  const apply = ({ layout, pane }: WorkspaceSelection) => {
    set({
      layout,
      focusedPaneId: layout ? (pane?.id ?? null) : null,
      maximizedPaneId: null,
      draggingPane: null,
      paneAction: null,
      ...(layout === null ? closedFloatingWindow : {}),
    });
    return pane?.threadRef ?? null;
  };
  return {
    layout: null,
    focusedPaneId: null,
    maximizedPaneId: null,
    tiledActive: false,
    ...closedFloatingWindow,
    draggingPane: null,
    paneAction: null,
    applyPreset: (preset, current) => {
      const { layout, focusedPaneId } = get();
      return apply(applyWorkspacePreset(layout, preset, current, focusedPaneId));
    },
    openInSplit: (thread, current) => {
      const { layout, focusedPaneId } = get();
      return apply(openThreadInSplit(layout, current, focusedPaneId, thread));
    },
    snapDrop: (target) => apply(applyWorkspaceSnapDrop(target)),
    focusPane: (id) => {
      const pane = workspacePanes(get().layout).find((entry) => entry.id === id);
      if (!pane) return null;
      if (get().focusedPaneId !== id) set({ focusedPaneId: id });
      return pane.threadRef;
    },
    assignFocusedPaneThread: (thread) => {
      const { layout, maximizedPaneId, focusedPaneId, paneAction } = get();
      if (!layout) return;
      const panes = workspacePanes(layout);
      const existing = panes.find((pane) => sameWorkspaceThread(pane.threadRef, thread));
      if (maximizedPaneId !== null) {
        const maximized = panes.find((pane) => pane.id === maximizedPaneId);
        if (sameWorkspaceThread(maximized?.threadRef ?? null, thread)) return;
        if (existing) {
          set({ focusedPaneId: existing.id, maximizedPaneId: existing.id, paneAction: null });
        } else if (paneAction) {
          set({ paneAction: null });
        }
      } else if (existing) {
        get().focusPane(existing.id);
      } else {
        apply(assignThreadToPane(layout, focusedPaneId ?? panes[0]!.id, thread));
      }
    },
    assignPaneThread: (id, thread) => {
      const { layout } = get();
      return layout ? apply(assignThreadToPane(layout, id, thread)) : null;
    },
    closePane: (id) => {
      const { layout, focusedPaneId } = get();
      return layout ? apply(closePane(layout, id, focusedPaneId)) : null;
    },
    toggleMaximizePane: (id, action) => {
      const pane = workspacePanes(get().layout).find((entry) => entry.id === id);
      if (!pane?.threadRef) return null;
      set({
        focusedPaneId: id,
        maximizedPaneId: get().maximizedPaneId === id && !action ? null : id,
        ...closedFloatingWindow,
        draggingPane: null,
        paneAction: action ? { threadRef: pane.threadRef, action } : null,
      });
      return pane.threadRef;
    },
    exitSplit: (paneAction = null) =>
      set({
        layout: null,
        focusedPaneId: null,
        maximizedPaneId: null,
        ...closedFloatingWindow,
        draggingPane: null,
        paneAction,
      }),
    setTiledActive: (tiledActive) =>
      set(tiledActive ? { tiledActive } : { tiledActive, ...closedFloatingWindow }),
    openFloatingThread: (thread, source) => {
      const { layout, tiledActive, maximizedPaneId } = get();
      if (!layout || !tiledActive || maximizedPaneId !== null) return;
      const sourceRect = source
        ? workspacePaneRects(layout).find(({ pane }) => sameWorkspaceThread(pane.threadRef, source))
            ?.rect
        : undefined;
      const centerX = sourceRect ? sourceRect.x + sourceRect.width / 2 : 0.5;
      const floatingAnchorSide = centerX < 0.5 ? "right" : centerX > 0.5 ? "left" : null;
      set({ floatingThread: thread, floatingAnchorSide });
    },
    closeFloatingThread: () => set(closedFloatingWindow),
    setPrimaryRatio: (ratio) => {
      const { layout } = get();
      if (layout) set({ layout: { ...layout, primaryRatio: clampWorkspaceRatio(ratio) } });
    },
    setSectionRatio: (index, ratio) => {
      const { layout } = get();
      if (!layout) return;
      const sectionRatios: [number, number] = [...layout.sectionRatios];
      sectionRatios[index] = clampWorkspaceRatio(ratio);
      set({ layout: { ...layout, sectionRatios } });
    },
    startPaneDrag: (paneId, point) => set({ draggingPane: { paneId, point } }),
    movePaneDrag: (point) => {
      const { draggingPane } = get();
      if (draggingPane) set({ draggingPane: { ...draggingPane, point } });
    },
    endPaneDrag: () => set({ draggingPane: null }),
    takePaneAction: (threadRef) => {
      const { paneAction } = get();
      if (!paneAction || !sameWorkspaceThread(paneAction.threadRef, threadRef)) return null;
      set({ paneAction: null });
      return paneAction.action;
    },
  };
});
