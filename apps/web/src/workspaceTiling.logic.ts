import type { ScopedThreadRef } from "@cadro/contracts";

export type WorkspaceAxis = "horizontal" | "vertical";
export type WorkspacePreset =
  | "single"
  | "split-horizontal"
  | "split-vertical"
  | "three-left"
  | "three-right"
  | "grid-2x2";

export interface WorkspacePaneSlot {
  readonly id: string;
  readonly threadRef: ScopedThreadRef | null;
}

export interface WorkspaceLayout {
  readonly axis: WorkspaceAxis;
  readonly sections: ReadonlyArray<ReadonlyArray<WorkspacePaneSlot>>;
  readonly primaryRatio: number;
  readonly sectionRatios: readonly [number, number];
}

export interface WorkspaceSelection {
  readonly layout: WorkspaceLayout | null;
  readonly pane: WorkspacePaneSlot | null;
}

export interface WorkspacePoint {
  readonly x: number;
  readonly y: number;
}

export interface WorkspaceRect extends WorkspacePoint {
  readonly width: number;
  readonly height: number;
}

export type WorkspaceSnapSource =
  | { readonly kind: "threads"; readonly threads: ReadonlyArray<ScopedThreadRef> }
  | { readonly kind: "pane"; readonly paneId: string };

export interface WorkspaceSnapTarget {
  readonly kind: "half" | "quarter" | "split" | "replace" | "swap" | "fill";
  readonly rect: WorkspaceRect;
  readonly placement: WorkspaceSelection;
}

const unitRect: WorkspaceRect = { x: 0, y: 0, width: 1, height: 1 };
const presets = {
  single: ["horizontal", [1]],
  "split-horizontal": ["horizontal", [1, 1]],
  "split-vertical": ["vertical", [1, 1]],
  "three-left": ["horizontal", [2, 1]],
  "three-right": ["horizontal", [1, 2]],
  "grid-2x2": ["horizontal", [2, 2]],
} as const satisfies Record<WorkspacePreset, readonly [WorkspaceAxis, readonly number[]]>;

export const workspacePresets = Object.keys(presets) as WorkspacePreset[];

export function sameWorkspaceThread(a: ScopedThreadRef | null, b: ScopedThreadRef | null) {
  return (
    a !== null && b !== null && a.environmentId === b.environmentId && a.threadId === b.threadId
  );
}

export function workspacePanes(layout: WorkspaceLayout | null) {
  return layout?.sections.flat() ?? [];
}

export function clampWorkspaceRatio(ratio: number) {
  return Number.isFinite(ratio) ? Math.min(0.75, Math.max(0.25, ratio)) : 0.5;
}

function newPane(panes: ReadonlyArray<WorkspacePaneSlot>, threadRef: ScopedThreadRef | null) {
  let number = 1;
  while (panes.some((pane) => pane.id === `pane-${number}`)) number++;
  return { id: `pane-${number}`, threadRef };
}

function layoutFromSections(
  axis: WorkspaceAxis,
  sections: WorkspaceLayout["sections"],
  previous?: WorkspaceLayout,
): WorkspaceLayout {
  return {
    axis,
    sections,
    primaryRatio: previous?.primaryRatio ?? 0.5,
    sectionRatios: previous?.sectionRatios ?? [0.5, 0.5],
  };
}

function selection(
  layout: WorkspaceLayout,
  paneId: string | null,
  preferPopulated = false,
): WorkspaceSelection {
  const panes = workspacePanes(layout);
  const requested = panes.find((pane) => pane.id === paneId);
  const pane = preferPopulated
    ? ((requested?.threadRef ? requested : panes.find((pane) => pane.threadRef)) ?? requested)
    : requested;
  return {
    layout: panes.length > 1 ? layout : null,
    pane: pane ?? panes[0] ?? null,
  };
}

