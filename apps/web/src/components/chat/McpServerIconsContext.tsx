import type { EnvironmentId, ToolActivityIcon } from "@cadro/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useMessages } from "gt-react";
import { createContext, use } from "react";

import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";

export const McpServerIconsContext = createContext<ReadonlyMap<string, ToolActivityIcon>>(
  new Map(),
);

/**
 * The environment's MCP server icons, fetched once for a whole transcript. Tool rows carry only
 * their server's name, so no row stores or resends an icon.
 */
export function useEnvironmentMcpServerIcons(
  environmentId: EnvironmentId,
): ReadonlyMap<string, ToolActivityIcon> {
  // Only an enabled gateway can supply icons for this environment.
  const gatewayOn = useAtomValue(
    serverEnvironment.settingsValueAtom(environmentId),
    (settings) => settings?.mcpGatewayEnabled === true,
  );
  const icons = useEnvironmentQuery(
    gatewayOn ? serverEnvironment.mcpServerIcons({ environmentId, input: {} }) : null,
    useMessages(),
  ).data?.icons;
  return new Map(
    Object.entries(icons ?? {}).map(([name, logoUrl]) => [
      name.toLowerCase(),
      { _tag: "themed-logo" as const, logoUrl },
    ]),
  );
}

/**
 * The icon Cadro found for the MCP server a tool call came from, when Cadro serves that server.
 * `sourceKey` is the call's `toolSource.key`, such as `mcp:axiom`.
 */
export function useMcpServerIcon(sourceKey: string | undefined): ToolActivityIcon | undefined {
  const icons = use(McpServerIconsContext);
  return sourceKey?.startsWith("mcp:") ? icons.get(sourceKey.slice(4)) : undefined;
}
