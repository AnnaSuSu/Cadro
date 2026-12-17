import type { AgentMcpServer, McpServerTransport } from "@cadro/contracts";
import { expect, it } from "vite-plus/test";

import { isAgentMcpServerInCadro } from "./toolsSettings.logic";

it("keeps other projects' arguments and environment references available after importing a namesake", () => {
  const transport = {
    type: "stdio",
    command: "notes",
    args: ["a b"],
    env: [{ name: "TOKEN", value: "${PROJECT_A}", sensitive: false }],
  } satisfies McpServerTransport;
  const saved = { "notes-2": { transport, enabled: true } };
  const found = (config: McpServerTransport): AgentMcpServer => ({
    name: "notes",
    transport: config,
    sources: [],
    dropped: [],
    valuesToEnter: [],
  });

  expect(isAgentMcpServerInCadro(found(transport), saved)).toBe(true);
  expect(isAgentMcpServerInCadro(found({ ...transport, args: ["a", "b"] }), saved)).toBe(false);
  expect(
    isAgentMcpServerInCadro(
      found({
        ...transport,
        env: [{ ...transport.env[0]!, value: "${PROJECT_B}" }],
      }),
      saved,
    ),
  ).toBe(false);
});
