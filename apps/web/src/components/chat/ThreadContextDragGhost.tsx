import { T, Var } from "gt-react";
import { FolderInputIcon, MessagesSquareIcon } from "lucide-react";
import { createPortal } from "react-dom";

import { useThreadContextDragGhost } from "./threadContextDrag";

export function ThreadContextDragGhost() {
  const ghost = useThreadContextDragGhost();
  if (ghost === null) return null;
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 z-[100] flex max-w-72 flex-col gap-1 rounded-lg border bg-popover px-3 py-2 text-sm shadow-lg"
      style={{ transform: `translate(${ghost.x + 12}px, ${ghost.y + 12}px)` }}
    >
      <div className="flex items-center gap-2">
        <MessagesSquareIcon className="size-4 shrink-0 text-secondary-label" />
        <span className="truncate">{ghost.title}</span>
        {ghost.count > 1 ? (
          <span className="shrink-0 rounded-full bg-muted px-1.5 text-xs text-secondary-label">
            +{ghost.count - 1}
          </span>
        ) : null}
      </div>
      {ghost.projectDropLabel != null ? (
        <div className="flex items-center gap-2 text-xs font-medium text-primary">
          <FolderInputIcon className="size-4 shrink-0" />
          <span className="truncate">
            <T>
              Move to <Var>{ghost.projectDropLabel}</Var>
            </T>
          </span>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
