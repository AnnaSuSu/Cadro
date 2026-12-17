import { useEffect } from "react";
import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { ThreadRouteView } from "../components/ThreadRouteView";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { workspaceSubpage } from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { WorkspaceTilingView } from "../components/workspace/WorkspaceTilingView";
import { WorkspaceSnapDropOverlay } from "../components/workspace/WorkspaceSnapDropOverlay";
import { useWorkspaceTilingStore } from "../workspaceTilingStore";

function ChatRouteLayout() {
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, subpage } = useShownThreadRouteTarget();
  const desktop = useMediaQuery("md");
  const layout = useWorkspaceTilingStore((state) => state.layout);
  const maximizedPaneId = useWorkspaceTilingStore((state) => state.maximizedPaneId);
  const currentThread = shownTarget?.kind === "server" ? shownTarget.threadRef : null;
  const environmentId = currentThread?.environmentId;
  const threadId = currentThread?.threadId;
  // oxlint-disable-next-line cadro/no-unreasoned-state-sync -- follows browser history and thread navigation originating outside the tiling controls
  useEffect(() => {
    if (desktop && !subpage && environmentId && threadId) {
      useWorkspaceTilingStore.getState().assignFocusedPaneThread({ environmentId, threadId });
    }
  }, [desktop, subpage, environmentId, threadId]);
  const tiled =
    desktop && !subpage && layout !== null && maximizedPaneId === null && currentThread !== null;
  return (
    <>
      {shownTarget?.kind === "server" && !subpage ? (
        <ThreadLinkPrompt threadRef={shownTarget.threadRef} />
      ) : null}
      {tiled ? (
        <WorkspaceTilingView layout={layout} currentThread={currentThread} />
      ) : shownTarget ? (
        <ThreadRouteView
          target={shownTarget}
          presentation={
            subpage === "settings" ? "hidden" : subpage === "usage" ? "background" : "active"
          }
        />
      ) : subpage === "usage" ? (
        <SidebarInset className="h-dvh" />
      ) : null}
      {subpage || !shownTarget ? <Outlet /> : null}
      {desktop && !subpage ? <WorkspaceSnapDropOverlay currentThread={currentThread} /> : null}
      <GlobalVoiceInputIndicator hidden={subpage === "usage"} />
    </>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    return { retainThread: workspaceSubpage(location.pathname) !== null };
  },
  component: ChatRouteLayout,
  // Every match carries the whole location's params, so this layout sees the thread route's too.
  onEnter: ({ context, params }) => retainThreadFindForRouteMatch(context.retainThread, params),
  onStay: ({ context, params }) => retainThreadFindForRouteMatch(context.retainThread, params),
  onLeave: () => retainThreadFindForRoute({ modalPage: false, threadRef: null }),
});

function retainThreadFindForRouteMatch(
  modalPage: boolean,
  params: Partial<Record<"environmentId" | "threadId", string>>,
) {
  const target = resolveThreadRouteTarget(params);
  retainThreadFindForRoute({
    modalPage,
    threadRef: target?.kind === "server" ? target.threadRef : null,
  });
}
