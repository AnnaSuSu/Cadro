import type { ScopedThreadRef } from "@cadro/contracts";
import { flushSync } from "react-dom";
import { dispatchCommandPalette } from "../commandPaletteStore";
import { startThreadContextPointerDrag } from "./chat/threadContextDrag";

export function startPaletteThreadDrag(
  event: PointerEvent,
  thread: ScopedThreadRef,
  title: string,
) {
  // The document-owned sensor survives closing and unmounting the palette on activation.
  return startThreadContextPointerDrag(event, [{ ...thread, title }], title, () =>
    flushSync(() => dispatchCommandPalette({ _tag: "SetOpen", open: false })),
  );
}
