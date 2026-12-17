import type { ScopedThreadRef } from "@cadro/contracts";
import { useRouter } from "@tanstack/react-router";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useWorkspaceTilingStore } from "../../workspaceTilingStore";

export function useWorkspaceThreadNavigator() {
  const router = useRouter();
  return (threadRef: ScopedThreadRef | null, goHomeWhenEmpty = false) => {
    if (!threadRef) {
      if (goHomeWhenEmpty) void router.navigate({ to: "/" });
      return;
    }
    const target = {
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    } as const;
    if (router.buildLocation(target).pathname !== router.state.location.pathname) {
      void router.navigate(target);
    }
  };
}

export function openWorkspaceThreadInSplit(
  threadRef: ScopedThreadRef,
  current: ScopedThreadRef | null,
  navigate: (target: ScopedThreadRef | null) => void,
) {
  navigate(useWorkspaceTilingStore.getState().openInSplit(threadRef, current));
}

export function useOpenWorkspaceThreadInSplit() {
  const current = useThreadRouteRef();
  const desktop = useMediaQuery("md");
  const navigate = useWorkspaceThreadNavigator();
  return desktop
    ? (threadRef: ScopedThreadRef) => openWorkspaceThreadInSplit(threadRef, current, navigate)
    : undefined;
}
