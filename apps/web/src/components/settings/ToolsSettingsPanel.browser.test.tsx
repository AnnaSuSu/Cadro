import { createMemoryHistory } from "@tanstack/react-router";
import {
  DEFAULT_CLIENT_SETTINGS,
  DEFAULT_SERVER_SETTINGS,
  WS_METHODS,
  type ServerSettingsPatch,
} from "@cadro/contracts";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { AppRoot } from "~/AppRoot";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  answerRpc,
  emitServerSettings,
  installFakeEnvironment,
  type FakeDriver,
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

function installToolsEnvironment() {
  const cleanup = new DisposableStack();
  cleanup.use(installFakeEnvironment([]));
  cleanup.use(answerRpc(WS_METHODS.toolsAgentMcpServers, () => Effect.succeed({ servers: [] })));
  const previousSettings = getClientSettings();
  cleanup.defer(() => __setClientSettingsForTests(previousSettings));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  return cleanup;
}

async function renderTools() {
  const router = getRouter(createMemoryHistory({ initialEntries: ["/settings/tools"] }));
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  return { router, [Symbol.asyncDispose]: () => app[Symbol.asyncDispose]() };
}

it("turns the gateway on and off in Tools with no servers configured", async () => {
  using _environment = installToolsEnvironment();
  let enabled = false;
  const updates: ServerSettingsPatch[] = [];
  using _servers = answerRpc(WS_METHODS.mcpGatewayServers, () =>
    Effect.succeed({ enabled, servers: [] }),
  );
  using _save = answerRpc(
    WS_METHODS.serverUpdateSettings,
    ({ patch }: { patch: ServerSettingsPatch }) => {
      updates.push(patch);
      enabled = patch.mcpGatewayEnabled ?? enabled;
      const settings = { ...DEFAULT_SERVER_SETTINGS, mcpGatewayEnabled: enabled };
      emitServerSettings(settings);
      return Effect.succeed(settings);
    },
  );
  await using app = await renderTools();
  const gateway = page.getByRole("switch", { name: "MCP gateway" });
  await expect.element(page.getByText("No MCP servers", { exact: true })).toBeVisible();
  await expect.element(gateway).not.toBeChecked();
  await userEvent.click(gateway);
  await expect.element(gateway).toBeChecked();
  await vi.waitFor(() => expect(updates).toEqual([{ mcpGatewayEnabled: true }]));
  await app.router.navigate({ to: "/settings/labs" });
  await expect.element(gateway).toBeChecked();
  await app.router.navigate({ to: "/settings/tools" });
  await userEvent.click(gateway);
  await vi.waitFor(() =>
    expect(updates).toEqual([{ mcpGatewayEnabled: true }, { mcpGatewayEnabled: false }]),
  );
  await expect.element(gateway).not.toBeChecked();
});

it("refreshes the server row after signing in with a callback and signing out", async () => {
  using _environment = installToolsEnvironment();
  const summary = "https://notes.example.test/mcp";
  const callbackUrl = "http://localhost/callback?code=fixture";
  let signedIn = false;
  emitServerSettings({
    ...DEFAULT_SERVER_SETTINGS,
    mcpGatewayEnabled: true,
    mcpServers: {
      notes: { enabled: true, transport: { type: "http", url: summary, headers: [] } },
    },
  });
  using _servers = answerRpc(WS_METHODS.mcpGatewayServers, () =>
    Effect.succeed({
      enabled: true,
      servers: [{ name: "notes", summary, signIn: signedIn ? "signed-in" : "signed-out" }],
    }),
  );
  const start = vi.fn(() =>
    Effect.succeed({ authorizationUrl: "https://notes.example.test/approve" }),
  );
  const complete = vi.fn(() => {
    signedIn = true;
    return Effect.succeed({ signedInAt: "2026-01-01T00:00:00.000Z" });
  });
  const signOut = vi.fn(() => {
    signedIn = false;
    return Effect.void;
  });
  using _start = answerRpc(WS_METHODS.mcpGatewaySignInStart, start);
  using _complete = answerRpc(WS_METHODS.mcpGatewaySignInComplete, complete);
  using _signOut = answerRpc(WS_METHODS.mcpGatewaySignOut, signOut);
  await using _app = await renderTools();
  const signInButton = page.getByRole("button", { name: "Sign in to notes" });
  await userEvent.click(signInButton);
  expect(start).toHaveBeenCalledWith({ server: "notes" });
  const dialog = page.getByRole("dialog", { name: "Sign in to notes" });
  const finish = dialog.getByRole("button", { name: "Finish sign-in" });
  await expect.element(finish).toBeDisabled();
  await userEvent.fill(dialog.getByRole("textbox"), callbackUrl);
  await userEvent.click(finish);
  const signOutButton = page.getByRole("button", { name: "Sign out of notes" });
  await expect.element(signOutButton).toBeVisible();
  expect(complete).toHaveBeenCalledWith({ server: "notes", callbackUrl });
  await userEvent.click(signOutButton);
  await expect.element(signInButton).toBeVisible();
  expect(signOut).toHaveBeenCalledWith({ server: "notes" });
});