export function applyWorkspacePreset(
  layout: WorkspaceLayout | null,
  preset: WorkspacePreset,
  currentThread: ScopedThreadRef | null,
  focusedPaneId: string | null,
): WorkspaceSelection {
  const [axis, sizes] = presets[preset];
  const panes = workspacePanes(layout);
  const focused = panes.find((pane) => pane.id === focusedPaneId);
  const count = sizes.reduce<number>((total, size) => total + size, 0);
  const retained = panes.slice(0, count);
  if (focused?.threadRef && !retained.includes(focused)) retained[count - 1] = focused;
  if (count === 1 && !retained[0]?.threadRef) {
    const fallback = focused?.threadRef ? focused : panes.find((pane) => pane.threadRef);
    if (fallback) retained[0] = fallback;
  }
  if (retained.length === 0) retained.push(newPane(panes, currentThread));
  while (retained.length < count) retained.push(newPane([...panes, ...retained], null));
  let offset = 0;
  const sections = sizes.map((size) => {
    const section = retained.slice(offset, offset + size);
    offset += size;
    return section;
  });
  return selection(layoutFromSections(axis, sections), focusedPaneId, count === 1);
}

export function assignThreadToPane(
  layout: WorkspaceLayout,
  paneId: string,
  threadRef: ScopedThreadRef,
): WorkspaceSelection {
  const panes = workspacePanes(layout);
  const target = panes.find((pane) => pane.id === paneId);
  if (!target || sameWorkspaceThread(target.threadRef, threadRef)) return selection(layout, paneId);
  const existing = panes.find((pane) => sameWorkspaceThread(pane.threadRef, threadRef));
  const sections = layout.sections.map((section) =>
    section.map((pane) =>
      pane === target
        ? { ...pane, threadRef }
        : pane === existing
          ? { ...pane, threadRef: target.threadRef }
          : pane,
    ),
  );
  return selection({ ...layout, sections }, paneId);
}

export function closePane(
  layout: WorkspaceLayout,
  paneId: string,
  focusedPaneId: string | null,
): WorkspaceSelection {
  const sections = layout.sections.flatMap((section) => {
    const remaining = section.filter((pane) => pane.id !== paneId);
    return remaining.length ? [remaining] : [];
  });
  const survivingSection = layout.sections[0]?.every((pane) => pane.id === paneId) ? 1 : 0;
  const sectionRatios: WorkspaceLayout["sectionRatios"] =
    sections.length === 1 ? [layout.sectionRatios[survivingSection], 0.5] : layout.sectionRatios;
  return selection({ ...layout, sections, sectionRatios }, focusedPaneId, true);
}

export function openThreadInSplit(
  layout: WorkspaceLayout | null,
  currentThread: ScopedThreadRef | null,
  focusedPaneId: string | null,
  threadRef: ScopedThreadRef,
): WorkspaceSelection {
  if (!layout && sameWorkspaceThread(currentThread, threadRef)) {
    return applyWorkspacePreset(null, "split-horizontal", currentThread, null);
  }
  const panes = workspacePanes(layout);
  const existing = panes.find((pane) => sameWorkspaceThread(pane.threadRef, threadRef));
  if (layout && existing) return selection(layout, existing.id);
  const empty = panes.find((pane) => pane.threadRef === null);
  if (layout && empty) return assignThreadToPane(layout, empty.id, threadRef);
  if (!layout) {
    const current = newPane([], currentThread);
    const next = newPane([current], threadRef);
    return selection(layoutFromSections("horizontal", [[current], [next]]), next.id);
  }
  const sectionIndex = layout.sections.findIndex(
    (section) => section.length < 2 && section.some((pane) => pane.id === focusedPaneId),
  );
  const splitSection =
    sectionIndex >= 0 ? sectionIndex : layout.sections.findIndex((section) => section.length < 2);
  if (splitSection < 0) return assignThreadToPane(layout, focusedPaneId ?? panes[0]!.id, threadRef);
  const next = newPane(panes, threadRef);
  const sections = layout.sections.map((section, index) =>
    index === splitSection ? [...section, next] : section,
  );
  return selection({ ...layout, sections }, next.id);
}

