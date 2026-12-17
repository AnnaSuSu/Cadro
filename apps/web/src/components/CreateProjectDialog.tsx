import { scopeProjectRef } from "@cadro/client-runtime/environment";
import {
  findExistingAddProject,
  getAddProjectInitialQuery,
  resolveAddProjectPath,
} from "@cadro/client-runtime/operations/projects";
import {
  filterFilesystemBrowseEntries,
  getFilesystemBrowsePath,
} from "@cadro/client-runtime/state/filesystem";
import {
  appendBrowsePathSegment,
  ensureBrowseDirectoryPath,
  inferProjectTitleFromPath,
} from "@cadro/client-runtime/state/projects";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@cadro/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProjectIconOverride,
  type ProjectTrackedFolder,
} from "@cadro/contracts";
import { T, useGT, useMessages } from "gt-react";
import { FolderIcon, FolderPlusIcon, FolderUpIcon, XIcon } from "lucide-react";
import { createElement, lazy, Suspense, useId, useState } from "react";
import { create } from "zustand";

import { thrownErrorMessage } from "@cadro/client-runtime/errors";
import { isDesktopLocalConnectionTarget } from "../connection/desktopLocal";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useNewProject } from "../hooks/useNewProject";
import { readLocalApi } from "../localApi";
import { newProjectId } from "../lib/utils";
import { projectIconColorClassName } from "../projectIconColors";
import { useEnvironments, usePrimaryEnvironmentId } from "../state/environments";
import { useProjects } from "../state/entities";
import { filesystemEnvironment, useFilesystemReadAccess } from "../state/filesystem";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQuery } from "../state/query";
import { readEnvironmentScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { getEnvironmentBrowsePlatform } from "./CommandPalette.logic";
import { ProjectMonogram } from "./ProjectMonogram";
import { ProjectIconPickerDialog } from "./settings/ProjectIconPickerDialog";
import { resolveTrackedFolderInput } from "./settings/trackedFolders.logic";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "./ui/select";
import { Spinner } from "./ui/spinner";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

const BROWSE_SUGGESTION_LIMIT = 40;

const LucideProjectIcon = lazy(() =>
  import("../lib/lucideIconByName").then(({ lucideIconByName }) => ({
    default: function LucideProjectIcon(props: { name: string; className: string }) {
      return createElement(lucideIconByName(props.name) ?? FolderIcon, {
        className: props.className,
      });
    },
  })),
);

const useCreateProjectDialogStore = create<{ open: boolean; session: number }>(() => ({
  open: false,
  session: 0,
}));

/** Opens the Codex-style create project modal dialog. */
export function openCreateProjectDialog(): void {
  useCreateProjectDialogStore.setState((state) => ({ open: true, session: state.session + 1 }));
}

function closeCreateProjectDialog(): void {
  useCreateProjectDialogStore.setState({ open: false });
}

export function CreateProjectDialogHost() {
  const open = useCreateProjectDialogStore((state) => state.open);
  const session = useCreateProjectDialogStore((state) => state.session);
  return open ? <CreateProjectDialog key={session} onClose={closeCreateProjectDialog} /> : null;
}

function SelectedProjectIconPreview({ icon }: { readonly icon: ProjectIconOverride | null }) {
  if (icon === null) {
    return <FolderIcon className="size-4.5 text-foreground/80" aria-hidden />;
  }
  if (icon.kind === "monogram") {
    return <ProjectMonogram text={icon.text} color={icon.color} className="size-5 text-xs" />;
  }
  if (icon.kind === "emoji") {
    return (
      <span aria-hidden className="text-base leading-none">
        {icon.emoji}
      </span>
    );
  }
  const colorClassName = projectIconColorClassName(icon.color);
  return (
    <Suspense fallback={<FolderIcon className="size-4.5 text-foreground/80" aria-hidden />}>
      <LucideProjectIcon name={icon.name} className={`size-4.5 ${colorClassName}`} />
    </Suspense>
  );
}

interface InlineFolderPickerProps {
  readonly environmentId: EnvironmentId;
  readonly initialDirectory: string;
  readonly platform: string;
  readonly canBrowse: boolean;
  readonly onAdd: (path: string) => void;
  readonly onCancel: () => void;
}

function InlineFolderPicker({
  environmentId,
  initialDirectory,
  platform,
  canBrowse,
  onAdd,
  onCancel,
}: InlineFolderPickerProps) {
  const gt = useGT();
  const [query, setQuery] = useState(initialDirectory);
  const browsePath = getFilesystemBrowsePath(query, platform, canBrowse);
  const browseQuery = useEnvironmentQuery(
    browsePath.isBrowsing && browsePath.directoryPath.length > 0
      ? filesystemEnvironment.browse({
          environmentId,
          input: { partialPath: browsePath.directoryPath },
        })
      : null,
  );
  const { visibleEntries, exactEntry } = filterFilesystemBrowseEntries(
    browseQuery.data?.entries ?? [],
    browsePath.filterQuery,
  );
  const resolved = resolveTrackedFolderInput({
    query,
    listedDirectoryPath: browseQuery.data?.parentPath ?? null,
    exactEntryPath: exactEntry?.fullPath ?? null,
  });
  const parentPath = browsePath.canBrowseUp ? browsePath.parentPath : null;

  const commit = () => {
    const candidate = resolved?.path ?? query.trim();
    if (!candidate) return;
    onAdd(candidate);
  };

  return (
    <div className="flex flex-col gap-2.5 p-3">
      <div className="flex items-center gap-2">
        <Input
          size="sm"
          font="mono"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder="/path/to/folder"
          aria-label={gt("Folder path")}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              commit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onCancel();
            }
          }}
        />
        <Button type="button" size="sm" disabled={!query.trim()} onClick={commit}>
          <T>Add</T>
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          <T>Cancel</T>
        </Button>
      </div>
      {canBrowse && (parentPath !== null || visibleEntries.length > 0) ? (
        <div className="max-h-40 overflow-y-auto rounded-lg border border-border/60 bg-background p-1">
          {parentPath !== null ? (
            <button
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs text-muted-foreground hover:bg-muted/60"
              onClick={() => setQuery(parentPath)}
            >
              <FolderUpIcon className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">..</span>
            </button>
          ) : null}
          {visibleEntries.slice(0, BROWSE_SUGGESTION_LIMIT).map((entry) => (
            <div
              key={entry.fullPath}
              className="group flex items-center gap-1 rounded-md hover:bg-muted/60"
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 py-1.5 text-start text-xs text-foreground"
                onClick={() =>
                  setQuery(
                    ensureBrowseDirectoryPath(
                      appendBrowsePathSegment(browsePath.directoryPath, entry.name),
                    ),
                  )
                }
              >
                <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{entry.name}</span>
              </button>
              <div className="me-1 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onAdd(entry.fullPath)}
                >
                  <T>Add</T>
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function CreateProjectDialog({ onClose }: { readonly onClose: () => void }) {
  const gt = useGT();
  const m = useMessages();
  const formId = useId();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const projects = useProjects();
  const handleNewThread = useNewThreadHandler();
  const createNewProject = useNewProject();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const updateProject = useAtomCommand(projectEnvironment.update, { reportFailure: false });

  const connectedEnvironments = environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const defaultEnvironmentId =
    connectedEnvironments.find((env) => env.environmentId === primaryEnvironmentId)
      ?.environmentId ??
    connectedEnvironments[0]?.environmentId ??
    null;

  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(
    defaultEnvironmentId,
  );
  const selectedEnvironment =
    connectedEnvironments.find((env) => env.environmentId === selectedEnvironmentId) ??
    connectedEnvironments[0] ??
    null;
  const environmentId = selectedEnvironment?.environmentId ?? null;
  const isLocalEnvironment =
    selectedEnvironment !== null &&
    (selectedEnvironment.environmentId === primaryEnvironmentId ||
      isDesktopLocalConnectionTarget(selectedEnvironment.entry.target));
  const environmentDisplayLabel = isLocalEnvironment
    ? gt("this computer")
    : (selectedEnvironment?.label ?? gt("this computer"));
  const platform = getEnvironmentBrowsePlatform(
    selectedEnvironment?.serverConfig?.environment.platform.os,
  );
  const filesystemAccess = useFilesystemReadAccess(environmentId);
  const canUseNativePicker =
    isLocalEnvironment &&
    typeof window !== "undefined" &&
    typeof window.desktopBridge?.pickFolder === "function";

  const [projectName, setProjectName] = useState("");
  const [nameEdited, setNameEdited] = useState(false);
  const [projectIcon, setProjectIcon] = useState<ProjectIconOverride | null>(null);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [folders, setFolders] = useState<ReadonlyArray<ProjectTrackedFolder>>([]);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [inlinePickerOpen, setInlinePickerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initialDirectory = getAddProjectInitialQuery(
    selectedEnvironment?.serverConfig?.settings.addProjectBaseDirectory,
  );

  const appendFolder = (rawPath: string) => {
    const resolved = resolveAddProjectPath({ rawPath, platform }, m);
    if (!resolved.ok) {
      setError(resolved.error);
      return;
    }
    setError(null);
    const normalizedPath = resolved.path;
    const folderName = inferProjectTitleFromPath(normalizedPath);
    setFolders((previous) => {
      if (previous.some((entry) => entry.path === normalizedPath)) return previous;
      return [...previous, { path: normalizedPath, name: folderName }];
    });
    if (!nameEdited && projectName.trim().length === 0) {
      setProjectName(folderName);
    }
    setInlinePickerOpen(false);
  };

  const handleAddFolder = async () => {
    if (!environmentId || pickingFolder || submitting) return;
    setError(null);
    if (!canUseNativePicker) {
      setInlinePickerOpen(true);
      return;
    }
    const api = readLocalApi();
    if (!api) {
      setInlinePickerOpen(true);
      return;
    }
    setPickingFolder(true);
    try {
      const pickedPath = await api.dialogs.pickFolder(
        initialDirectory ? { initialPath: initialDirectory } : undefined,
      );
      if (pickedPath) appendFolder(pickedPath);
    } catch {
      setInlinePickerOpen(true);
    } finally {
      setPickingFolder(false);
    }
  };

  const trimmedName = projectName.trim();
  const canSubmit =
    environmentId !== null && !submitting && (folders.length > 0 || trimmedName.length > 0);

  const submit = async () => {
    if (!canSubmit || environmentId === null) return;
    if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) {
      setError(gt("This connection cannot add projects."));
      return;
    }
    setError(null);
    setSubmitting(true);

    try {
      if (folders.length === 0) {
        const created = await settlePromise(() =>
          createNewProject({
            environmentId,
            name: trimmedName,
            publishTo: null,
            projectIcon,
          }),
        );
        if (created._tag === "Failure") {
          const failure = squashAtomCommandFailure(created);
          setError(thrownErrorMessage(failure, m) ?? gt("An error occurred."));
          return;
        }
        if (created.value) onClose();
        return;
      }

      const [primaryFolder, ...extraFolders] = folders;
      if (!primaryFolder) return;
      const workspaceRoot = primaryFolder.path;
      const title = trimmedName || inferProjectTitleFromPath(workspaceRoot);
      const existing = findExistingAddProject({ projects, environmentId, path: workspaceRoot });
      if (existing) {
        if (projectIcon !== null || extraFolders.length > 0 || title !== existing.title) {
          await updateProject({
            environmentId,
            input: {
              projectId: existing.id,
              ...(title !== existing.title ? { title } : {}),
              ...(projectIcon !== null ? { projectIcon } : {}),
              ...(extraFolders.length > 0 ? { trackFolders: extraFolders } : {}),
            },
          });
        }
        await handleNewThread(scopeProjectRef(existing.environmentId, existing.id));
        onClose();
        return;
      }

      const projectId = newProjectId();
      const createResult = await createProject({
        environmentId,
        input: {
          projectId,
          title,
          workspaceRoot,
          createWorkspaceRootIfMissing: true,
          defaultModelSelection: null,
          ...(extraFolders.length > 0 ? { trackedFolders: extraFolders } : {}),
        },
      });
      if (createResult._tag === "Failure") {
        if (!isAtomCommandInterrupted(createResult)) {
          const failure = squashAtomCommandFailure(createResult);
          setError(thrownErrorMessage(failure, m) ?? gt("Failed to add project"));
        }
        return;
      }

      if (projectIcon !== null) {
        await updateProject({
          environmentId,
          input: { projectId, projectIcon },
        });
      }

      const navigationResult = await settlePromise(() =>
        handleNewThread(scopeProjectRef(environmentId, projectId)),
      );
      if (navigationResult._tag === "Failure") {
        const failure = squashAtomCommandFailure(navigationResult);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt("Failed to add project"),
            description: thrownErrorMessage(failure, m) ?? gt("An error occurred."),
          }),
        );
        return;
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const environmentSelector = selectedEnvironment ? (
    <Select
      value={selectedEnvironment.environmentId}
      disabled={folders.length > 0 || submitting}
      onValueChange={(next) => {
        if (next) {
          setSelectedEnvironmentId(next as EnvironmentId);
          setInlinePickerOpen(false);
        }
      }}
    >
      <SelectTrigger size="sm" variant="ghost" aria-label={gt("Environment")}>
        <SelectValue>
          <span className="font-medium text-foreground">{environmentDisplayLabel}</span>
        </SelectValue>
      </SelectTrigger>
      <SelectPopup align="center" alignItemWithTrigger={false}>
        {connectedEnvironments.map((env) => {
          const label =
            env.environmentId === primaryEnvironmentId ||
            isDesktopLocalConnectionTarget(env.entry.target)
              ? gt("this computer")
              : env.label;
          return (
            <SelectItem key={env.environmentId} value={env.environmentId}>
              {label}
            </SelectItem>
          );
        })}
      </SelectPopup>
    </Select>
  ) : null;

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !submitting) onClose();
        }}
      >
        <DialogPopup showCloseButton={!submitting}>
          <DialogHeader>
            <DialogTitle>
              <T>Create project</T>
            </DialogTitle>
          </DialogHeader>

          <DialogPanel scrollFade={false}>
            <form
              id={formId}
              className="flex flex-col gap-5"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <div className="flex items-center overflow-hidden rounded-xl border border-input bg-background shadow-xs/5 transition-shadow focus-within:border-ring focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        disabled={submitting}
                        aria-label={gt("Choose project icon")}
                        className="flex size-11 shrink-0 cursor-pointer items-center justify-center border-e border-input transition-colors hover:bg-accent/50 disabled:cursor-default disabled:opacity-50"
                        onClick={() => setIconPickerOpen(true)}
                      >
                        <SelectedProjectIconPreview icon={projectIcon} />
                      </button>
                    }
                  />
                  <TooltipPopup>{gt("Choose project icon")}</TooltipPopup>
                </Tooltip>
                <input
                  type="text"
                  autoFocus
                  disabled={submitting}
                  aria-label={gt("Project name")}
                  placeholder={gt("Project name")}
                  value={projectName}
                  onChange={(event) => {
                    setProjectName(event.currentTarget.value);
                    setNameEdited(true);
                    setError(null);
                  }}
                  className="h-11 min-w-0 flex-1 bg-transparent px-3.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/75 disabled:opacity-50"
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-foreground">
                  <T>Source folders</T>
                </span>

                <div className="overflow-hidden rounded-2xl border border-border/80 bg-background/60">
                  {connectedEnvironments.length === 0 ? (
                    <div className="flex min-h-36 items-center justify-center px-5 py-6 text-center text-sm text-muted-foreground">
                      <T>Connect an environment first.</T>
                    </div>
                  ) : inlinePickerOpen && environmentId !== null ? (
                    <InlineFolderPicker
                      environmentId={environmentId}
                      initialDirectory={initialDirectory}
                      platform={platform}
                      canBrowse={filesystemAccess.canReadFiles}
                      onAdd={appendFolder}
                      onCancel={() => setInlinePickerOpen(false)}
                    />
                  ) : folders.length === 0 ? (
                    <div className="flex min-h-36 flex-col items-center justify-center gap-3.5 px-5 py-6 text-center">
                      <div className="flex flex-wrap items-center justify-center text-sm text-muted-foreground">
                        <span>
                          <T>Add a folder on</T>
                        </span>
                        <span className="-ms-1">{environmentSelector}</span>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="pill"
                        disabled={pickingFolder || submitting}
                        onClick={() => void handleAddFolder()}
                      >
                        {pickingFolder ? (
                          <Spinner />
                        ) : (
                          <FolderPlusIcon className="size-4" aria-hidden />
                        )}
                        <T>Add</T>
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="divide-y divide-border/60">
                        {folders.map((folder) => (
                          <div
                            key={folder.path}
                            className="flex items-center gap-2.5 px-3.5 py-2.5 text-sm"
                          >
                            <FolderIcon
                              className="size-4 shrink-0 text-muted-foreground"
                              aria-hidden
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium text-foreground">
                                {folder.name}
                              </div>
                              <div className="truncate font-mono text-xs text-muted-foreground">
                                {folder.path}
                              </div>
                            </div>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              disabled={submitting}
                              aria-label={gt("Remove")}
                              onClick={() =>
                                setFolders((previous) =>
                                  previous.filter((entry) => entry.path !== folder.path),
                                )
                              }
                            >
                              <XIcon className="size-3.5" aria-hidden />
                            </Button>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-muted/20 px-3.5 py-2">
                        <span className="text-xs text-muted-foreground">
                          {environmentDisplayLabel}
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm-pill"
                          disabled={pickingFolder || submitting}
                          onClick={() => void handleAddFolder()}
                        >
                          {pickingFolder ? (
                            <Spinner />
                          ) : (
                            <FolderPlusIcon className="size-3.5" aria-hidden />
                          )}
                          <T>Add</T>
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {error ? (
                <p role="alert" className="-mt-2 text-xs text-destructive">
                  {error}
                </p>
              ) : null}
            </form>
          </DialogPanel>

          <DialogFooter variant="bare">
            <Button
              type="button"
              variant="ghost-muted"
              size="pill"
              disabled={submitting}
              onClick={onClose}
            >
              <T>Cancel</T>
            </Button>
            <Button type="submit" form={formId} size="pill" disabled={!canSubmit}>
              {submitting ? <Spinner /> : null}
              <T>Create project</T>
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
      <ProjectIconPickerDialog
        current={projectIcon}
        projectName={trimmedName || folders[0]?.name || "Project"}
        open={iconPickerOpen}
        onOpenChange={setIconPickerOpen}
        onSelect={setProjectIcon}
      />
    </>
  );
}
