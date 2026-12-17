import type { ScopedThreadRef } from "@cadro/contracts";
import { useGT } from "gt-react";
import { LayoutGridIcon, Minimize2Icon } from "lucide-react";
import { useState } from "react";

import {
  applyWorkspacePreset,
  workspacePaneRects,
  workspacePresets,
  type WorkspacePreset,
} from "../../workspaceTiling.logic";
import { useWorkspaceTilingStore } from "../../workspaceTilingStore";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { useWorkspaceThreadNavigator } from "./workspaceTilingNavigation";

export function WorkspaceLayoutPicker({
  currentThread,
}: {
  readonly currentThread: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const navigate = useWorkspaceThreadNavigator();
  const [open, setOpen] = useState(false);
  const maximizedPaneId = useWorkspaceTilingStore((state) => state.maximizedPaneId);
  if (maximizedPaneId !== null) {
    const label = gt("Restore split");
    return (
      <Button
        size="icon-sm"
        variant="ghost"
        title={label}
        aria-label={label}
        onClick={() =>
          navigate(useWorkspaceTilingStore.getState().toggleMaximizePane(maximizedPaneId))
        }
      >
        <Minimize2Icon />
      </Button>
    );
  }

  const labels: Record<WorkspacePreset, string> = {
    single: gt("Single pane"),
    "split-horizontal": gt("Side by side"),
    "split-vertical": gt("Stacked panes"),
    "three-left": gt("Two panes on the left"),
    "three-right": gt("Two panes on the right"),
    "grid-2x2": gt("Four-pane grid"),
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt("Snap layouts")}
            title={gt("Snap layouts")}
          />
        }
      >
        <LayoutGridIcon />
      </PopoverTrigger>
      <PopoverPopup align="end" width="sm">
        <PopoverTitle>{gt("Snap layouts")}</PopoverTitle>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {workspacePresets.map((preset) => (
            <Button
              key={preset}
              size="sm"
              variant="outline"
              aria-label={labels[preset]}
              title={labels[preset]}
              onClick={() => {
                setOpen(false);
                navigate(useWorkspaceTilingStore.getState().applyPreset(preset, currentThread));
              }}
            >
              <LayoutIcon preset={preset} />
            </Button>
          ))}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function LayoutIcon({ preset }: { readonly preset: WorkspacePreset }) {
  const { layout } = applyWorkspacePreset(null, preset, null, null);
  const rects = layout
    ? workspacePaneRects(layout, { x: 0, y: 0, width: 36, height: 24 }).map(({ rect }) => rect)
    : [{ x: 0, y: 0, width: 36, height: 24 }];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 36 24"
      className="size-auto h-5 w-8"
      data-workspace-layout-icon
    >
      {rects.map(({ x, y, width, height }) => (
        <rect
          key={`${x}:${y}`}
          x={x + 1}
          y={y + 1}
          width={width - 2}
          height={height - 2}
          rx={2}
          fill="currentColor"
          fillOpacity={0.15}
          stroke="currentColor"
          strokeOpacity={0.6}
        />
      ))}
    </svg>
  );
}
