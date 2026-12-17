import {
  DEFAULT_CLIENT_SETTINGS,
  PullRequestOperationError,
  SourceControlProviderKind,
  WS_METHODS,
  type PullRequestListEntry,
  type PullRequestListInput,
  type PullRequestListResult,
} from "@cadro/contracts";
import { createMemoryHistory } from "@tanstack/react-router";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  answerRpc,
  installFakeEnvironment,
  PROJECT_ID,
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

function pullRequest(number: number, title: string, login: string): PullRequestListEntry {
  return {
    number,
    title,
    author: { login, name: null, avatarUrl: null },
    host: "github.com",
    provider: SourceControlProviderKind.make("github"),
    projectId: PROJECT_ID,
    projectTitle: "Fixture",
    repository: "test/repository",
    url: `https://github.com/test/repository/pull/${number}`,
    headBranch: `feature-${number}`,
    baseBranch: "main",
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    additions: 1,
    deletions: 0,
    createdAt: "2026-07-01T00:00:00Z",
    updatedAt: "2026-07-02T00:00:00Z",
    viewerReviewRequested: false,
    labels: [],
  };
}

it("loads just the involved scopes until the reader selects All", async () => {
  using cleanup = new DisposableStack();
  cleanup.use(installFakeEnvironment([]));
  const previousSettings = getClientSettings();
  cleanup.defer(() => __setClientSettingsForTests(previousSettings));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const mine = pullRequest(1, "My change", "viewer");
  const team = pullRequest(2, "Team change", "teammate");
  const stranger = pullRequest(3, "Other change", "different-author");
  const reads: PullRequestListInput[] = [];
  let failSearch = false;
  cleanup.use(answerRpc(WS_METHODS.pullRequestsInvalidate, () => Effect.void));
  cleanup.use(
    answerRpc(WS_METHODS.pullRequestsList, (input: PullRequestListInput) => {
      reads.push(input);
      if (failSearch && input.query === "Retry test") {
        return Effect.fail(new PullRequestOperationError({ operation: "list", detail: "Offline" }));
      }
      const entries =
        input.involvement === "authored"
          ? [mine]
          : input.involvement === "reviewing"
            ? [team]
            : [mine, team, stranger];
      return Effect.succeed({
        entries,
        viewers: { "github.com": "viewer" },
        providers: [
          {
            host: "github.com",
            kind: SourceControlProviderKind.make("github"),
            projectCount: 1,
            configured: true,
            searchesOnHost: true,
            detail: null,
          },
        ],
        errors: [],
        truncated: input.limit === 99 && !input.cursors,
        nextCursors:
          input.limit === 99 && !input.cursors ? { "github.com test/repository": "page-2" } : {},
      } satisfies PullRequestListResult);
    }),
  );
  const router = getRouter(createMemoryHistory({ initialEntries: ["/pull-requests"] }));
  await router.load();
  // AppRoot brings its own router.
  await using _app = await render(<AppRoot router={router} />, { router: false });

  await expect.element(page.getByRole("heading", { name: "Authored" })).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Review requested" })).toBeVisible();
  await expect.element(page.getByText(team.title, { exact: true })).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Others" })).not.toBeInTheDocument();
  expect(reads.map((input) => input.involvement).toSorted()).toEqual(["authored", "reviewing"]);

  await page.getByRole("button", { name: "Load more pull requests" }).click();
  await vi.waitFor(() => expect(reads.filter((input) => input.limit === 198)).toHaveLength(2));
  expect(reads.every((input) => input.cursors === undefined)).toBe(true);

  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await vi.waitFor(() => expect(reads.filter((input) => input.state === "all")).toHaveLength(2));
  await userEvent.keyboard("{Escape}");

  await router.navigate({
    to: "/pull-requests",
    search: { involvement: "involved", state: "open", q: "Team" },
  });
  await vi.waitFor(() => expect(reads.filter((input) => input.query === "Team")).toHaveLength(2));
  await expect.element(page.getByText(team.title, { exact: true })).toBeVisible();

  const beforeRefresh = reads.length;
  await page.getByRole("button", { name: "Refresh pull requests" }).click();
  await vi.waitFor(() =>
    expect(reads.slice(beforeRefresh).filter((input) => input.query === "Team")).toHaveLength(2),
  );

  failSearch = true;
  await router.navigate({
    to: "/pull-requests",
    search: { involvement: "involved", state: "open", q: "Retry test" },
  });
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect.element(retry).toBeEnabled();
  failSearch = false;
  await retry.click();
  await vi.waitFor(() =>
    expect(reads.filter((input) => input.query === "Retry test")).toHaveLength(4),
  );
  await expect.element(page.getByText(team.title, { exact: true })).toBeVisible();
  expect(
    reads.every((input) => input.involvement === "authored" || input.involvement === "reviewing"),
  ).toBe(true);

  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await userEvent.hover(page.getByRole("menuitem", { name: /Involvement/ }));
  await page.getByRole("menuitemradio", { name: "All", exact: true }).click();
  await expect.element(page.getByText(stranger.title, { exact: true })).toBeVisible();
  expect(reads.some((input) => input.involvement === "all")).toBe(true);
  await userEvent.keyboard("{ArrowLeft}{Escape}");

  await router.navigate({ to: "/pull-requests", search: { involvement: "all", state: "open" } });
  await expect.element(page.getByRole("heading", { name: "Others" })).toBeVisible();
  await page.getByRole("button", { name: "Load more pull requests" }).click();
  await vi.waitFor(() =>
    expect(reads).toContainEqual(
      expect.objectContaining({
        involvement: "all",
        cursors: { "github.com test/repository": "page-2" },
        limit: 99,
      }),
    ),
  );
});
