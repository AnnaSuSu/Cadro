import type { EnvironmentId, ProviderInstanceId } from "@cadro/contracts";

const NOOP = () => {};
const idle = { refresh: NOOP, scanning: false } as const;

// oxlint-disable-next-line cadro/no-hookless-use-function -- keep the composer and picker hook API without subscribing to the workspace probe atom
export function useProviderWorkspaceSnapshotRefresh(_input: {
  readonly environmentId: EnvironmentId | null;
  readonly gitCwd: string | null;
  readonly instanceId: ProviderInstanceId | undefined;
}): { readonly refresh: () => void; readonly scanning: boolean } {
  return idle;
}
