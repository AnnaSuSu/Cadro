import { createMemoryHistory } from "@tanstack/react-router";
import { Persistence } from "@cadro/client-runtime/platform";
import {
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationDispatchCommandError,
  ProjectId,
  WS_METHODS,
  type OrchestrationV2ShellStreamItem,
  type ThreadId,
} from "@cadro/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@cadro/contracts/settings";
import { it as effectIt } from "@effect/vitest";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import "~/index.css";
import * as ConnectionStorage from "~/connection/storage";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readCanMoveThreadWorkspace } from "~/state/threadWorkspace";
import {
  answerRpc,
  ENVIRONMENT_ID,
  PROJECT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";
import { adaptLegacyDescriptorFixture, makeThreadFixture } from "../test-fixtures";
import { SidebarSearchResultRow } from "./sidebar/SidebarThreadRow";

// The socket is the only fake layer; see test/appScenarios.renders.tsx.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

vi.mock(import("~/state/threadWorkspace"), { spy: true });

it("drags a titled thread from the search palette after collapsing its sidebar folder", async () => {
  await page.viewport(1400, 900);
  const [first, second] = [threadWithHistory("visible", 1), threadWithHistory("search-target", 1)];
  using _environment = installFakeEnvironment([first, second]);
  using _descriptor = adaptLegacyDescriptorFixture();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    boringSidebarEnabled: true,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${first.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const folder = page.getByRole("button", { name: /^render/ });
  await expect.element(folder).toHaveAttribute("aria-expanded", "true");
  // A removed row fades out as a clone without its test id, so match the live row only.
  const secondRow = page.getByTestId("sidebar-row-folder").filter({ hasText: second.title });
  await expect.element(secondRow).toBeInTheDocument();
  // The shift guard drops pointer presses on a row that appeared under 500ms ago; keys pass.
  folder.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(secondRow).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Search threads" }).click();
  const palette = page.getByTestId("command-palette");
  await userEvent.fill(palette.getByRole("combobox"), "search-target");
  const result = palette.getByRole("option", { name: /Thread search-target/ });
  await expect.element(result).toBeVisible();
  const bounds = result.element().getBoundingClientRect();
  const pointer = (type: string, x: number, y: number) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: x,
      clientY: y,
    });
  using _release = {
    [Symbol.dispose]: () => document.dispatchEvent(pointer("pointerup", -100, 100)),
  };
  await act(() => {
    result.element().dispatchEvent(pointer("pointerdown", bounds.x + 10, bounds.y + 10));
    document.dispatchEvent(pointer("pointermove", bounds.x + 30, bounds.y + 10));
  });
  await vi.waitFor(() => {
    expect(
      document.querySelector('body > div[aria-hidden="true"].pointer-events-none')?.textContent,
    ).toBe(second.title);
  });
  expect(document.querySelector("[data-command-palette]")).toBeNull();
  await act(() => document.dispatchEvent(pointer("pointermove", -100, 100)));
  await vi.waitFor(() => {
    expect(
      document.querySelector('body > div[aria-hidden="true"].pointer-events-none')?.textContent,
    ).toBe(second.title);
  });
  await act(() => document.dispatchEvent(pointer("pointermove", bounds.x + 30, bounds.y + 10)));
  await vi.waitFor(() => {
    expect(
      document.querySelector('body > div[aria-hidden="true"].pointer-events-none')?.textContent,
    ).toBe(second.title);
  });
  await act(() =>
    document.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", bubbles: true })),
  );
  await vi.waitFor(() => {
    expect(document.querySelector('body > div[aria-hidden="true"].pointer-events-none')).toBeNull();
  });
});

effectIt.live("moves between project folders and rejects drops on the current project", () =>
  Effect.gen(function* () {
    appAtomRegistry.reset();
    // Restoring the previous fixture first would trigger the sidebar's guard against shifted rows.
    yield* (yield* Persistence.EnvironmentCacheStore).clear(ENVIRONMENT_ID);
    yield* Effect.promise(dragBetweenProjects);
  }).pipe(Effect.provide(ConnectionStorage.layer)),
);

