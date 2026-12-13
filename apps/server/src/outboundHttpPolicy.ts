import type { ServerSettings } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import { allowedHostsFromSettings, setAllowedOutboundHosts } from "./outboundHttp.ts";
import * as ServerSettingsModule from "./serverSettings.ts";

const apply = (settings: ServerSettings) =>
  Effect.sync(() =>
    setAllowedOutboundHosts(allowedHostsFromSettings(settings.egress, settings.mcpServers)),
  );

/** Keeps the egress allowlist in step with the saved and managed `egress` settings. */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const settings = yield* ServerSettingsModule.ServerSettingsService;
    const changes = yield* settings.subscribeChanges;
    yield* settings.getSettings.pipe(
      Effect.flatMap(apply),
      Effect.catch((cause) =>
        Effect.logWarning("egress allowlist kept its defaults: settings did not load", { cause }),
      ),
    );
    yield* changes.pipe(Stream.runForEach(apply), Effect.forkScoped);
  }).pipe(Effect.withSpan("OutboundHttpPolicy.start")),
);
