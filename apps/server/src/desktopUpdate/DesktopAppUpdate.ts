import { ServerSelfUpdateError, type ServerSelfUpdateProgressStage } from "@t3tools/contracts";
import type { ServerSelfUpdateResult } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

const DESKTOP_UPDATES_DISABLED_REASON =
  "Enclave does not update the desktop app. Install new versions from your organisation.";

export interface DesktopTrackSwitch {
  readonly channel: string;
  readonly targetVersion: string;
}

// Enclave removed desktop auto-update; cloud self-update still depends on this service shape.
export class DesktopAppUpdate extends Context.Service<
  DesktopAppUpdate,
  {
    readonly available: boolean;
    readonly run: (
      reportProgress: (
        stage: ServerSelfUpdateProgressStage,
      ) => Effect.Effect<void, ServerSelfUpdateError>,
      trackSwitch?: DesktopTrackSwitch,
    ) => Effect.Effect<ServerSelfUpdateResult, ServerSelfUpdateError>;
    readonly commit: (
      requestId: string,
      onHandoffAccepted?: () => Effect.Effect<void>,
    ) => Effect.Effect<never, ServerSelfUpdateError>;
  }
>()("t3/desktopUpdate/DesktopAppUpdate") {}

const disabled = Effect.fn("DesktopAppUpdate.disabled")(function* () {
  return yield* new ServerSelfUpdateError({ reason: DESKTOP_UPDATES_DISABLED_REASON });
});

export const layer = Layer.succeed(
  DesktopAppUpdate,
  DesktopAppUpdate.of({ available: false, run: disabled, commit: disabled }),
);
