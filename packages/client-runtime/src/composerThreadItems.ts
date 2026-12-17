import {
  isListedThreadLineage,
  type EnvironmentId,
  type EnvironmentMachineKind,
  type OrchestrationV2Subagent,
  type ProjectId,
  type ScopedThreadRef,
  type ThreadId,
} from "@cadro/contracts";
import {
  foldSearchQuery,
  rankSearchItems,
  scoreThreadSearch,
  type ThreadSearchSubject,
} from "@cadro/shared/paletteSearch";
import * as DateTime from "effect/DateTime";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

import { scopedThreadKey, scopeThreadRef } from "./environment/scoped.ts";
import { threadKey } from "./state/entities.ts";
import type { EnvironmentProject, EnvironmentThreadShell } from "./state/models.ts";
import { formatSubagentDisplayTitle } from "./state/subagentDisplay.ts";
import { promptTitle } from "./state/subagentRuntime.ts";
import { threadSearchSubject, type ThreadSearchShell } from "./state/threadSearch.ts";

const RELATED_THREAD_LIMIT = 5;
const RECENT_THREAD_LIMIT = 3;
const COMPOSER_THREAD_RESULT_LIMIT = 8;

export type ComposerProjectCandidate = Pick<
  EnvironmentProject,
  "id" | "environmentId" | "title" | "workspaceRoot" | "archivedAt" | "isScratch"
>;

export function matchComposerProjectItems(input: {
  projects: ReadonlyArray<ComposerProjectCandidate>;
  environmentId: EnvironmentId;
  query: string;
}) {
  const query = foldSearchQuery(input.query);
  if (query.length === 0) return [];
  return input.projects
    .filter(
      (project) =>
        project.environmentId === input.environmentId &&
        !project.archivedAt &&
        !project.isScratch &&
        (foldSearchQuery(project.title).includes(query) ||
          foldSearchQuery(project.workspaceRoot).includes(query)),
    )
    .slice(0, 5)
    .map((project) => ({
      id: `project:${project.environmentId}:${project.id}`,
      type: "path" as const,
      path: project.workspaceRoot,
      label: project.title,
      description: project.workspaceRoot,
    }));
}

export type ComposerThreadCandidate = ThreadSearchShell &
  Pick<EnvironmentThreadShell, "archivedAt" | "lineage" | "projectId"> &
  Partial<Pick<EnvironmentThreadShell, "forkedFrom" | "deletedAt" | "delegatedFrom">>;

type ComposerSubagent = Pick<
  OrchestrationV2Subagent,
  "threadId" | "childThreadId" | "remoteChild" | "title" | "prompt" | "status" | "updatedAt"
>;

type ThreadKind = "subagent" | "side-chat" | "fork" | "parent" | "thread";
type ThreadGroup = "related-threads" | "recent-threads" | "threads";

export interface ComposerThreadItem {
  readonly id: string;
  readonly type: "thread";
  readonly thread: ScopedThreadRef;
  readonly threadKind?: ThreadKind;
  readonly group?: ThreadGroup;
  readonly label: string;
  readonly description: string;
}

interface ThreadMention {
  readonly thread: ScopedThreadRef;
  readonly kind: ThreadKind;
  readonly subject: ThreadSearchSubject;
  readonly machine?: string | undefined;
  readonly running?: boolean;
  readonly inProject?: boolean;
}

function mentionDescription({ kind, machine, running }: ThreadMention, resolve: MFunctionType) {
  switch (kind) {
    case "subagent":
      if (machine !== undefined) return resolve(msg("Subagent on {machine}", { machine }));
      return running ? resolve(msg("Subagent · Running")) : resolve(msg("Subagent"));
    case "side-chat":
      return resolve(msg("Side chat"));
    case "fork":
      return resolve(msg("Fork", { $context: "noun, thread relationship" }));
    case "parent":
      return resolve(msg("Parent thread"));
    case "thread":
      return machine === undefined
        ? resolve(msg("Thread", { $context: "noun, search result type" }))
        : resolve(msg("Thread on {machine}", { machine }));
  }
}

