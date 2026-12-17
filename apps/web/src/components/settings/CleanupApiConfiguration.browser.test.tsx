import { DEFAULT_SERVER_SETTINGS, EnvironmentId, ProviderInstanceId } from "@cadro/contracts";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";

import { m } from "../../i18n/messages";
import { render } from "../../../test/render";
import { CleanupApiConfiguration, cleanupApiChoices } from "./CleanupApiConfiguration";

const updateSettings = vi.hoisted(() =>
  vi.fn<(patch: unknown, options?: { onSaved?: () => void }) => void>((_patch, options) => {
    options?.onSaved?.();
  }),
);
const checkTextGeneratorConfig = vi.hoisted(() =>
  vi.fn<typeof import("../../textGenerators").checkTextGeneratorConfig>(async () => ({
    models: [
      { id: "gpt-4.1-mini", name: "gpt-4.1-mini" },
      { id: "gpt-4o-mini", name: "gpt-4o-mini" },
    ],
  })),
);

vi.mock("../../hooks/useSettings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useSettings")>()),
  useEnvironmentSettings: () => ({
    ...DEFAULT_SERVER_SETTINGS,
    textGenerators: {
      openai: {
        kind: "openaiCompatible",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "__cadro_secret_redacted__",
        enabled: true,
      },
    },
  }),
  useUpdateEnvironmentSettings: () => updateSettings,
}));

vi.mock("../../state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/session")>()),
  useEnvironmentScope: () => true,
}));

vi.mock("../../textGenerators", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../textGenerators")>()),
  checkTextGeneratorConfig,
  useTextGeneratorModels: () =>
    AsyncResult.success([
      { id: "gpt-4.1-mini", name: "gpt-4.1-mini" },
      { id: "gpt-4o-mini", name: "gpt-4o-mini" },
    ]),
}));

it("lets a saved OpenAI cleanup API switch models in one step without re-entering the key", async () => {
  updateSettings.mockClear();
  const close = vi.fn();
  const choices = cleanupApiChoices(
    {
      textGenerators: {
        [ProviderInstanceId.make("openai")]: {
          kind: "openaiCompatible",
          baseUrl: "https://api.openai.com/v1",
          apiKey: "__cadro_secret_redacted__",
          enabled: true,
        },
      },
    },
    m,
  );
  const openai = choices.find((choice) => choice.key === "openai")!;

  await using _screen = await render(
    <CleanupApiConfiguration
      environmentId={EnvironmentId.make("local")}
      choice={openai}
      active
      activeModel="gpt-4o-mini"
      providers={[]}
      close={close}
    />,
  );

  const modelInput = page.getByLabelText("Model");
  await userEvent.click(modelInput);
  await userEvent.click(page.getByRole("option", { name: "gpt-4.1-mini" }));
  await userEvent.click(page.getByRole("button", { name: "Save" }));

  expect(updateSettings).toHaveBeenCalledOnce();
  expect(updateSettings.mock.calls[0]?.[0]).toEqual({
    speechPostProcessingModelSelection: {
      instanceId: ProviderInstanceId.make("openai"),
      model: "gpt-4.1-mini",
    },
  });
  expect(close).toHaveBeenCalledOnce();
});

it("saves a custom OpenAI-compatible endpoint and cleanup model in one click", async () => {
  updateSettings.mockClear();
  const close = vi.fn();
  const choices = cleanupApiChoices({ textGenerators: {} }, m);
  const custom = choices.find((choice) => choice.key === "custom")!;

  await using _screen = await render(
    <CleanupApiConfiguration
      environmentId={EnvironmentId.make("local")}
      choice={custom}
      active={false}
      activeModel={undefined}
      providers={[]}
      close={close}
    />,
  );

  await userEvent.type(page.getByLabelText("Base URL"), "https://proxy.example/v1");
  await userEvent.type(page.getByLabelText("API key"), "sk-custom");
  await userEvent.type(page.getByLabelText("Model"), "deepseek-chat");
  // The open model list hides the footer from the accessibility tree until the pointer leaves it.
  await userEvent.click(page.getByText("Save and enable", { exact: true }));

  expect(updateSettings).toHaveBeenCalledOnce();
  expect(updateSettings.mock.calls[0]?.[0]).toEqual({
    textGenerators: {
      [ProviderInstanceId.make("custom")]: {
        kind: "openaiCompatible",
        baseUrl: "https://proxy.example/v1",
        apiKey: "sk-custom",
        enabled: true,
      },
    },
    speechPostProcessingModelSelection: {
      instanceId: ProviderInstanceId.make("custom"),
      model: "deepseek-chat",
    },
  });
  expect(close).toHaveBeenCalledOnce();
});
