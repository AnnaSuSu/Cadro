import { useGT } from "gt-react";

import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function McpGatewayRow({ id }: { id: "mcp-gateway" | "mcp-gateway-beta" }) {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting(id)}
      settingKeys={["mcpGatewayEnabled"]}
      description={gt(
        "Agents reach HTTP MCP servers through Cadro, which signs them in and keeps the sign-in out of the agent's config. Servers signed in elsewhere sign in again here. Open threads switch over when their agent restarts.",
      )}
      control={
        <ScopedSwitch
          settingKeys={["mcpGatewayEnabled"]}
          checked={settings.mcpGatewayEnabled}
          onCheckedChange={(checked) => updateSettings({ mcpGatewayEnabled: Boolean(checked) })}
          aria-label={gt("MCP gateway")}
        />
      }
    />
  );
}