function parentOf(thread: Pick<ComposerThreadCandidate, "lineage" | "forkedFrom">) {
  return thread.forkedFrom?.type === "run"
    ? thread.forkedFrom.threadId
    : thread.lineage.parentThreadId;
}

function shellKind(
  shell: ComposerThreadCandidate,
  environmentId: EnvironmentId,
  activeId: ThreadId | null,
  parentId: ThreadId | null,
): ThreadKind | null {
  const local = shell.environmentId === environmentId;
  const ownChild = local && activeId !== null && parentOf(shell) === activeId;
  if (shell.lineage.sideChat) {
    // Closing an unused side chat deletes it, leaving a broken reference.
    return ownChild && shell.latestUserMessageAt !== null ? "side-chat" : null;
  }
  if (shell.lineage.relationshipToParent === "subagent") return ownChild ? "subagent" : null;
  if (shell.delegatedFrom) {
    return shell.delegatedFrom.environmentId === environmentId &&
      shell.delegatedFrom.threadId === activeId
      ? "subagent"
      : null;
  }
  if (!isListedThreadLineage(shell.lineage)) return null;
  if (local && shell.id === parentId) return "parent";
  return ownChild ? "fork" : "thread";
}

function newestFirst(left: ThreadMention, right: ThreadMention) {
  return (right.subject.activityAt ?? 0) - (left.subject.activityAt ?? 0);
}

export function matchComposerThreadItems(
  input: {
    shells: ReadonlyArray<ComposerThreadCandidate>;
    environmentId: EnvironmentId;
    linkedEnvironments: ReadonlyMap<EnvironmentId, string>;
    excludeThreadId: ThreadId | null;
    activeProjectId?: ProjectId | null;
    projection?: {
      readonly thread: Pick<ComposerThreadCandidate, "id" | "lineage" | "forkedFrom">;
      readonly subagents: ReadonlyArray<ComposerSubagent>;
    } | null;
    excludedSubagentKeys?: ReadonlySet<string>;
    query: string;
    now: number;
  },
  resolve: MFunctionType = mFallback,
): ComposerThreadItem[] {
  const { environmentId, excludeThreadId: activeId, linkedEnvironments } = input;
  const query = foldSearchQuery(input.query);
  const projection = input.projection?.thread.id === activeId ? input.projection : null;
  const active =
    projection?.thread ??
    input.shells.find((shell) => shell.environmentId === environmentId && shell.id === activeId);
  const parentId = active ? parentOf(active) : null;
  const mentions = new Map<string, ThreadMention>();

  // Idle and remote children may have no shell. Keep the latest task for each child.
  for (const agent of projection?.subagents ?? []) {
    const remote = agent.remoteChild;
    const id = remote?.threadId ?? agent.childThreadId;
    if (agent.threadId !== activeId || id === null) continue;
    const thread = scopeThreadRef(remote?.environmentId ?? environmentId, id);
    if (thread.environmentId === environmentId && id === activeId) continue;
    if (input.excludedSubagentKeys?.has(threadKey(thread))) continue;
    const key = scopedThreadKey(thread);
    const activityAt = DateTime.toEpochMillis(agent.updatedAt);
    if ((mentions.get(key)?.subject.activityAt ?? -Infinity) >= activityAt) continue;
    const title =
      agent.title?.trim() ||
      remote?.title?.trim() ||
      promptTitle(agent.prompt.trim()) ||
      resolve(msg("Subagent"));
    mentions.set(key, {
      thread,
      kind: "subagent",
      subject: { id, title: formatSubagentDisplayTitle(title), activityAt },
      machine: remote?.label,
      running: agent.status === "running",
    });
  }

  for (const shell of input.shells) {
    const local = shell.environmentId === environmentId;
    if (local && shell.id === activeId) continue;
    const thread = scopeThreadRef(shell.environmentId, shell.id);
    const key = scopedThreadKey(thread);
    const kind = shellKind(shell, environmentId, activeId, parentId);
    if (shell.archivedAt !== null || shell.deletedAt != null || kind === null) {
      mentions.delete(key);
      continue;
    }
    const projected = mentions.get(key);
    if (projected?.kind === "subagent") {
      const shellSubject = threadSearchSubject(shell, null);
      mentions.set(key, {
        ...projected,
        subject: {
          ...shellSubject,
          ...projected.subject,
          activityAt: Math.max(shellSubject.activityAt ?? 0, projected.subject.activityAt ?? 0),
        },
      });
      continue;
    }
    if (!local && !linkedEnvironments.has(shell.environmentId)) continue;
    const inProject =
      local &&
      shell.projectId === input.activeProjectId &&
      isListedThreadLineage(shell.lineage) &&
      kind !== "subagent";
    if (!query && kind === "thread" && !inProject) continue;
    const subject = threadSearchSubject(shell, null);
    mentions.set(key, {
      thread,
      kind,
      inProject,
      subject:
        kind === "subagent"
          ? { ...subject, title: formatSubagentDisplayTitle(shell.title) }
          : subject,
      machine: local ? undefined : linkedEnvironments.get(shell.environmentId),
    });
  }

  const toItem = (mention: ThreadMention, group: ThreadGroup): ComposerThreadItem => ({
    id: `thread:${scopedThreadKey(mention.thread)}`,
    type: "thread",
    thread: mention.thread,
    threadKind: mention.kind,
    group,
    label: mention.subject.title,
    description: mentionDescription(mention, resolve),
  });
  const candidates = [...mentions.values()];
  if (!query) {
    const related = candidates
      .filter((item) => item.kind !== "thread")
      .sort(newestFirst)
      .slice(0, RELATED_THREAD_LIMIT);
    return [
      ...related.map((item) => toItem(item, "related-threads")),
      ...candidates
        .filter((item) => item.inProject && !related.includes(item))
        .sort(newestFirst)
        .slice(0, RECENT_THREAD_LIMIT)
        .map((item) => toItem(item, "recent-threads")),
    ];
  }
  return rankSearchItems(candidates, (item, options) =>
    scoreThreadSearch(query, item.subject, input.now, { ...options, picks: false }),
  )
    .slice(0, COMPOSER_THREAD_RESULT_LIMIT)
    .map(({ item }) => toItem(item, "threads"));
}

