import { assert, it } from "@effect/vitest";
import {
  EventId,
  MessageId,
  NodeId,
  type OrchestrationV2AppThread,
  type OrchestrationV2Run,
  type OrchestrationV2RuntimeRequest,
  ProjectId,
  ProviderInstanceId,
  RunId,
  RuntimeRequestId,
  ScheduledTaskId,
  ThreadId,
  TurnItemId,
} from "@cadro/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { isSnoozed } from "./threadActivityGuards.ts";

const layerSql = ProjectionStore.layer.pipe(Layer.provideMerge(SqlitePersistence.layerMemory));
const now = DateTime.makeUnsafe("2026-09-04T12:00:00Z");
const old = DateTime.subtract(now, { days: 10 });
const providerInstanceId = ProviderInstanceId.make("codex");
const modelSelection = { instanceId: providerInstanceId, model: "test-model" };

const createThread = Effect.fn(function* (
  name: string,
  overrides: Partial<OrchestrationV2AppThread> = {},
) {
  const store = yield* ProjectionStore.ProjectionStoreV2;
  const threadId = ThreadId.make(`thread:settlement:${name}`);
  const thread: OrchestrationV2AppThread = {
    createdBy: "user",
    creationSource: "web",
    id: threadId,
    projectId: ProjectId.make("project:settlement"),
    title: name,
    providerInstanceId,
    modelSelection,
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "feature",
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    forkedFrom: null,
    createdAt: old,
    updatedAt: old,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
    ...overrides,
  };
  yield* store.apply({
    id: EventId.make(`event:${threadId}`),
    type: "thread.created",
    threadId,
    occurredAt: old,
    payload: thread,
  });
  return threadId;
});

const createRun = Effect.fn(function* (
  threadId: ThreadId,
  status: OrchestrationV2Run["status"] = "completed",
  ordinal = 1,
) {
  const store = yield* ProjectionStore.ProjectionStoreV2;
  const runId = RunId.make(`run:${threadId}:${ordinal}`);
  yield* store.apply({
    id: EventId.make(`event:${runId}`),
    type: "run.created",
    threadId,
    occurredAt: old,
    payload: {
      id: runId,
      threadId,
      ordinal,
      providerInstanceId,
      modelSelection,
      providerThreadId: null,
      userMessageId: MessageId.make(`message:${runId}`),
      rootNodeId: null,
      activeAttemptId: null,
      status,
      requestedAt: old,
      startedAt: status === "queued" ? null : old,
      completedAt: ["completed", "rolled_back", "failed"].includes(status) ? old : null,
      checkpointId: null,
      contextHandoffId: null,
    },
  });
  return runId;
});

