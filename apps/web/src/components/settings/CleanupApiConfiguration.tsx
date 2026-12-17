import {
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  type EnvironmentId,
  isSecretReference,
  type ProviderInstanceId,
  type SecretReference,
  type ServerProvider,
  type ServerSettings,
  TextGeneratorConfig,
  type TextGeneratorModel,
} from "@cadro/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import { RefreshCwIcon, ServerIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { T, useGT, useMessages, Var } from "gt-react";

import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import type { MessageResolver } from "../../i18n/messages";
import { useEnvironmentScope } from "../../state/session";
import {
  checkTextGeneratorConfig,
  nextTextGeneratorId,
  rereadTextGeneratorModels,
  testTextGeneratorModel,
  TEXT_GENERATOR_PRESETS,
  textGeneratorBrand,
  textGeneratorDisplayName,
  useTextGeneratorModels,
  type TextGeneratorPreset,
} from "../../textGenerators";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  useComboboxFilter,
} from "../ui/combobox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Spinner } from "../ui/spinner";
import { SecretSourceInput, useSecretSources } from "./SecretSourceInput";

const decodeTextGenerator = Schema.decodeUnknownOption(TextGeneratorConfig);
const CUSTOM_PRESET = TEXT_GENERATOR_PRESETS.find((preset) => preset.id === "custom")!;

export interface CleanupApiChoice {
  readonly key: string;
  readonly preset: TextGeneratorPreset;
  readonly savedId: ProviderInstanceId | null;
  readonly savedConfig: TextGeneratorConfig | null;
  readonly label: string;
}

/** Pure-API choices for voice cleanup, matching saved generators to presets without agent clutter. */
export function cleanupApiChoices(
  settings: Pick<ServerSettings, "textGenerators">,
  resolve: MessageResolver,
): ReadonlyArray<CleanupApiChoice> {
  const savedEntries = Object.entries(settings.textGenerators) as Array<
    [ProviderInstanceId, TextGeneratorConfig]
  >;
  const claimed = new Set<ProviderInstanceId>();
  const choices: CleanupApiChoice[] = [];

  for (const preset of TEXT_GENERATOR_PRESETS) {
    if (preset.id === "custom") continue;
    const match = savedEntries.find(
      ([id, config]) =>
        !claimed.has(id) &&
        ((config.baseUrl === preset.baseUrl && config.kind === preset.kind) || id === preset.id),
    );
    if (match) claimed.add(match[0]);
    choices.push({
      key: preset.id,
      preset,
      savedId: match?.[0] ?? null,
      savedConfig: match?.[1] ?? null,
      label: match ? textGeneratorDisplayName(match[1], resolve) : resolve(preset.label),
    });
  }

  const customEntries = savedEntries.filter(([id]) => !claimed.has(id));
  if (customEntries.length === 0) {
    choices.push({
      key: "custom",
      preset: CUSTOM_PRESET,
      savedId: null,
      savedConfig: null,
      label: resolve(CUSTOM_PRESET.label),
    });
  } else {
    for (const [id, config] of customEntries) {
      choices.push({
        key: `saved:${id}`,
        preset: CUSTOM_PRESET,
        savedId: id,
        savedConfig: config,
        label: textGeneratorDisplayName(config, resolve),
      });
    }
    choices.push({
      key: "custom:new",
      preset: CUSTOM_PRESET,
      savedId: null,
      savedConfig: null,
      label: resolve(CUSTOM_PRESET.label),
    });
  }

  return choices;
}

export function CleanupApiIcon({
  choice,
  className = "size-4 shrink-0",
}: {
  readonly choice: CleanupApiChoice;
  readonly className?: string;
}) {
  if (choice.preset.id === "custom" && choice.savedConfig === null) {
    return <ServerIcon aria-hidden className={className} />;
  }
  const config = choice.savedConfig ?? choice.preset;
  const brand = textGeneratorBrand(config);
  if (brand === "openaiCompatible") {
    return <ServerIcon aria-hidden className={className} />;
  }
  return (
    <ProviderInstanceIcon
      driverKind={brand}
      displayName={choice.label}
      iconClassName={className}
      badgeContent="none"
    />
  );
}

