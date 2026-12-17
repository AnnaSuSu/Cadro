import { EnvironmentId, ProjectId, ThreadId } from "@cadro/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  matchComposerEnvironmentItems,
  matchComposerProjectItems,
  matchComposerThreadItems,
  type ComposerProjectCandidate,
  type ComposerThreadCandidate,
} from "./composerThreadItems.ts";
import { threadKey } from "./state/entities.ts";

const environmentId = EnvironmentId.make("env-composer");
const activeProjectId = ProjectId.make("main-project");

it("references projects by their host folder, leaving out other machines, archives and scratch", () => {
  const project: ComposerProjectCandidate = {
    id: ProjectId.make("common"),
    environmentId,
    title: "Common library",
    workspaceRoot: "/work/Shared code",
  };
  const projects = [
    project,
    { ...project, id: ProjectId.make("remote"), environmentId: EnvironmentId.make("other") },
    { ...project, id: ProjectId.make("archived"), archivedAt: "2026-10-01T00:00:00.000Z" },
    { ...project, id: ProjectId.make("scratch"), isScratch: true as const },
  ];
  const expected = [
    {
      id: "project:env-composer:common",
      type: "path",
      path: "/work/Shared code",
      label: "Common library",
      description: "/work/Shared code",
    },
  ];
  expect(matchComposerProjectItems({ projects, environmentId, query: " COMMON " })).toEqual(
    expected,
  );
  expect(matchComposerProjectItems({ projects, environmentId, query: "shared" })).toEqual(expected);
  expect(matchComposerProjectItems({ projects, environmentId, query: "" })).toEqual([]);
  expect(matchComposerProjectItems({ projects, environmentId, query: "missing" })).toEqual([]);
});

function shell(
  id: string,
  title: string,
  overrides: Partial<ComposerThreadCandidate> = {},
): ComposerThreadCandidate {
  return {
    environmentId,
    id: ThreadId.make(id),
    projectId: activeProjectId,
    title,
    branch: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    latestUserMessageAt: null,
    opens: null,
    archivedAt: null,
    lineage: { rootThreadId: ThreadId.make(id), parentThreadId: null, relationshipToParent: null },
    ...overrides,
  };
}

it("ranks thread mentions like the palette and leaves out unrelated subagent threads", () => {
  const items = matchComposerThreadItems({
    shells: [
      shell("newer-mid-word", "Remodel the settings page", {
        updatedAt: "2026-10-20T00:00:00.000Z",
      }),
      shell("word", "Fix model picker"),
      shell("subagent", "Model review", {
        lineage: {
          rootThreadId: ThreadId.make("word"),
          parentThreadId: ThreadId.make("word"),
          relationshipToParent: "subagent",
        },
      }),
      shell("other-environment", "Model docs", { environmentId: EnvironmentId.make("env-other") }),
    ],
    environmentId,
    linkedEnvironments: new Map(),
    excludeThreadId: null,
    query: "model",
    now: Date.parse("2026-10-23T00:00:00.000Z"),
  });
  expect(items.map((item) => item.thread.threadId)).toEqual(["word", "newer-mid-word"]);
});

it("offers the composer thread's own used side chats, but not other threads' side chats", () => {
  const sideChatOf = (parent: string) => ({
    rootThreadId: ThreadId.make(parent),
    parentThreadId: ThreadId.make(parent),
    relationshipToParent: "fork" as const,
    sideChat: true,
  });
  const latestUserMessageAt = "2026-10-22T00:00:00.000Z";
  const items = matchComposerThreadItems({
    shells: [
      shell("mine", "Why is the build slow?", { lineage: sideChatOf("main"), latestUserMessageAt }),
      shell("unused", "Slow side chat", { lineage: sideChatOf("main") }),
      shell("theirs", "Why is the test slow?", {
        lineage: sideChatOf("other"),
        latestUserMessageAt,
      }),
    ],
    environmentId,
    linkedEnvironments: new Map(),
    excludeThreadId: ThreadId.make("main"),
    query: "slow",
    now: Date.parse("2026-10-23T00:00:00.000Z"),
  });
  expect(items.map(({ thread, description }) => ({ id: thread.threadId, description }))).toEqual([
    { id: "mine", description: "Side chat" },
  ]);
});