it.effect.each([["sql", layerSql]] as const)(
  "%s: pending approvals wake a snoozed question even with older creation times",
  ([, testLayer]) =>
    Effect.gen(function* () {
      const store = yield* ProjectionStore.ProjectionStoreV2;
      const threadId = yield* createThread("snoozed-question-approval", {
        snoozedAt: now,
        snoozedUntil: DateTime.add(now, { days: 1 }),
      });
      const question: OrchestrationV2RuntimeRequest = {
        id: RuntimeRequestId.make("question"),
        nodeId: NodeId.make("node:question"),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input",
        status: "pending",
        responseCapability: { type: "message" },
        createdAt: DateTime.subtract(now, { hours: 1 }),
        resolvedAt: null,
      };
      const approval: OrchestrationV2RuntimeRequest = {
        ...question,
        id: RuntimeRequestId.make("approval"),
        kind: "command",
        createdAt: old,
      };
      const newerApproval = {
        ...approval,
        id: RuntimeRequestId.make("newer-approval"),
        createdAt: DateTime.add(old, { hours: 1 }),
      };
      const setRequest = (request: OrchestrationV2RuntimeRequest) =>
        store.apply({
          id: EventId.make(`event:${request.id}:${request.status}`),
          type: "runtime-request.updated",
          threadId,
          occurredAt: now,
          payload: request,
        });
      const assertPending = (expected: RuntimeRequestId, snoozed: boolean) =>
        Effect.gen(function* () {
          const snapshot = yield* store.getShellSnapshot();
          const shell = snapshot.threads.find((thread) => thread.id === threadId)!;
          const projection = yield* store.getThreadProjection(threadId);
          for (const candidate of [shell, ProjectionStore.threadShellFromProjection(projection)]) {
            assert.equal(candidate.pendingRuntimeRequest?.id, expected);
            assert.equal(isSnoozed(candidate, DateTime.toEpochMillis(now)), snoozed);
          }
        });
      yield* setRequest({
        ...question,
        id: RuntimeRequestId.make("older-question"),
        createdAt: old,
      });
      yield* setRequest(question);
      yield* assertPending(question.id, true);

      // A request becoming pending can retain a creation time older than the snooze.
      yield* setRequest(approval);
      yield* assertPending(approval.id, false);
      yield* setRequest(newerApproval);
      yield* assertPending(newerApproval.id, false);
      yield* setRequest({ ...newerApproval, status: "resolved", resolvedAt: now });
      yield* assertPending(approval.id, false);
      yield* setRequest({ ...approval, status: "resolved", resolvedAt: now });
      yield* assertPending(question.id, true);
    }).pipe(Effect.provide(testLayer)),
);

it.effect("sql: the resuming message time counts MCP sends and ignores agent notifications", () =>
  Effect.gen(function* () {
    const store = yield* ProjectionStore.ProjectionStoreV2;
    const threadId = yield* createThread("agent-woken");
    yield* createRun(threadId);
    const message = (
      id: string,
      createdBy: "user" | "agent",
      creationSource: "web" | "mcp" | "provider",
      at: DateTime.Utc,
    ) =>
      store.apply({
        id: EventId.make(`event:settlement:${id}`),
        type: "message.updated",
        threadId,
        occurredAt: at,
        payload: {
          createdBy,
          creationSource,
          id: MessageId.make(`message:settlement:${id}`),
          threadId,
          runId: null,
          nodeId: null,
          role: "user",
          text: id,
          attachments: [],
          streaming: false,
          createdAt: at,
          updatedAt: at,
        },
      });
    const written = DateTime.subtract(now, { hours: 2 });
    const sent = DateTime.subtract(now, { hours: 1 });
    yield* message("written", "user", "web", written);
    yield* message("sent", "agent", "mcp", sent);
    yield* message("notification", "agent", "provider", now);

    const [candidate] = yield* store.getSettlementCandidates(threadId);
    assert.isDefined(candidate);
    assert.equal(DateTime.formatIso(candidate.latestUserMessageAt!), DateTime.formatIso(now));
    assert.equal(DateTime.formatIso(candidate.latestResumingMessageAt!), DateTime.formatIso(sent));
    const shellThread = (yield* store.getShellSnapshot()).threads.find(
      (thread) => thread.id === threadId,
    );
    assert.equal(
      DateTime.formatIso(shellThread!.latestUserAuthoredMessageAt!),
      DateTime.formatIso(written),
    );
  }).pipe(Effect.provide(layerSql)),
);

const pullRequestLink = (number: number) => ({
  host: "github.com",
  repository: "owner/repository",
  number,
  url: `https://github.com/owner/repository/pull/${number}`,
  source: "manual" as const,
  linkedAt: DateTime.formatIso(old),
  snapshot: null,
  stack: null,
});