export function splitWorkspaceRect(
  rect: WorkspaceRect,
  axis: WorkspaceAxis,
  ratio: number,
): readonly [WorkspaceRect, WorkspaceRect] {
  if (axis === "horizontal") {
    const width = rect.width * ratio;
    return [
      { ...rect, width },
      { ...rect, x: rect.x + width, width: rect.width - width },
    ];
  }
  const height = rect.height * ratio;
  return [
    { ...rect, height },
    { ...rect, y: rect.y + height, height: rect.height - height },
  ];
}

export function otherWorkspaceAxis(axis: WorkspaceAxis): WorkspaceAxis {
  return axis === "horizontal" ? "vertical" : "horizontal";
}

export function workspaceSectionRects(layout: WorkspaceLayout, bounds = unitRect) {
  return layout.sections.length === 2
    ? splitWorkspaceRect(bounds, layout.axis, layout.primaryRatio)
    : [bounds];
}

export function workspacePaneRects(layout: WorkspaceLayout, bounds = unitRect) {
  const sections = workspaceSectionRects(layout, bounds);
  return layout.sections.flatMap((section, index) => {
    const rect = sections[index]!;
    const rects =
      section.length === 2
        ? splitWorkspaceRect(rect, otherWorkspaceAxis(layout.axis), layout.sectionRatios[index]!)
        : [rect];
    return section.map((pane, slot) => ({ pane, rect: rects[slot]!, section: index, slot }));
  });
}

function incomingPanes(
  panes: ReadonlyArray<WorkspacePaneSlot>,
  source: WorkspaceSnapSource,
): ReadonlyArray<WorkspacePaneSlot> {
  if (source.kind === "pane") return panes.filter((pane) => pane.id === source.paneId);
  const incoming: WorkspacePaneSlot[] = [];
  for (const threadRef of source.threads) {
    if (incoming.some((pane) => sameWorkspaceThread(pane.threadRef, threadRef))) continue;
    incoming.push(
      panes.find((pane) => sameWorkspaceThread(pane.threadRef, threadRef)) ??
        newPane([...panes, ...incoming], threadRef),
    );
    if (incoming.length === 4) break;
  }
  return incoming;
}

function edgePlacement(
  axis: WorkspaceAxis,
  side: number,
  corner: number | null,
  incoming: ReadonlyArray<WorkspacePaneSlot>,
  remaining: ReadonlyArray<WorkspacePaneSlot>,
  panes: ReadonlyArray<WorkspacePaneSlot>,
): WorkspaceLayout | null {
  // Fill the opposite section first; an edge remains a half when its own section fits one pane.
  const recipients = [...incoming, ...remaining];
  if (recipients.length > 4) return null;
  const first = recipients[0]!;
  const opposite = recipients.slice(1, 3);
  const adjacent = recipients[3];
  const blank = () => newPane([...panes, ...recipients, ...opposite], null);
  if (opposite.length === 0) opposite.push(blank());
  const own =
    corner !== null || adjacent
      ? corner === 1
        ? [adjacent ?? blank(), first]
        : [first, adjacent ?? blank()]
      : [first];
  return layoutFromSections(axis, side === 0 ? [own, opposite] : [opposite, own]);
}

function pointInRect(point: WorkspacePoint, rect: WorkspaceRect) {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  );
}