export interface ComposerEnvironmentCandidate {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly machine: EnvironmentMachineKind;
}

export interface ComposerEnvironmentItem {
  readonly id: string;
  readonly type: "environment";
  readonly environmentId: EnvironmentId;
  readonly machine: EnvironmentMachineKind;
  readonly label: string;
  readonly description: string;
}

/**
 * The machines the `@` picker offers, so the agent can link or work there: the client's paired
 * machines and those the composer's environment links to. The composer's own environment is
 * left out. Machines only appear once the user starts typing a query.
 */
export function matchComposerEnvironmentItems(
  input: {
    environments: ReadonlyArray<ComposerEnvironmentCandidate>;
    /** The machines the composer's environment links to, by name. */
    linkedEnvironments: ReadonlyMap<EnvironmentId, string>;
    environmentId: EnvironmentId;
    query: string;
  },
  resolve: MFunctionType = mFallback,
): ComposerEnvironmentItem[] {
  const query = input.query.trim().toLowerCase();
  if (query.length === 0) return [];
  const paired = new Set(input.environments.map((environment) => environment.environmentId));
  const linkedOnly = Array.from(input.linkedEnvironments, ([environmentId, label]) => ({
    environmentId,
    label,
    machine: "server" as const,
  })).filter((environment) => !paired.has(environment.environmentId));
  return [...input.environments, ...linkedOnly]
    .filter(
      (environment) =>
        environment.environmentId !== input.environmentId &&
        environment.label.toLowerCase().includes(query),
    )
    .map((environment) => ({
      id: `environment:${environment.environmentId}`,
      type: "environment",
      environmentId: environment.environmentId,
      machine: environment.machine,
      label: environment.label,
      description: resolve(msg("Machine", { $context: "noun, search result type" })),
    }));
}