it.effect("sql: lists only active threads with pull request links, oldest first", () =>
  Effect.gen(function* () {
    const store = yield* ProjectionStore.ProjectionStoreV2;
    yield* createThread("no-links");
    yield* createThread("empty-links", { pullRequests: [] });
    const archived = yield* createThread("archived-link", {
      archivedAt: old,
      pullRequests: [pullRequestLink(1)],
    });
    const settled = yield* createThread("settled-link", {
      settledOverride: "settled",
      settledAt: old,
      updatedAt: DateTime.subtract(now, { days: 12 }),
      pullRequests: [pullRequestLink(2)],
    });
    const open = yield* createThread("open-link", {
      pullRequests: [pullRequestLink(3), pullRequestLink(4)],
    });

    const threads = yield* store.getThreadsWithPullRequests();
    assert.deepEqual(
      threads.map((thread) => [thread.id, thread.settledOverride, thread.pullRequests?.length]),
      [
        [settled, null, 1],
        [open, null, 2],
      ],
    );
    assert.deepEqual(
      (yield* store.getThreadsWithPullRequests(open)).map((thread) => thread.id),
      [open],
    );
    assert.deepEqual(
      (yield* store.getThreadsWithPullRequests(undefined, { includeArchived: true })).map(
        (thread) => thread.id,
      ),
      [settled, archived, open],
    );
  }).pipe(Effect.provide(layerSql)),
);

it.effect("sql: historical settlement replays leave threads visible in the active shell", () =>
  Effect.gen(function* () {
    const store = yield* ProjectionStore.ProjectionStoreV2;
    const open = yield* createThread("unsettled-open");
    const reopened = yield* createThread("unsettled-reopened", { settledOverride: "active" });
    const manual = yield* createThread("unsettled-manual", {
      settledOverride: "settled",
      settledAt: old,
    });
    const automatic = yield* createThread("unsettled-auto", { settledAt: old });
    yield* createThread("unsettled-archived", { archivedAt: old });

    const shell = yield* store.getShellSnapshot({ location: "active", unsettledOnly: true });
    assert.deepEqual(
      new Set(shell.threads.map((thread) => thread.id)),
      new Set([open, reopened, manual, automatic]),
    );
    assert.equal(shell.archivedThreads.length, 0);
    const all = yield* store.getShellSnapshot({ location: "active" });
    assert.equal(all.threads.length, 4);
  }).pipe(Effect.provide(layerSql)),
);

