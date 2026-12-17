import { EnvironmentId, ThreadId } from "@cadro/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  applyWorkspacePreset,
  applyWorkspaceSnapDrop,
  assignThreadToPane,
  clampWorkspaceRatio,
  closePane,
  openThreadInSplit,
  resolveWorkspaceSnapDrop,
  workspacePaneRects,
  workspacePanes,
  type WorkspaceLayout,
  type WorkspaceSnapSource,
} from "./workspaceTiling.logic";

const thread = (id: string) => ({
  environmentId: EnvironmentId.make("local"),
  threadId: ThreadId.make(id),
});
const [a, b, c, d, e] = [thread("a"), thread("b"), thread("c"), thread("d"), thread("e")];
const area = { x: 100, y: 50, width: 800, height: 600 };
const snap = (
  x: number,
  y: number,
  source: WorkspaceSnapSource,
  layout: WorkspaceLayout | null = null,
) =>
  resolveWorkspaceSnapDrop({
    bounds: area,
    point: { x: area.x + area.width * x, y: area.y + area.height * y },
    layout,
    currentThread: a,
    source,
  });

describe("workspace presets and pane edits", () => {
  it.each([
    ["split-horizontal", "horizontal", [1, 1]],
    ["split-vertical", "vertical", [1, 1]],
    ["three-left", "horizontal", [2, 1]],
    ["three-right", "horizontal", [1, 2]],
    ["grid-2x2", "horizontal", [2, 2]],
  ] as const)("creates the %s preset with empty slots", (preset, axis, sizes) => {
    const { layout, pane } = applyWorkspacePreset(null, preset, a, null);
    expect(layout?.axis).toBe(axis);
    expect(layout?.sections.map((section) => section.length)).toEqual(sizes);
    expect(pane?.threadRef).toEqual(a);
    expect(
      workspacePanes(layout)
        .slice(1)
        .every((slot) => slot.threadRef === null),
    ).toBe(true);
  });

  it("reuses an existing thread, swaps assignments, and collapses empty sections", () => {
    const opened = openThreadInSplit(null, a, null, b);
    const second = opened.pane!.id;
    expect(openThreadInSplit(opened.layout, a, null, b).pane?.id).toBe(second);
    const swapped = assignThreadToPane(opened.layout!, second, a);
    const first = workspacePanes(swapped.layout)[0]!;
    expect(first.threadRef).toEqual(b);
    expect(swapped.pane?.threadRef).toEqual(a);
    expect(closePane(swapped.layout!, second, second)).toEqual({ layout: null, pane: first });

    const grid = applyWorkspacePreset(null, "grid-2x2", a, null).layout!;
    const [leftTop, leftBottom, rightTop] = workspacePanes(grid);
    const three = closePane(grid, leftTop!.id, rightTop!.id);
    const two = closePane(three.layout!, leftBottom!.id, rightTop!.id);
    expect(two.layout?.sections.map((section) => section.length)).toEqual([2]);
    expect(two.pane?.id).toBe(rightTop!.id);
  });

  it("retains the focused populated thread when leaving split and clamps divider ratios", () => {
    const opened = openThreadInSplit(null, a, null, b);
    expect(applyWorkspacePreset(opened.layout, "single", a, opened.pane!.id)).toEqual({
      layout: null,
      pane: opened.pane,
    });
    expect([0, 0.4, 1].map(clampWorkspaceRatio)).toEqual([0.25, 0.4, 0.75]);
  });
});

describe("workspace snap geometry", () => {
  it.each([
    [0.03, 0.5, "half", { x: 100, y: 50, width: 400, height: 600 }],
    [0.97, 0.5, "half", { x: 500, y: 50, width: 400, height: 600 }],
    [0.5, 0.03, "half", { x: 100, y: 50, width: 800, height: 300 }],
    [0.5, 0.97, "half", { x: 100, y: 350, width: 800, height: 300 }],
    [0.03, 0.03, "quarter", { x: 100, y: 50, width: 400, height: 300 }],
    [0.97, 0.03, "quarter", { x: 500, y: 50, width: 400, height: 300 }],
    [0.03, 0.97, "quarter", { x: 100, y: 350, width: 400, height: 300 }],
    [0.97, 0.97, "quarter", { x: 500, y: 350, width: 400, height: 300 }],
  ] as const)("matches the committed pane at %s, %s", (x, y, kind, rect) => {
    const target = snap(x, y, { kind: "threads", threads: [b] })!;
    expect(target).toMatchObject({ kind, rect });
    const placed = applyWorkspaceSnapDrop(target);
    expect(
      workspacePaneRects(placed.layout!, area).find(({ pane }) => pane.id === placed.pane?.id)
        ?.rect,
    ).toEqual(rect);
    expect(placed.pane?.threadRef).toEqual(b);
  });

  it("adds a pane inside a section and swaps existing panes in the center", () => {
    const opened = openThreadInSplit(null, a, null, b);
    const layout = { ...opened.layout!, primaryRatio: 0.6 };
    const split = snap(0.75, 0.21, { kind: "threads", threads: [c] }, layout)!;
    expect(split).toMatchObject({
      kind: "split",
      rect: { x: 580, y: 50, width: 320, height: 300 },
    });
    const first = workspacePanes(layout)[0]!;
    const swap = snap(0.75, 0.5, { kind: "pane", paneId: first.id }, layout)!;
    expect(swap.kind).toBe("swap");
    expect(workspacePanes(swap.placement.layout).map((pane) => pane.threadRef)).toEqual([b, a]);
    expect(snap(0.3, 0.5, { kind: "pane", paneId: first.id }, layout)).toBeNull();
    expect(snap(1, 0.5, { kind: "threads", threads: [c] }, layout)).toBeNull();
  });

  it("places up to four dragged threads without duplicates and preserves existing threads when they fit", () => {
    const opened = openThreadInSplit(null, a, null, b);
    const two = snap(0.3, 0.5, { kind: "threads", threads: [c, d] }, opened.layout)!;
    expect(workspacePanes(two.placement.layout).map((pane) => pane.threadRef)).toEqual(
      expect.arrayContaining([a, b, c, d]),
    );
    const three = snap(0.95, 0.5, { kind: "threads", threads: [b, c, b, d] }, opened.layout)!;
    expect(workspacePanes(three.placement.layout).map((pane) => pane.threadRef)).toEqual(
      expect.arrayContaining([a, b, c, d]),
    );
    const four = snap(
      0.95,
      0.95,
      { kind: "threads", threads: [b, c, d, e] },
      two.placement.layout,
    )!;
    const placed = workspacePanes(four.placement.layout);
    expect(placed.map((pane) => pane.threadRef)).toEqual(expect.arrayContaining([b, c, d, e]));
    expect(new Set(placed.map((pane) => pane.id)).size).toBe(4);
    expect(placed).toHaveLength(4);
  });
});
