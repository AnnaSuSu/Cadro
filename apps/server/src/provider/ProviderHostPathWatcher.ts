import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as DesktopTelemetryReceiver from "../resourceTelemetry/DesktopTelemetryReceiver.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";

/** Rebuild unprobed/missing drivers when desktop shell PATH arrives, without probing. */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const receiver = yield* DesktopTelemetryReceiver.DesktopTelemetryReceiver;
    const providers = yield* ProviderRegistry.ProviderRegistry;
    yield* providers.rebuildForHostPath.pipe(Effect.forkScoped);
    yield* receiver.pathChanges.pipe(
      Stream.runForEach(() => providers.rebuildForHostPath),
      Effect.forkScoped,
    );
  }),
);
