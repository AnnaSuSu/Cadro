import type { PullRequestListFilters, PullRequestListResult } from "@cadro/contracts";

import type { PullRequestTabStatusSeed } from "~/components/RightPanelTabs";
import { pullRequestSurfaceId } from "~/rightPanelStore";
import {
  comparePullRequestsByRecency,
  filterPullRequestsByInvolvement,
  groupPullRequestsByInvolvement,
  matchesPullRequestFilters,
  matchesPullRequestQuery,
  partitionPullRequestsWithPriority,
  pullRequestEntryKey,
  pullRequestEntryViewer,
  rankPullRequestMatches,
  type EnvironmentPullRequestEntry,
  type PullRequestPartitionsSnapshot,
} from "./pullRequestList.logic";
import type { PullRequestListInvolvement } from "./pullRequestListPreferences";

export const pullRequestListEntryId = (target: Parameters<typeof pullRequestSurfaceId>[0]) =>
  pullRequestSurfaceId({ ...target, repository: target.repository.toLowerCase() });

/** The held rows narrowed to what the reader asked for, in the groups the list shows. */
export function pullRequestGroups({
  known,
  baseline,
  providers,
  viewers,
  involvement,
  localFilters,
  hasLocalFilters,
  text,
  answeredLocally,
  baselineEmpty,
  held,
  authored,
  reviewing,
  baselinePartitions,
  partitionsWanted,
}: {
  known: ReadonlyArray<EnvironmentPullRequestEntry>;
  /** The text-free rows already loaded, or undefined when the typed filters cannot vet them. */
  baseline: ReadonlyArray<EnvironmentPullRequestEntry> | undefined;
  providers: PullRequestListResult["providers"];
  viewers: PullRequestListResult["viewers"];
  involvement: PullRequestListInvolvement;
  localFilters: PullRequestListFilters;
  hasLocalFilters: boolean;
  text: string;
  answeredLocally: boolean;
  baselineEmpty: boolean;
  held: PullRequestPartitionsSnapshot | undefined;
  authored: ReadonlyArray<EnvironmentPullRequestEntry> | undefined;
  reviewing: ReadonlyArray<EnvironmentPullRequestEntry> | undefined;
  baselinePartitions?: Partial<PullRequestPartitionsSnapshot> | undefined;
  partitionsWanted: boolean;
}) {
  const searchingHosts = new Set(
    providers.flatMap((provider) => (provider.searchesOnHost ? [provider.host] : [])),
  );

  const filterRows = (rows: ReadonlyArray<EnvironmentPullRequestEntry>) => {
    return hasLocalFilters
      ? rows.filter((entry) =>
          matchesPullRequestFilters(entry, localFilters, pullRequestEntryViewer(entry, viewers)),
        )
      : rows;
  };

  const matchRows = (
    rows: ReadonlyArray<EnvironmentPullRequestEntry>,
    baselineRows: ReadonlyArray<EnvironmentPullRequestEntry>,
    hostAnswered: boolean,
    keyOf: (entry: EnvironmentPullRequestEntry) => string = pullRequestEntryKey,
  ) => {
    const narrowedEntries = filterRows(rows);
    if (text.length === 0) {
      return narrowedEntries.toSorted(comparePullRequestsByRecency);
    }
    // Host text searches cover fields absent from rows, so do not narrow their matches locally.
    // Filter text locally while results are pending or when the host has no text search.
    const matched = narrowedEntries.filter(
      (entry) =>
        (hostAnswered && searchingHosts.has(entry.host)) || matchesPullRequestQuery(entry, text),
    );
    // Host search matches whole words, so it can miss loaded rows a partial word matches here.
    // Those follow the host's ranked answer rather than reshuffling it.
    const listed = new Set(matched.map(keyOf));
    const missed = filterRows(baselineRows).filter(
      (entry) => !listed.has(keyOf(entry)) && matchesPullRequestQuery(entry, text),
    );
    return missed.length === 0 ? matched : [...matched, ...rankPullRequestMatches(missed, text)];
  };

  const involvedGroups = (() => {
    if (involvement !== "involved") return undefined;
    const authoredRows = authored ?? held?.authored ?? baselinePartitions?.authored;
    const reviewingRows = reviewing ?? held?.reviewing ?? baselinePartitions?.reviewing;
    if (authoredRows === undefined && reviewingRows === undefined) return undefined;
    const knownByUrl = new Map(known.map((entry) => [entry.url, entry]));
    const matchPartition = (
      rows: ReadonlyArray<EnvironmentPullRequestEntry> | undefined,
      baselineRows: ReadonlyArray<EnvironmentPullRequestEntry> | undefined,
      current: boolean,
    ) => {
      const scopedRows = (rows ?? []).map((entry) => {
        const merged = knownByUrl.get(entry.url);
        return merged?.environmentId === entry.environmentId &&
          comparePullRequestsByRecency(merged, entry) < 0
          ? merged
          : entry;
      });
      return matchRows(
        rankPullRequestMatches(scopedRows, text),
        baselineRows ?? [],
        answeredLocally && current,
        (entry) => entry.url,
      );
    };
    return partitionPullRequestsWithPriority(
      [],
      matchPartition(authoredRows, baselinePartitions?.authored, authored !== undefined),
      matchPartition(reviewingRows, baselinePartitions?.reviewing, reviewing !== undefined),
      false,
    );
  })();

  const entries =
    involvedGroups?.flatMap((group) => group.entries) ??
    matchRows(
      filterPullRequestsByInvolvement(known, viewers, involvement),
      filterPullRequestsByInvolvement(baseline ?? [], viewers, involvement),
      answeredLocally,
    );

  const listedPullRequestTabStatuses: Record<string, PullRequestTabStatusSeed> = Object.fromEntries(
    entries.map((entry) => [
      pullRequestSurfaceId(entry),
      {
        state: entry.state,
        isDraft: entry.isDraft,
      },
    ]),
  );

  const groups = (() => {
    if (involvement === "involved") {
      return (
        involvedGroups ??
        groupPullRequestsByInvolvement(entries, viewers).filter((group) => group.key !== "others")
      );
    }
    if (involvement !== "all") return [{ key: "others" as const, label: "", entries }];
    if (baselineEmpty) {
      return groupPullRequestsByInvolvement(entries, viewers);
    }
    const authoredRows = partitionsWanted ? (authored ?? held?.authored) : undefined;
    const reviewingRows = partitionsWanted ? (reviewing ?? held?.reviewing) : undefined;
    if (authoredRows === undefined || reviewingRows === undefined) {
      return groupPullRequestsByInvolvement(entries, viewers);
    }
    return partitionPullRequestsWithPriority(
      entries,
      filterRows(authoredRows),
      filterRows(reviewingRows),
    );
  })();

  const entriesByStatsKey: ReadonlyMap<string, EnvironmentPullRequestEntry> = new Map(
    groups.flatMap((group) =>
      group.entries.map((entry) => [pullRequestEntryKey(entry), entry] as const),
    ),
  );
  const heldPullRequestsBySurface = new Map(
    groups.flatMap((group) =>
      group.entries.map((entry) => [pullRequestListEntryId(entry), entry] as const),
    ),
  );
  return {
    entries,
    listedPullRequestTabStatuses,
    groups,
    entriesByStatsKey,
    heldPullRequestsBySurface,
  };
}
