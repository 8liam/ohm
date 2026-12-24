import { isVendorCliInstallDriver } from "@t3tools/shared/vendorCliInstall";
import { type ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  type ProviderInstallCancelInput,
  type ProviderInstallState,
  type ProviderSetupInput,
  ProviderSetupError,
} from "@t3tools/contracts/providerSetup";
import type { VendorCliInstallDriver } from "@t3tools/shared/vendorCliInstall";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ServerSettings from "../serverSettings.ts";
import { deriveProviderInstanceConfigMap } from "./ProviderInstanceRegistryHydration.ts";
import * as ProviderInstanceRegistry from "./ProviderInstanceRegistry.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";
import * as VendorCliInstallation from "./VendorCliInstallation.ts";
import {
  mergeProviderInstanceEnvironment,
  withVendorCliInstallPath,
} from "@t3tools/provider-core/server/instanceEnvironment";

export class ProviderInstallation extends Context.Service<
  ProviderInstallation,
  {
    readonly start: (
      input: ProviderSetupInput,
    ) => Effect.Effect<ProviderInstallState, ProviderSetupError>;
    readonly cancel: (
      input: ProviderInstallCancelInput,
    ) => Effect.Effect<ProviderInstallState, ProviderSetupError>;
    readonly subscribe: (
      input: ProviderSetupInput,
    ) => Stream.Stream<ProviderInstallState, ProviderSetupError>;
    readonly remove: (
      input: ProviderSetupInput,
    ) => Effect.Effect<ProviderInstallState, ProviderSetupError>;
  }
>()("t3/provider/providerInstallation") {}

/** Runs the vendor's own install script for a provider's CLI; T3 Code manages no runtimes. */
const make = Effect.fn("makeProviderInstallation")(function* () {
  const vendorInstallation = yield* VendorCliInstallation.VendorCliInstallation;
  const instances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const settings = yield* ServerSettings.ServerSettingsService;
  const scope = yield* Effect.scope;

  const requireRoute = Effect.fn("ProviderInstallation.requireRoute")(function* (
    instanceId: ProviderInstanceId,
    operation: string,
  ) {
    const driver = (yield* instances.getInstance(instanceId))?.driverKind;
    if (driver === undefined || !isVendorCliInstallDriver(driver)) {
      return yield* new ProviderSetupError({
        instanceId,
        operation,
        detail: "Installation is not available for this provider instance.",
      });
    }
    const current = yield* settings.getSettings.pipe(
      Effect.mapError(
        (cause) =>
          new ProviderSetupError({
            instanceId,
            operation,
            detail: "Could not read provider installation settings.",
            cause,
          }),
      ),
    );
    const entry = deriveProviderInstanceConfigMap(current)[instanceId];
    // The vendor scripts install into these folders, so their verify step must look there too.
    const env = yield* withVendorCliInstallPath(
      yield* mergeProviderInstanceEnvironment(entry?.environment),
    );
    return { driver, env };
  });

  const failure =
    (instanceId: ProviderInstanceId) => (error: VendorCliInstallation.VendorCliInstallationError) =>
      new ProviderSetupError({ instanceId, operation: error.operation, detail: error.detail });

  const refreshDriverInstances = Effect.fn("ProviderInstallation.refreshDriverInstances")(
    function* (driver: VendorCliInstallDriver) {
      const all = yield* instances.listInstances;
      yield* Effect.forEach(
        all.filter((instance) => instance.driverKind === driver),
        (instance) => providers.refreshInstance(instance.instanceId),
        { discard: true },
      );
    },
  );

  // A script can finish while every client is disconnected; re-probe so instances see the new CLI.
  for (const driver of ["amp", "githubCopilot"] as const) {
    yield* vendorInstallation.changes(driver).pipe(
      Stream.filter((state) => state.operationId !== null && state.phase === "succeeded"),
      Stream.changesWith((previous, next) => previous.operationId === next.operationId),
      Stream.runForEach(() => refreshDriverInstances(driver).pipe(Effect.ignore({ log: true }))),
      Effect.forkIn(scope),
    );
  }

  const start = Effect.fn("ProviderInstallation.start")(function* (input: ProviderSetupInput) {
    const { driver, env } = yield* requireRoute(input.instanceId, "install");
    return yield* vendorInstallation
      .start({ driver, env })
      .pipe(Effect.mapError(failure(input.instanceId)));
  });

  const cancel = Effect.fn("ProviderInstallation.cancel")(function* (
    input: ProviderInstallCancelInput,
  ) {
    const { driver } = yield* requireRoute(input.instanceId, "cancel-install");
    return yield* vendorInstallation
      .cancel(driver, input.operationId)
      .pipe(Effect.mapError(failure(input.instanceId)));
  });

  const subscribe = (input: ProviderSetupInput) =>
    Stream.unwrap(
      requireRoute(input.instanceId, "observe-install").pipe(
        Effect.map(({ driver }) => vendorInstallation.changes(driver)),
      ),
    );

  const remove = Effect.fn("ProviderInstallation.remove")(function* (input: ProviderSetupInput) {
    yield* requireRoute(input.instanceId, "remove-install");
    return yield* new ProviderSetupError({
      instanceId: input.instanceId,
      operation: "remove-install",
      detail:
        "Ohm did not install this CLI, so it cannot remove it. Use the vendor's uninstall steps.",
    });
  });

  return { start, cancel, subscribe, remove };
});

export const layer = Layer.effect(ProviderInstallation, make());