it("also offers threads on linked machines, naming the machine, but no other machine's", () => {
  const vps = EnvironmentId.make("env-vps");
  const items = matchComposerThreadItems({
    shells: [
      shell("here", "Deploy script"),
      shell("there", "Deploy script", { environmentId: vps }),
      shell("unlinked", "Deploy notes", { environmentId: EnvironmentId.make("env-unlinked") }),
    ],
    environmentId,
    linkedEnvironments: new Map([[vps, "Hetzner VPS"]]),
    excludeThreadId: null,
    query: "deploy",
    now: Date.parse("2026-10-23T00:00:00.000Z"),
  });
  expect(items.map(({ thread, label, description }) => ({ thread, label, description }))).toEqual([
    { thread: { environmentId, threadId: "here" }, label: "Deploy script", description: "Thread" },
    {
      thread: { environmentId: vps, threadId: "there" },
      label: "Deploy script",
      description: "Thread on Hetzner VPS",
    },
  ]);
});

const main = ThreadId.make("main");
const remote = EnvironmentId.make("remote");
const mentionInput = {
  environmentId,
  activeProjectId,
  linkedEnvironments: new Map([[remote, "Build host"]]),
  excludeThreadId: main,
  now: Date.parse("2026-10-23T00:00:00.000Z"),
};

function agent(id: string, day: number) {
  return {
    threadId: main,
    childThreadId: ThreadId.make(id),
    title: `Subagent: /root/review_${id}`,
    prompt: "",
    status: "completed" as const,
    updatedAt: DateTime.makeUnsafe(`2026-10-${day}T00:00:00.000Z`),
  };
}

it("bare @ shows five immediate relations and three recent project threads in activity order", () => {
  const lineage = {
    rootThreadId: main,
    parentThreadId: main,
    relationshipToParent: "fork",
  } as const;
  const active = shell("main", "Main", {
    lineage: { ...lineage, parentThreadId: ThreadId.make("parent") },
  });
  const items = matchComposerThreadItems({
    ...mentionInput,
    query: "",
    excludedSubagentKeys: new Set([
      threadKey({ environmentId, threadId: ThreadId.make("off-shell-archive") }),
    ]),
    projection: {
      thread: active,
      subagents: [
        agent("old", 10),
        agent("idle", 18),
        { ...agent("live", 20), status: "running" },
        agent("archived", 21),
        agent("off-shell-archive", 22),
        { ...agent("no-child", 22), childThreadId: null },
      ],
    },
    shells: [
      active,
      shell("parent", "Parent", { updatedAt: "2026-10-17" }),
      shell("fork", "Fork", { lineage, updatedAt: "2026-10-19" }),
      shell("side", "Side", {
        lineage: { ...lineage, sideChat: true },
        latestUserMessageAt: "2026-10-21",
      }),
      shell("unused", "Unused", { lineage: { ...lineage, sideChat: true } }),
      shell("archived", "Archived", { archivedAt: "2026-10-22" }),
      shell("elsewhere", "Elsewhere", {
        projectId: ProjectId.make("other"),
        updatedAt: "2026-10-22",
      }),
      shell("linked", "Linked", { environmentId: remote, updatedAt: "2026-10-22" }),
      shell("fourth", "Fourth", { latestUserMessageAt: "2026-10-02", updatedAt: "2026-10-22" }),
      shell("second", "Second", { updatedAt: "2026-10-12" }),
      shell("third", "Third", { updatedAt: "2026-10-11" }),
      shell("first", "First", { updatedAt: "2026-10-13" }),
    ],
  });

  expect(
    items.map(({ thread, group, threadKind }) => [thread.threadId, group, threadKind]),
  ).toEqual([
    ["side", "related-threads", "side-chat"],
    ["live", "related-threads", "subagent"],
    ["fork", "related-threads", "fork"],
    ["idle", "related-threads", "subagent"],
    ["parent", "related-threads", "parent"],
    ["first", "recent-threads", "thread"],
    ["second", "recent-threads", "thread"],
    ["third", "recent-threads", "thread"],
  ]);
  expect(items[1]).toMatchObject({ label: "Review Live", description: "Subagent · Running" });
});

