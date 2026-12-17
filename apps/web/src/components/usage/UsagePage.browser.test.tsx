import { RegistryContext } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { UsagePage } from "./UsagePage";

const refresh = vi.hoisted(() => vi.fn());
const connected = Atom.make(false).pipe(Atom.keepAlive);

vi.mock(import("~/state/presentation"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const presentations = Atom.make((get) => {
    const presentation = (label: string) => ({
      entry: { target: { label } },
      connection: { phase: "connected" },
      serverConfig: { providers: [] },
    });
    const entries = new Map([["desk", presentation("Desk")]]);
    if (get(connected)) entries.set("remote", presentation("Remote"));
    return entries;
  });
  return {
    ...actual,
    environmentPresentations: {
      ...actual.environmentPresentations,
      presentationsAtom: presentations as never,
      presentationsWithProvidersAtom: presentations as never,
    },
  };
});

vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => refresh) as never,
}));

it("only refreshes limits on request, including when another environment connects", async () => {
  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsagePage />
    </RegistryContext.Provider>,
  );
  const button = page.getByRole("button", { name: "Refresh limits" });
  await expect.element(button).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
  await act(async () => appAtomRegistry.set(connected, true));
  expect(refresh).not.toHaveBeenCalled();
  await button.click();
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledWith({ environmentId: "desk", input: {} });
  expect(refresh).toHaveBeenCalledWith({ environmentId: "remote", input: {} });
});