export function resolveWorkspaceSnapDrop(input: {
  readonly bounds: WorkspaceRect;
  readonly point: WorkspacePoint;
  readonly layout: WorkspaceLayout | null;
  readonly currentThread: ScopedThreadRef | null;
  readonly source: WorkspaceSnapSource;
}): WorkspaceSnapTarget | null {
  const { bounds, point, currentThread, source } = input;
  if (!pointInRect(point, bounds)) return null;
  const draftLayout =
    input.layout ?? layoutFromSections("horizontal", [[newPane([], currentThread)]]);
  const panes = workspacePanes(draftLayout);
  const incoming = incomingPanes(panes, source);
  const first = incoming[0];
  if (!first) return null;
  const targetFor = (layout: WorkspaceLayout, kind: WorkspaceSnapTarget["kind"]) => {
    const landed = workspacePaneRects(layout, bounds).find(({ pane }) => pane.id === first.id);
    return landed ? { kind, rect: landed.rect, placement: selection(layout, first.id) } : null;
  };
  const x = (point.x - bounds.x) / bounds.width;
  const y = (point.y - bounds.y) / bounds.height;
  const edgeX = x < 0.18 ? 0 : x >= 0.82 ? 1 : null;
  const edgeY = y < 0.18 ? 0 : y >= 0.82 ? 1 : null;
  const remaining = panes.filter((pane) => pane.threadRef !== null && !incoming.includes(pane));
  if (edgeX !== null || edgeY !== null || !input.layout) {
    const axis = edgeX === null && edgeY !== null ? "vertical" : "horizontal";
    const side = edgeX ?? edgeY ?? (x < 0.5 ? 0 : 1);
    const corner = edgeX === null ? null : edgeY;
    // A full workspace reserves capacity for all the dragged threads, replacing at the drop point.
    const hit = workspacePaneRects(draftLayout, bounds).find(({ rect }) =>
      pointInRect(point, rect),
    );
    const opposite = axis === draftLayout.axis ? draftLayout.sections[1 - side] : undefined;
    const retained = [
      ...remaining.filter((pane) => pane !== hit?.pane && opposite?.includes(pane)),
      ...remaining.filter((pane) => pane !== hit?.pane && !opposite?.includes(pane)),
      ...remaining.filter((pane) => pane === hit?.pane),
    ].slice(0, 4 - incoming.length);
    const edge = edgePlacement(axis, side, corner, incoming, retained, panes);
    if (edge) return targetFor(edge, edge.sections[side]?.length === 2 ? "quarter" : "half");
  }

  const hit = workspacePaneRects(draftLayout, bounds).find(({ rect }) => pointInRect(point, rect));
  if (!hit) return null;
  const { pane, rect, section, slot } = hit;
  const sectionPanes = draftLayout.sections[section]!;
  const secondaryAxis = otherWorkspaceAxis(draftLayout.axis);
  const offset =
    secondaryAxis === "horizontal"
      ? (point.x - rect.x) / rect.width
      : (point.y - rect.y) / rect.height;

  if (incoming.length === 1 && pane === first) return null;
  if (
    incoming.length === 1 &&
    pane !== first &&
    pane.threadRef &&
    sectionPanes.length === 1 &&
    (offset < 0.25 || offset >= 0.75) &&
    panes.length < 4
  ) {
    const sections = draftLayout.sections.flatMap((slots, index) => {
      if (index === section) return [offset < 0.25 ? [first, pane] : [pane, first]];
      const kept = slots.filter((entry) => entry !== first);
      return kept.length ? [kept] : [];
    });
    const layout = layoutFromSections(draftLayout.axis, sections, draftLayout);
    if (sections.length === 1) {
      return targetFor(
        { ...layout, sectionRatios: [draftLayout.sectionRatios[section]!, 0.5] },
        "split",
      );
    }
    return targetFor(layout, "split");
  }

  if (incoming.length === 1) {
    const sections = draftLayout.sections.map((slots, index) =>
      slots.map((entry, position) => {
        if (index === section && position === slot) return first;
        return entry === first ? pane : entry;
      }),
    );
    return targetFor(
      { ...draftLayout, sections },
      !pane.threadRef ? "fill" : panes.includes(first) ? "swap" : "replace",
    );
  }

  const retained = remaining
    .filter((entry) => entry !== pane)
    .concat(remaining.filter((entry) => entry === pane))
    .slice(0, 4 - incoming.length);
  const layout = edgePlacement(
    draftLayout.axis,
    section,
    sectionPanes.length === 2 ? slot : null,
    incoming,
    retained,
    panes,
  );
  return layout ? targetFor(layout, "split") : null;
}

export function applyWorkspaceSnapDrop(target: WorkspaceSnapTarget): WorkspaceSelection {
  return target.placement;
}