it("searches beyond the five suggestions and merges linked shells with the owner's remote tasks", () => {
  const active = shell("main", "Review");
  const there = { environmentId: remote, threadId: ThreadId.make("same"), label: "Build host" };
  const input = {
    ...mentionInput,
    projection: {
      thread: active,
      subagents: [
        ...Array.from({ length: 6 }, (_, index) => agent(String(index), 11 + index)),
        agent("history", 10),
        { ...agent("remote", 18), childThreadId: null, remoteChild: there },
        { ...agent("foreign", 19), threadId: ThreadId.make("other") },
        {
          ...agent("unloaded", 20),
          childThreadId: null,
          remoteChild: { ...there, threadId: ThreadId.make("absent") },
        },
      ],
    },
    shells: [
      active,
      shell("same", "Review remote here"),
      shell("same", "Review remote there", { environmentId: remote }),
      shell("agent-shell", "Subagent: /root/live_agent", {
        lineage: { rootThreadId: main, parentThreadId: main, relationshipToParent: "subagent" },
      }),
      shell("delegated", "Review foreign", {
        environmentId: remote,
        delegatedFrom: { environmentId, threadId: ThreadId.make("other"), title: "Other thread" },
      }),
      shell("other-agent", "Review foreign", {
        lineage: {
          rootThreadId: main,
          parentThreadId: ThreadId.make("other"),
          relationshipToParent: "subagent",
        },
      }),
    ],
  };
  const search = (query: string) => matchComposerThreadItems({ ...input, query });
  expect(search("")[0]).toMatchObject({
    thread: { environmentId: remote, threadId: "absent" },
    group: "related-threads",
  });
  expect(search("live").map((item) => item.label)).toEqual(["Live Agent"]);
  expect(search("history").map((item) => item.label)).toEqual(["Review History"]);
  expect(search("foreign")).toEqual([]);
  expect(search("review")).toHaveLength(8);
  expect(search("unloaded")[0]).toMatchObject({
    thread: { environmentId: remote, threadId: "absent" },
    label: "Review Unloaded",
    description: "Subagent on Build host",
  });
  const same = search("remote").filter((item) => item.thread.threadId === "same");
  expect(same).toHaveLength(2);
  expect(same).toContainEqual(
    expect.objectContaining({
      thread: { environmentId: remote, threadId: "same" },
      threadKind: "subagent",
      group: "threads",
      label: "Review Remote",
    }),
  );
});

describe("matchComposerEnvironmentItems", () => {
  const environments = [
    { environmentId: EnvironmentId.make("env-here"), label: "Laptop", machine: "laptop" },
    { environmentId: EnvironmentId.make("env-vps"), label: "Hetzner VPS", machine: "cloud" },
    { environmentId: EnvironmentId.make("env-mini"), label: "Mac mini", machine: "mac-mini" },
  ] as const;

  it("offers the other machines matching the query, never the composer's own", () => {
    expect(
      matchComposerEnvironmentItems({
        environments,
        linkedEnvironments: new Map(),
        environmentId: EnvironmentId.make("env-here"),
        query: "  vps ",
      }),
    ).toEqual([
      {
        id: "environment:env-vps",
        type: "environment",
        environmentId: "env-vps",
        machine: "cloud",
        label: "Hetzner VPS",
        description: "Machine",
      },
    ]);
    expect(
      matchComposerEnvironmentItems({
        environments,
        linkedEnvironments: new Map(),
        environmentId: EnvironmentId.make("env-here"),
        query: "lap",
      }),
    ).toEqual([]);
    expect(
      matchComposerEnvironmentItems({
        environments,
        linkedEnvironments: new Map(),
        environmentId: EnvironmentId.make("env-here"),
        query: "",
      }),
    ).toEqual([]);
  });

  it("offers machines the composer's environment links to that this client is not paired with", () => {
    expect(
      matchComposerEnvironmentItems({
        environments: [],
        linkedEnvironments: new Map([
          [EnvironmentId.make("env-here"), "Laptop"],
          [EnvironmentId.make("env-build"), "buildbox"],
        ]),
        environmentId: EnvironmentId.make("env-here"),
        query: "build",
      }),
    ).toEqual([
      {
        id: "environment:env-build",
        type: "environment",
        environmentId: "env-build",
        machine: "server",
        label: "buildbox",
        description: "Machine",
      },
    ]);
    expect(
      matchComposerEnvironmentItems({
        environments,
        linkedEnvironments: new Map([[EnvironmentId.make("env-vps"), "Hetzner VPS"]]),
        environmentId: EnvironmentId.make("env-here"),
        query: "vps",
      }).map((item) => item.machine),
    ).toEqual(["cloud"]);
  });
});
