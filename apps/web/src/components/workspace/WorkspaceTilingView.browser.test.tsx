import { DEFAULT_CLIENT_SETTINGS } from "@cadro/contracts/settings";
import { formatThreadLink } from "@cadro/shared/threadLinks";
import { createMemoryHistory } from "@tanstack/react-router";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import "~/index.css";
import { THREAD_CONTEXT_DROP_EVENT } from "../chat/threadContextDrag";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { isMacPlatform } from "~/lib/utils";
import { getRouter } from "~/router";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { adaptLegacyDescriptorFixture } from "~/test-fixtures";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import { useWorkspaceTilingStore } from "~/workspaceTilingStore";
import {
  assistantItem,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
  type FakeThread,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const chooseLayout = async (name: string) => {
  await page.getByRole("button", { name: "Snap layouts", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
};

const titledPane = (name: string) => page.getByRole("region", { name, exact: true });
const countPanes = (selector = "[data-workspace-pane]") =>
  document.querySelectorAll(selector).length;

function workspaceMouse() {
  const frame = window.frameElement?.getBoundingClientRect();
  return (type: "mousePressed" | "mouseMoved" | "mouseReleased", x: number, y: number) =>
    cdp().send("Input.dispatchMouseEvent", {
      type,
      x: x + (frame?.x ?? 0),
      y: y + (frame?.y ?? 0),
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
    });
}

async function workspace(
  threads: ReadonlyArray<FakeThread> = ["alpha", "beta", "gamma", "delta"].map((name) =>
    threadWithHistory(name, 1),
  ),
) {
  await page.viewport(1440, 1000);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    boringSidebarEnabled: true,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const environment = installFakeEnvironment(threads);
  const descriptor = adaptLegacyDescriptorFixture();
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${threads[0]!.id}`] }),
  );
  await router.load();
  return {
    router,
    [Symbol.dispose]() {
      useWorkspaceTilingStore.getState().exitSplit();
      useThreadSelectionStore.getState().clearSelection();
      appAtomRegistry.reset();
      descriptor[Symbol.dispose]();
      environment[Symbol.dispose]();
    },
  };
}

async function ensureFolderOpen() {
  const folder = page.getByRole("button", { name: /^render/ });
  await expect.element(folder).toBeVisible();
  if (folder.element().getAttribute("aria-expanded") === "false") {
    folder.element().focus();
    await userEvent.keyboard("{Enter}");
  }
  await expect.element(folder).toHaveAttribute("aria-expanded", "true");
}

it("switches from one to two to four panes, picks recent threads, focuses, maximizes, restores and closes", async () => {
  using app = await workspace();
  await using screen = await render(<AppRoot router={app.router} />, { router: false });
  await ensureFolderOpen();
  await expect.element(page.getByText("Answer 0 for alpha.", { exact: true })).toBeVisible();
  expect(countPanes()).toBe(0);
  await chooseLayout("Side by side");
  await expect.element(titledPane("Thread alpha")).toBeVisible();
  await expect.element(titledPane("Empty pane")).toBeVisible();
  expect(countPanes()).toBe(2);
  await titledPane("Empty pane").getByRole("button", { name: "Thread beta" }).click();
  await expect
    .element(titledPane("Thread beta"))
    .toHaveAttribute("data-workspace-pane-focused", "true");
  await vi.waitFor(() =>
    expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/beta`),
  );

  await chooseLayout("Four-pane grid");
  await vi.waitFor(() => expect(countPanes()).toBe(4));
  expect(countPanes('[data-workspace-pane][aria-label="Empty pane"]')).toBe(2);
  await titledPane("Thread alpha")
    .getByRole("button", { name: "Thread alpha", exact: true })
    .click();
  await expect
    .element(titledPane("Thread alpha"))
    .toHaveAttribute("data-workspace-pane-focused", "true");
  await vi.waitFor(() =>
    expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/alpha`),
  );
  await titledPane("Thread beta").getByRole("button", { name: "Maximize pane" }).click();
  await expect.element(page.getByRole("button", { name: "Restore split" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Toggle right panel" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Toggle terminal drawer" })).toBeVisible();
  expect(countPanes()).toBe(0);
  await vi.waitFor(() =>
    expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/beta`),
  );

  await page.getByRole("button", { name: "Restore split" }).click();
  await vi.waitFor(() => expect(countPanes()).toBe(4));
  await expect
    .element(titledPane("Thread beta"))
    .toHaveAttribute("data-workspace-pane-focused", "true");
  await page.getByRole("button", { name: "Close pane" }).nth(2).click();
  await vi.waitFor(() => expect(countPanes()).toBe(3));
  await titledPane("Empty pane").getByRole("button", { name: "Close pane" }).click();
  await vi.waitFor(() => expect(countPanes()).toBe(2));
  await titledPane("Thread beta").getByRole("button", { name: "Close pane" }).click();
  await vi.waitFor(() => expect(countPanes()).toBe(0));
  await vi.waitFor(() =>
    expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/alpha`),
  );
  const beta = screen.getByTestId("sidebar-row-folder").filter({ hasText: "Thread beta" });
  await expect.element(beta).toBeVisible();
  await beta.click({ modifiers: ["Alt"] });
  await expect
    .element(titledPane("Thread beta"))
    .toHaveAttribute("data-workspace-pane-focused", "true");
  const gamma = screen.getByTestId("sidebar-row-folder").filter({ hasText: "Thread gamma" });
  const mod = isMacPlatform(navigator.platform) ? "Meta" : "Control";
  await gamma.click({ modifiers: ["Alt", mod] });
  expect(useThreadSelectionStore.getState().selectedThreadKeys.size).toBe(1);
  const delta = screen.getByTestId("sidebar-row-folder").filter({ hasText: "Thread delta" });
  await delta.click({ modifiers: ["Alt", "Shift"] });
  expect(useThreadSelectionStore.getState().selectedThreadKeys.size).toBeGreaterThan(1);
  await gamma.click();
  await expect
    .element(titledPane("Thread gamma"))
    .toHaveAttribute("data-workspace-pane-focused", "true");
  expect(countPanes()).toBe(2);
});

it("commits the sidebar snap preview, prioritizes the composer, and swaps from a pane titlebar", async () => {
  using app = await workspace();
  await using screen = await render(<AppRoot router={app.router} />, { router: false });
  await ensureFolderOpen();
  await expect
    .element(page.getByRole("button", { name: "Snap layouts", exact: true }))
    .toBeVisible();
  const row = screen.getByTestId("sidebar-row-folder").filter({ hasText: "Thread beta" });
  await expect.element(row).toBeVisible();
  const start = row.element().getBoundingClientRect();
  const surface = document
    .querySelector("[data-workspace-tiling-surface]")!
    .getBoundingClientRect();
  const point = { x: surface.right - 24, y: surface.top + 90 };
  const composer = document.querySelector('[data-thread-context-drop="true"]')!;
  const mouse = workspaceMouse();
  const editor = composer.querySelector("[data-testid='composer-editor']")!.getBoundingClientRect();
  const composerPoint = { x: editor.x + editor.width / 2, y: editor.y + editor.height / 2 };
  const startPoint = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
  const receivedContext = vi.fn();
  composer.addEventListener(THREAD_CONTEXT_DROP_EVENT, receivedContext, { once: true });
  await mouse("mousePressed", startPoint.x, startPoint.y);
  await mouse("mouseMoved", composerPoint.x, composerPoint.y);
  await expect
    .element(page.elementLocator(composer))
    .toHaveAttribute("data-thread-context-over", "true");
  expect(document.querySelector("[data-workspace-snap-preview]")).toBeNull();
  await mouse("mouseReleased", composerPoint.x, composerPoint.y);
  expect(receivedContext).toHaveBeenCalledOnce();
  expect(countPanes()).toBe(0);

  await mouse("mousePressed", startPoint.x, startPoint.y);
  await mouse("mouseMoved", point.x, point.y);
  const preview = await vi.waitFor(() => {
    const element = document.querySelector('[data-workspace-snap-preview="quarter"]');
    expect(element).not.toBeNull();
    return element!.getBoundingClientRect();
  });
  await mouse("mouseReleased", point.x, point.y);
  await expect.element(titledPane("Thread beta")).toBeVisible();
  expect(countPanes()).toBe(3);
  const landed = titledPane("Thread beta").element().getBoundingClientRect();
  expect(landed.x).toBeCloseTo(preview.x, 0);
  expect(landed.y).toBeCloseTo(preview.y, 0);
  expect(landed.width).toBeCloseTo(preview.width, 0);
  expect(landed.height).toBeCloseTo(preview.height, 0);

  const titlebar = titledPane("Thread beta").getByRole("button", {
    name: "Thread beta",
    exact: true,
  });
  const titleBounds = titlebar.element().getBoundingClientRect();
  const swapTarget = titledPane("Thread alpha").element().getBoundingClientRect();
  const center = {
    x: swapTarget.x + swapTarget.width / 2,
    y: swapTarget.y + swapTarget.height / 2,
  };
  await mouse("mousePressed", titleBounds.x + 18, titleBounds.y + 14);
  try {
    await mouse("mouseMoved", center.x, center.y);
    await expect.element(page.getByText("Swap panes", { exact: true })).toBeVisible();
    expect(useWorkspaceTilingStore.getState().draggingPane).not.toBeNull();
  } finally {
    await mouse("mouseReleased", center.x, center.y);
  }
  await vi.waitFor(() =>
    expect(titledPane("Thread beta").element().getBoundingClientRect().x).toBe(swapTarget.x),
  );
  const divider = page.getByRole("separator", { name: "Resize workspace panes" }).first();
  const bounds = divider.element().getBoundingClientRect();
  await mouse("mousePressed", bounds.x + bounds.width / 2, bounds.y + 100);
  try {
    await mouse("mouseMoved", surface.right - 4, bounds.y + 100);
    await expect.element(divider).toHaveAttribute("aria-valuenow", "75");
  } finally {
    await mouse("mouseReleased", surface.right - 4, bounds.y + 100);
  }
});

it("opens side threads over the split, keeps the panes usable, and moves the window or thread", async () => {
  const parent = threadWithHistory("floating-parent", 12);
  const neighbor = threadWithHistory("floating-neighbor", 1);
  const child = { ...threadWithHistory("worker", 1), providerSubagentOf: parent.id };
  const sideChat = { ...threadWithHistory("follow-up", 1), sideChatOf: parent.id };
  const links = [child, sideChat]
    .map(({ id, title }) =>
      formatThreadLink({ environmentId: ENVIRONMENT_ID, threadId: id }, title),
    )
    .join(" ");
  using app = await workspace([
    {
      ...parent,
      items: [
        ...parent.items.slice(0, -1),
        assistantItem(
          parent.id,
          parent.runs.at(-1)!.id,
          "floating-parent-links",
          parent.items.length - 1,
          links,
        ),
      ],
    },
    neighbor,
    child,
    sideChat,
  ]);
  // AppRoot owns the memory router used to verify pane and full-thread navigation.
  await using screen = await render(<AppRoot router={app.router} />, { router: false });
  await chooseLayout("Side by side");
  await titledPane("Empty pane").getByRole("button", { name: neighbor.title }).click();
  const parentPane = titledPane(parent.title);
  const parentElement = parentPane.element();
  const neighborPane = titledPane(neighbor.title);
  const neighborElement = neighborPane.element();
  const workerLink = parentPane.getByRole("link", { name: "Thread, Thread worker" });
  const sideChatLink = parentPane.getByRole("link", { name: "Thread, Thread follow-up" });
  const floating = () => screen.container.querySelector("[data-workspace-floating-window]");
  const windowBounds = () => floating()!.getBoundingClientRect();
  const windowRegion = titledPane(child.title);
  const close = () => page.getByRole("button", { name: "Close floating window" });

  await workerLink.click();
  await expect
    .element(windowRegion.getByText("Answer 0 for worker.", { exact: true }))
    .toBeVisible();
  expect(countPanes()).toBe(2);
  expect(parentPane.element()).toBe(parentElement);
  expect(neighborPane.element()).toBe(neighborElement);
  expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${parent.id}`);
  const grid = floating()!.parentElement!.getBoundingClientRect();
  const initial = windowBounds();
  expect(initial.right).toBeCloseTo(grid.right - 16, 0);
  expect(initial.width).toBeCloseTo(Math.min(620, Math.max(360, grid.width * 0.48)), 0);

  const neighborTitle = neighborPane.getByRole("button", { name: neighbor.title, exact: true });
  await neighborTitle.click();
  await expect.element(neighborPane).toHaveAttribute("data-workspace-pane-focused", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(windowRegion).toBeVisible();
  const scroller = parentElement.querySelector<HTMLElement>(".messages-timeline-scroll")!;
  const scrollStart = scroller.scrollTop;
  expect(scrollStart).toBeGreaterThan(0);
  await userEvent.wheel(page.elementLocator(scroller), { delta: { y: -250 } });
  await vi.waitFor(() => expect(scroller.scrollTop).toBeLessThan(scrollStart));
  await userEvent.wheel(page.elementLocator(scroller), { delta: { y: 500 } });
  await expect.element(workerLink).toBeVisible();

  const mouse = workspaceMouse();
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await mouse("mousePressed", x, y);
    try {
      await mouse("mouseMoved", x + dx, y + dy);
    } finally {
      await mouse("mouseReleased", x + dx, y + dy);
    }
  };
  const header = floating()!
    .querySelector("[data-workspace-floating-drag]")!
    .getBoundingClientRect();
  await drag(header.left + 14, header.top + header.height / 2, -120, -48);
  await vi.waitFor(() => expect(windowBounds().x).toBeCloseTo(initial.x - 120, 0));
  const moved = windowBounds();
  expect(moved.y).toBeCloseTo(initial.y - 48, 0);
  await drag(moved.right - 6, moved.bottom - 6, 72, 54);
  await vi.waitFor(() => expect(windowBounds().width).toBeCloseTo(moved.width + 72, 0));
  const resized = windowBounds();
  expect(resized.height).toBeCloseTo(moved.height + 54, 0);

  await sideChatLink.click();
  const sideWindow = titledPane(sideChat.title);
  await expect
    .element(sideWindow.getByText("Answer 0 for follow-up.", { exact: true }))
    .toBeVisible();
  expect(windowBounds().toJSON()).toEqual(resized.toJSON());
  const closeButton = close();
  await expect.element(closeButton).toBeVisible();
  closeButton.element().focus();
  await userEvent.keyboard("{Escape}");
  await expect.element(sideWindow).not.toBeInTheDocument();
  expect(countPanes()).toBe(2);

  await workerLink.click();
  await close().click();
  await expect.element(windowRegion).not.toBeInTheDocument();
  expect(countPanes()).toBe(2);

  await workerLink.click();
  await windowRegion.getByRole("button", { name: "Open in split" }).click();
  await expect.element(windowRegion).toHaveAttribute("data-workspace-pane-focused", "true");
  expect(floating()).toBeNull();
  expect(countPanes()).toBe(3);
  await vi.waitFor(() =>
    expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/worker`),
  );

  await sideChatLink.click();
  await sideWindow.getByRole("button", { name: "Open full thread" }).click();
  await expect.element(page.getByRole("button", { name: "Toggle right panel" })).toBeVisible();
  await vi.waitFor(() =>
    expect(app.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/follow-up`),
  );
  expect(floating()).toBeNull();
  expect(countPanes()).toBe(0);
});