async function dragBetweenProjects() {
  await page.viewport(1400, 900);
  using _reset = { [Symbol.dispose]: () => appAtomRegistry.reset() };
  const source = threadWithHistory("source", 1);
  const child = threadWithHistory("child", 1);
  const busy = threadWithHistory("busy", 1);
  const threads = [source, child, busy];
  const destination = ProjectId.make("destination");
  using _environment = installFakeEnvironment(threads);
  using _descriptor = adaptLegacyDescriptorFixture();
  // The shared fake advertises no workspace moves and puts every thread in one project.
  using _permission = vi.mocked(readCanMoveThreadWorkspace).mockReturnValue(true);
  const snapshot: OrchestrationV2ShellStreamItem = {
    kind: "snapshot",
    snapshot: {
      schemaVersion: 1,
      snapshotSequence: 1,
      projects: [PROJECT_ID, destination].map((id, index) => ({
        id,
        title: index === 0 ? "Alpha" : "Beta",
        workspaceRoot: `/workspace/${id}`,
        repositoryIdentity: null,
        defaultModelSelection: null,
        scripts: [],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      })),
      threads: threads.map(
        ({ id, title }) =>
          makeThreadFixture({ id, title, projectId: id === child.id ? destination : PROJECT_ID })
            .source,
      ),
      archivedThreads: [],
    },
  };
  using _shell = answerRpc(ORCHESTRATION_V2_WS_METHODS.subscribeShell, () =>
    Stream.make(snapshot, { kind: "synchronized" } as const).pipe(Stream.concat(Stream.never)),
  );
  const message = "Finish or stop the thread's current work before moving it.";
  const move = vi.fn(({ threadId }: { threadId: ThreadId }) =>
    threadId === busy.id
      ? Effect.fail(new OrchestrationDispatchCommandError({ message }))
      : Effect.succeed({ projectId: destination, cwd: "/workspace/destination" }),
  );
  using _moves = answerRpc(WS_METHODS.threadsMoveWorkspace, move);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    boringSidebarEnabled: true,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${source.id}`] }),
  );
  await router.load();
  // AppRoot brings its own router.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const alpha = page.getByRole("button", { name: /^Alpha/ });
  const beta = page.getByRole("button", { name: /^Beta/ });
  const row = screen.getByTestId("sidebar-row-folder").filter({ hasText: source.title });
  const other = screen.getByTestId("sidebar-row-folder").filter({ hasText: child.title });
  await expect.element(row).toBeVisible();
  await expect.element(other).toBeVisible();
  const frame = window.frameElement?.getBoundingClientRect();
  const mouse = (
    type: "mousePressed" | "mouseMoved" | "mouseReleased",
    element: Element,
    offset = 0,
  ) => {
    const rect = element.getBoundingClientRect();
    return cdp().send("Input.dispatchMouseEvent", {
      type,
      x: (frame?.x ?? 0) + rect.left + rect.width / 2 + offset,
      y: (frame?.y ?? 0) + rect.top + rect.height / 2,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
    });
  };
  const ghost = () => document.querySelector('body > div[aria-hidden="true"].pointer-events-none');
  await mouse("mousePressed", row.element());
  await mouse("mouseMoved", row.element(), 15);
  await vi.waitFor(() => expect(ghost()?.textContent).toBe(source.title));
  expect(row.element().closest("li")).toHaveClass("opacity-45");
  await mouse("mouseMoved", other.element());
  await expect.element(beta).toHaveClass("ring-primary/50");
  expect(ghost()?.textContent).toContain("Move to Beta");
  await mouse("mouseMoved", alpha.element());
  await expect.element(beta).not.toHaveClass("ring-primary/50");
  expect(alpha.element()).not.toHaveClass("ring-primary/50");
  expect(ghost()?.textContent).toBe(source.title);
  await mouse("mouseReleased", alpha.element());
  await vi.waitFor(() => expect(ghost()).toBeNull());
  expect(move).not.toHaveBeenCalled();

  beta.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(beta).toHaveAttribute("aria-expanded", "false");
  await mouse("mousePressed", row.element());
  await mouse("mouseMoved", beta.element());
  await expect.element(beta).toHaveClass("ring-primary/50");
  expect(ghost()?.textContent).toContain("Move to Beta");
  await mouse("mouseReleased", beta.element());
  await expect.element(beta).toHaveAttribute("aria-expanded", "true");
  expect(move).toHaveBeenCalledExactlyOnceWith({
    threadId: source.id,
    target: { type: "project", projectId: destination },
  });
  await expect.element(beta).not.toHaveClass("ring-primary/50");
  await expect.element(page.getByText("Moved to Beta", { exact: true })).toBeVisible();
  await expect.element(other).toBeVisible();
  const recent = document.querySelector<HTMLElement>(
    `[data-sidebar-row="recent:${ENVIRONMENT_ID}:${busy.id}"]`,
  )!;
  await mouse("mousePressed", recent);
  await mouse("mouseMoved", other.element());
  await expect.element(beta).toHaveClass("ring-primary/50");
  await mouse("mouseReleased", other.element());
  await expect.element(page.getByText(message, { exact: true })).toBeVisible();
  expect(move).toHaveBeenLastCalledWith({
    threadId: busy.id,
    target: { type: "project", projectId: destination },
  });

  await page.getByRole("button", { name: "Search threads" }).click();
  const palette = page.getByTestId("command-palette");
  await userEvent.fill(palette.getByRole("combobox"), "busy");
  const result = palette.getByRole("option", { name: /Thread busy/ });
  await userEvent.hover(result);
  await mouse("mousePressed", result.element());
  await mouse("mouseMoved", result.element(), 15);
  await expect.element(palette).not.toBeInTheDocument();
  await mouse("mouseMoved", beta.element());
  await expect.element(beta).toHaveClass("ring-primary/50");
  await userEvent.keyboard("{Escape}");
  await expect.element(beta).not.toHaveClass("ring-primary/50");
  await mouse("mouseReleased", beta.element());
  expect(move).toHaveBeenCalledTimes(2);
}

it("keeps focus in the search box when a click picks a search result", async () => {
  const onSelect = vi.fn();
  await using screen = await render(
    <>
      <input aria-label="Search threads" />
      <ul role="listbox">
        <SidebarSearchResultRow
          isSettled={false}
          thread={makeThreadFixture({ title: "Invoice export" })}
          project={null}
          projectDisplayName={null}
          environmentLabel={null}
          environmentMachine="server"
          providerEntryByInstanceId={new Map()}
          isHighlighted={false}
          isRouteActive={false}
          resultId="result-0"
          searchMatch={null}
          searchQuery="invoice"
          onHighlight={() => {}}
          onSelect={onSelect}
          onContextMenu={() => {}}
          onFileDropThreads={() => {}}
        />
      </ul>
    </>,
  );
  const search = screen.getByRole("textbox", { name: "Search threads" });
  await userEvent.click(search);
  await userEvent.click(screen.getByRole("option"));
  expect(onSelect).toHaveBeenCalledOnce();
  // Picking clears the results; a focused result would drop focus, and its recovery scrolls the list.
  await expect.element(search).toHaveFocus();
});