it.effect(
  "sql & projection: scheduled task runs advance shell recency to trigger then completion without dismissing link cards",
  () =>
    Effect.gen(function* () {
      const store = yield* ProjectionStore.ProjectionStoreV2;
      const threadId = yield* createThread("scheduled-recency", {
        createdBy: "agent",
        creationSource: "mcp",
      });
      const scheduledTaskId = ScheduledTaskId.make("scheduled-task:monitor");
      const linkAt = DateTime.subtract(now, { hours: 4 });
      const triggerAt = DateTime.subtract(now, { hours: 2 });
      const completedAt = DateTime.subtract(now, { hours: 1 });
      const humanAt = DateTime.subtract(now, { minutes: 30 });
      const wakeCompletedAt = now;

      const assertBoth = (expectedAt: DateTime.Utc | null, expectsLinkCard: boolean) =>
        Effect.gen(function* () {
          const snapshot = yield* store.getShellSnapshot();
          const sqlShell = snapshot.threads.find((thread) => thread.id === threadId)!;
          const projection = yield* store.getThreadProjection(threadId);
          for (const candidate of [
            sqlShell,
            ProjectionStore.threadShellFromProjection(projection),
          ]) {
            assert.equal(
              candidate.latestUserAuthoredMessageAt
                ? DateTime.formatIso(candidate.latestUserAuthoredMessageAt)
                : null,
              expectedAt ? DateTime.formatIso(expectedAt) : null,
            );
            assert.equal(candidate.pendingRuntimeRequest?.kind === "user_input", expectsLinkCard);
          }
        });

      // Waiting link_request card must remain pending across scheduled task triggers.
      yield* store.apply({
        id: EventId.make("event:scheduled:link"),
        type: "turn-item.updated",
        threadId,
        occurredAt: linkAt,
        payload: {
          id: TurnItemId.make("turn-item:scheduled:link"),
          threadId,
          runId: null,
          nodeId: NodeId.make("node:scheduled:link"),
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          type: "link_request",
          status: "waiting",
          title: "Link environment",
          reason: "Need linked machine",
          hint: "vps",
          linkStatus: "pending",
          startedAt: linkAt,
          updatedAt: linkAt,
          completedAt: null,
        },
      });

      // MCP-created scheduled task fires with createdBy: "agent" and scheduledTaskId set.
      const run1 = RunId.make(`run:${threadId}:1`);
      yield* store.apply({
        id: EventId.make("event:scheduled:msg1"),
        type: "message.updated",
        threadId,
        occurredAt: triggerAt,
        payload: {
          createdBy: "agent",
          creationSource: "mcp",
          scheduledTaskId,
          id: MessageId.make("message:scheduled:msg1"),
          threadId,
          runId: run1,
          nodeId: null,
          role: "user",
          text: "Run post-release monitor",
          attachments: [],
          streaming: false,
          createdAt: triggerAt,
          updatedAt: triggerAt,
        },
      });
      yield* store.apply({
        id: EventId.make("event:scheduled:run1-running"),
        type: "run.created",
        threadId,
        occurredAt: triggerAt,
        payload: {
          id: run1,
          threadId,
          ordinal: 1,
          providerInstanceId,
          modelSelection,
          providerThreadId: null,
          userMessageId: MessageId.make("message:scheduled:msg1"),
          rootNodeId: null,
          activeAttemptId: null,
          status: "running",
          requestedAt: triggerAt,
          startedAt: triggerAt,
          completedAt: null,
          checkpointId: null,
          contextHandoffId: null,
        },
      });
      yield* assertBoth(triggerAt, true);

      // Once the scheduled run completes, recency advances to completion time.
      yield* store.apply({
        id: EventId.make("event:scheduled:run1-done"),
        type: "run.updated",
        threadId,
        occurredAt: completedAt,
        payload: {
          id: run1,
          threadId,
          ordinal: 1,
          providerInstanceId,
          modelSelection,
          providerThreadId: null,
          userMessageId: MessageId.make("message:scheduled:msg1"),
          rootNodeId: null,
          activeAttemptId: null,
          status: "completed",
          requestedAt: triggerAt,
          startedAt: triggerAt,
          completedAt,
          checkpointId: null,
          contextHandoffId: null,
        },
      });
      yield* assertBoth(completedAt, true);

      // A genuine human reply dismisses the link card and takes over recency without later wakes shifting it.
      const run2 = RunId.make(`run:${threadId}:2`);
      yield* store.apply({
        id: EventId.make("event:scheduled:human"),
        type: "message.updated",
        threadId,
        occurredAt: humanAt,
        payload: {
          createdBy: "user",
          creationSource: "web",
          id: MessageId.make("message:scheduled:human"),
          threadId,
          runId: run2,
          nodeId: null,
          role: "user",
          text: "Looks good",
          attachments: [],
          streaming: false,
          createdAt: humanAt,
          updatedAt: humanAt,
        },
      });
      yield* store.apply({
        id: EventId.make("event:scheduled:run2-done"),
        type: "run.created",
        threadId,
        occurredAt: wakeCompletedAt,
        payload: {
          id: run2,
          threadId,
          ordinal: 2,
          providerInstanceId,
          modelSelection,
          providerThreadId: null,
          userMessageId: MessageId.make("message:scheduled:human"),
          rootNodeId: null,
          activeAttemptId: null,
          status: "completed",
          requestedAt: humanAt,
          startedAt: humanAt,
          completedAt: wakeCompletedAt,
          checkpointId: null,
          contextHandoffId: null,
        },
      });
      yield* assertBoth(humanAt, false);
    }).pipe(Effect.provide(layerSql)),
);
