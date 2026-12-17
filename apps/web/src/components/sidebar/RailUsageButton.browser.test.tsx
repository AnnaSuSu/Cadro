import { EnvironmentId } from "@cadro/contracts";
import { page } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  presentations: new Map<EnvironmentId, unknown>(),
  refreshProviders: vi.fn(),
}));

vi.mock("@effect/atom-react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@effect/atom-react")>()),
  useAtomValue: () => state.presentations,
}));

vi.mock("../../state/use-atom-command", () => ({
  useAtomCommand: () => state.refreshProviders,
}));

import { RailUsageButton } from "./RailUsageButton";

const ENV_ID = EnvironmentId.make("env-local");

function setup(presentations: Map<EnvironmentId, unknown>) {
  state.presentations = presentations;
  state.refreshProviders.mockReset();
  return {
    [Symbol.dispose]() {
      state.presentations = new Map();
      state.refreshProviders.mockReset();
    },
  };
}

describe("RailUsageButton", () => {
  it("disables Refresh limits when no environment is connected", async () => {
    using _env = setup(new Map());
    await using screen = await render(<RailUsageButton />);
    await screen.getByRole("button", { name: "Usage limits" }).click();
    await expect.element(page.getByRole("button", { name: "Refresh limits" })).toBeDisabled();
  });

  it("refreshes connected environments from the usage popover", async () => {
    using _env = setup(
      new Map([
        [
          ENV_ID,
          {
            entry: { enabled: true, target: { label: "Local" } },
            connection: { phase: "connected" },
            serverConfig: { providers: [] },
            refusedRouteIds: [],
          },
        ],
      ]),
    );
    let resolveRefresh!: () => void;
    state.refreshProviders.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveRefresh = resolve;
      }),
    );

    await using screen = await render(<RailUsageButton />);
    await screen.getByRole("button", { name: "Usage limits" }).click();
    const refreshButton = page.getByRole("button", { name: "Refresh limits" });
    await expect.element(refreshButton).toBeEnabled();

    await refreshButton.click();
    expect(state.refreshProviders).toHaveBeenCalledExactlyOnceWith({
      environmentId: ENV_ID,
      input: {},
    });
    await expect.element(refreshButton).toHaveAttribute("aria-busy", "true");
    await expect.element(refreshButton).toBeDisabled();

    resolveRefresh();
    await expect.element(refreshButton).toHaveAttribute("aria-busy", "false");
    await expect.element(refreshButton).toBeEnabled();
  });
});
