import { assert, describe, it } from "@effect/vitest";
import { type ModelSelection, ProviderInstanceId } from "@cadro/contracts";
import * as Effect from "effect/Effect";

import { makeClaudeCodeModelRoutes } from "./ClaudeCodeModelRoutes.ts";
import {
  BUNDLED_CLAUDE_MODEL_CATALOG,
  resolveClaudeCatalogApiModelId,
} from "./ClaudeModelCatalog.ts";

describe("Claude Code model routes", () => {
  it.effect("uses bundled routes immediately until a manual probe supplies model routes", () =>
    Effect.gen(function* () {
      const haiku = {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-haiku-4-5",
      } satisfies ModelSelection;
      const routes = yield* makeClaudeCodeModelRoutes(
        () => Effect.succeed("same settings"),
        "/state",
      );
      const routed = routes.route(BUNDLED_CLAUDE_MODEL_CATALOG, "/project");
      assert.strictEqual(yield* routed, BUNDLED_CLAUDE_MODEL_CATALOG);
      yield* routes.record([
        { value: "haiku", resolvedModel: "us.anthropic.claude-haiku-4-5-20251001-v1:0" },
      ]);
      assert.strictEqual(resolveClaudeCatalogApiModelId(yield* routed, haiku), "haiku");
    }),
  );
});