function CleanupModelCombobox({
  models,
  value,
  onChange,
  disabled,
}: {
  readonly models: ReadonlyArray<TextGeneratorModel>;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const { contains } = useComboboxFilter();
  const items =
    value && !models.some((entry) => entry.id === value)
      ? [{ id: value, name: value }, ...models]
      : models;
  const selected = items.find((entry) => entry.id === value) ?? null;
  const [inputValue, setInputValue] = useState(selected?.name ?? value);
  return (
    <Combobox
      items={items}
      itemToStringLabel={(entry: TextGeneratorModel) => entry.name}
      itemToStringValue={(entry: TextGeneratorModel) => entry.id}
      filter={(entry: TextGeneratorModel, query) =>
        contains(entry.name, query) || contains(entry.id, query)
      }
      value={selected}
      inputValue={inputValue}
      onInputValueChange={(next, details) => {
        setInputValue(next);
        if (details.reason === "input-change") onChange(next);
      }}
      onValueChange={(entry) => {
        const next = entry?.id ?? "";
        setInputValue(entry?.name ?? next);
        onChange(next);
      }}
      autoHighlight
      disabled={disabled}
    >
      <ComboboxInput
        id="cleanup-api-model"
        aria-label={gt("Model")}
        placeholder={gt("Search models")}
        size="sm"
      />
      <ComboboxPopup>
        <ComboboxEmpty>
          <T>No models match.</T>
        </ComboboxEmpty>
        <ComboboxList className="max-h-64">
          {(entry: TextGeneratorModel) => (
            <ComboboxItem key={entry.id} value={entry}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{entry.name}</span>
                {entry.name !== entry.id ? (
                  <span className="truncate text-xs text-muted-foreground">{entry.id}</span>
                ) : null}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

interface CleanupApiConfigurationProps {
  readonly environmentId: EnvironmentId;
  readonly choice: CleanupApiChoice;
  readonly active: boolean;
  readonly activeModel: string | undefined;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly close: () => void;
}

/** Single-step API + model configuration dialog dedicated to voice transcript cleanup. */
export function CleanupApiConfiguration(props: CleanupApiConfigurationProps) {
  if (props.choice.savedId !== null && props.choice.savedConfig !== null) {
    return (
      <SavedCleanupApiConfiguration
        {...props}
        savedId={props.choice.savedId}
        savedConfig={props.choice.savedConfig}
      />
    );
  }
  return <CleanupApiConfigurationForm {...props} savedModels={null} />;
}

function SavedCleanupApiConfiguration({
  savedId,
  savedConfig,
  ...rest
}: CleanupApiConfigurationProps & {
  readonly savedId: ProviderInstanceId;
  readonly savedConfig: TextGeneratorConfig;
}) {
  const savedModels = useTextGeneratorModels(rest.environmentId, savedId, savedConfig);
  return <CleanupApiConfigurationForm {...rest} savedModels={savedModels} />;
}

function CleanupApiConfigurationForm({
  environmentId,
  choice,
  active,
  activeModel,
  providers,
  savedModels,
  close,
}: CleanupApiConfigurationProps & {
  readonly savedModels: AsyncResult.AsyncResult<ReadonlyArray<TextGeneratorModel>, string> | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const formId = useId();
  const envSettings = useEnvironmentSettings(environmentId);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const secretSources = useSecretSources(environmentId);
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const canWriteSettings = useEnvironmentScope(environmentId, AuthSettingsWriteScope);

  const savedConfig = choice.savedConfig;
  const isCustom = choice.preset.id === "custom";
  const [baseUrl, setBaseUrl] = useState(savedConfig?.baseUrl ?? choice.preset.baseUrl);
  const [keyDraft, setKeyDraft] = useState<string | SecretReference>(
    isSecretReference(savedConfig?.apiKey) ? savedConfig.apiKey : "",
  );
  const [keyValid, setKeyValid] = useState(true);
  const [model, setModel] = useState(active ? (activeModel ?? "") : "");
  const [probedModels, setProbedModels] = useState<ReadonlyArray<TextGeneratorModel> | null>(null);
  const [probingModels, setProbingModels] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    readonly model: string;
    readonly error: string | null;
  } | null>(null);
  const [remove, setRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fetchGeneration = useRef(0);

  const storedKey = typeof savedConfig?.apiKey === "string" ? savedConfig.apiKey : "";
  const apiKey = typeof keyDraft === "string" ? keyDraft.trim() || storedKey : keyDraft;
  const keyRequired = savedConfig === null && !isCustom;
  const config = decodeTextGenerator({
    kind: savedConfig?.kind ?? choice.preset.kind,
    ...(savedConfig?.label ? { label: savedConfig.label } : {}),
    baseUrl: baseUrl.trim(),
    apiKey,
    enabled: true,
  });
  const canFetchModels = keyValid && Option.isSome(config) && (!keyRequired || apiKey !== "");
  const keyChanged =
    typeof keyDraft === "string"
      ? keyDraft.trim().length > 0
      : !isSecretReference(savedConfig?.apiKey) ||
        savedConfig.apiKey.provider !== keyDraft.provider ||
        savedConfig.apiKey.reference !== keyDraft.reference;
  const configChanged =
    savedConfig === null ||
    !savedConfig.enabled ||
    baseUrl.trim() !== savedConfig.baseUrl ||
    keyChanged;
  const models =
    probedModels ??
    (!configChanged && savedModels && AsyncResult.isSuccess(savedModels)
      ? savedModels.value
      : null);
  const loadingModels =
    probingModels ||
    (!configChanged &&
      probedModels === null &&
      probeError === null &&
      savedModels !== null &&
      AsyncResult.isWaiting(savedModels));
  const modelError =
    probeError ??
    (!configChanged && savedModels
      ? (Option.getOrUndefined(AsyncResult.error(savedModels)) ?? null)
      : null);
  const trimmedModel = model.trim();
  const company = choice.savedConfig
    ? textGeneratorDisplayName(choice.savedConfig, messages)
    : choice.label;
  const canSubmit =
    canWriteSettings &&
    (!configChanged || canManageProviders) &&
    canFetchModels &&
    trimmedModel.length > 0;
  const canTest =
    choice.savedId !== null && !configChanged && trimmedModel.length > 0 && !busy && !testing;
  const shownTest = testResult?.model === trimmedModel ? testResult : null;

  const fetchModels = async (targetConfig: TextGeneratorConfig) => {
    const generation = ++fetchGeneration.current;
    const probeId = choice.savedId ?? nextTextGeneratorId(choice.preset.id, envSettings, providers);
    setProbingModels(true);
    setProbeError(null);
    const result = await checkTextGeneratorConfig(environmentId, probeId, targetConfig);
    if (fetchGeneration.current !== generation) return;
    setProbingModels(false);
    if ("error" in result) {
      setProbeError(result.error);
      return;
    }
    setProbedModels(result.models);
  };

  const maybeLoadModels = () => {
    if (!canFetchModels || loadingModels || models !== null) return;
    void fetchModels(config.value);
  };

  const runTest = async () => {
    if (!canTest || choice.savedId === null) return;
    setTesting(true);
    setTestResult(null);
    const failure = await testTextGeneratorModel(environmentId, choice.savedId, trimmedModel);
    setTesting(false);
    setTestResult({ model: trimmedModel, error: failure });
  };

  const submit = () => {
    if (!canSubmit || busy || Option.isNone(config)) return;
    setError("");
    setBusy(true);
    const id = choice.savedId ?? nextTextGeneratorId(choice.preset.id, envSettings, providers);
    const nextSelection = { instanceId: id, model: trimmedModel };
    if (configChanged) {
      updateSettings(
        {
          textGenerators: { [id]: config.value },
          speechPostProcessingModelSelection: nextSelection,
        },
        {
          onSaved: () => {
            rereadTextGeneratorModels(environmentId, id);
            setBusy(false);
            close();
          },
          onFailed: () => {
            setBusy(false);
            setError(gt("Couldn’t save this change. Check your connection and try again."));
          },
        },
      );
      return;
    }
    updateSettings(
      { speechPostProcessingModelSelection: nextSelection },
      {
        onSaved: () => {
          setBusy(false);
          close();
        },
        onFailed: () => {
          setBusy(false);
          setError(gt("Couldn’t save this change. Check your connection and try again."));
        },
      },
    );
  };

  const removeKey = () => {
    if (choice.savedId === null || !canManageProviders || busy) return;
    setError("");
    setBusy(true);
    updateSettings(
      {
        textGenerators: { [choice.savedId]: null },
        ...(active ? { speechPostProcessingModelSelection: null } : {}),
      },
      {
        onSaved: () => {
          setBusy(false);
          close();
        },
        onFailed: () => {
          setBusy(false);
          setError(gt("Couldn’t save this change. Check your connection and try again."));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup className="max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>
            {remove
              ? gt("Remove the {company} key?", { company })
              : savedConfig
                ? gt("Manage {company} key", { company })
                : company}
          </DialogTitle>
          <DialogDescription>
            {gt(
              "Off by default. Sends the transcript and nearby draft text, never audio, to the cleanup model.",
            )}
          </DialogDescription>
        </DialogHeader>
        {!remove ? (
          <DialogPanel>
            <form
              id={formId}
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                submit();
              }}
            >
              {isCustom ? (
                <div className="grid gap-1.5">
                  <Label htmlFor="cleanup-api-url">
                    <T>Base URL</T>
                  </Label>
                  <Input
                    id="cleanup-api-url"
                    placeholder="https://api.openai.com/v1"
                    value={baseUrl}
                    disabled={busy || !canManageProviders}
                    spellCheck={false}
                    autoFocus={savedConfig === null}
                    onChange={(event) => {
                      setBaseUrl(event.target.value);
                      setProbedModels(null);
                      setProbeError(null);
                      setError("");
                    }}
                    onBlur={maybeLoadModels}
                  />
                </div>
              ) : null}
              {canManageProviders ? (
                <div className="grid gap-1.5">
                  <Label htmlFor="cleanup-api-key">
                    {savedConfig
                      ? gt("Replace API key")
                      : keyRequired
                        ? gt("API key")
                        : gt("API key (optional)")}
                  </Label>
                  <SecretSourceInput
                    id="cleanup-api-key"
                    aria-label={gt("API key")}
                    placeholder={gt("Enter API key")}
                    value={keyDraft}
                    configured={storedKey !== ""}
                    disabled={busy}
                    sources={secretSources}
                    autoFocus={savedConfig === null && !isCustom}
                    onChange={(event) => {
                      setKeyDraft(event.target.value);
                      setProbeError(null);
                      setError("");
                    }}
                    onSecretChange={(secret) => {
                      setKeyDraft(secret ?? "");
                      setProbeError(null);
                      setError("");
                    }}
                    onValidityChange={setKeyValid}
                    onBlur={maybeLoadModels}
                  />
                  {savedConfig ? (
                    <p className="text-xs text-muted-foreground">
                      {gt("Leave blank to keep the saved key.")}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="cleanup-api-model">
                    <T>Model</T>
                  </Label>
                  <div className="flex items-center gap-1">
                    {canTest ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={testing}
                        onClick={() => void runTest()}
                      >
                        {testing ? <Spinner /> : null}
                        <T>Test</T>
                      </Button>
                    ) : null}
                    {canFetchModels ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={loadingModels || busy}
                        onClick={() => void fetchModels(config.value)}
                      >
                        <RefreshCwIcon
                          aria-hidden
                          className={loadingModels ? "size-3 animate-spin" : "size-3"}
                        />
                        <T>Refresh</T>
                      </Button>
                    ) : null}
                  </div>
                </div>
                {models && models.length > 0 ? (
                  <CleanupModelCombobox
                    models={models}
                    value={model}
                    onChange={(next) => {
                      setModel(next);
                      setTestResult(null);
                    }}
                    disabled={busy}
                  />
                ) : (
                  <Input
                    id="cleanup-api-model"
                    aria-label={gt("Model")}
                    placeholder="gpt-4.1-mini"
                    value={model}
                    disabled={busy}
                    spellCheck={false}
                    onChange={(event) => {
                      setModel(event.target.value);
                      setTestResult(null);
                    }}
                  />
                )}
                {loadingModels ? (
                  <p role="status" className="text-xs text-muted-foreground">
                    {gt("Loading the model list.")}
                  </p>
                ) : modelError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {modelError}
                  </p>
                ) : shownTest?.error ? (
                  <p role="alert" className="text-xs text-destructive">
                    {shownTest.error}
                  </p>
                ) : shownTest ? (
                  <p role="status" className="text-xs text-muted-foreground">
                    <T>
                      <Var>{shownTest.model}</Var> answered. It works.
                    </T>
                  </p>
                ) : null}
              </div>
            </form>
          </DialogPanel>
        ) : null}
        {error ? (
          <p className="px-6 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          {choice.savedId !== null && canManageProviders && !remove ? (
            <div className="sm:mr-auto">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setRemove(true)}
              >
                <T>Remove key…</T>
              </Button>
            </div>
          ) : null}
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={close}>
            <T>Cancel</T>
          </Button>
          {remove ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={removeKey}
            >
              <T>Remove key</T>
            </Button>
          ) : (
            <Button type="submit" form={formId} size="sm" disabled={busy || !canSubmit}>
              {active && !configChanged ? gt("Save", { $context: "verb" }) : gt("Save and enable")}
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
