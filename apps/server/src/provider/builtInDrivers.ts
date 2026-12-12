import {
  AcpRegistryDriver,
  type AcpRegistryDriverEnv,
  AmpDriver,
  CopilotDriver,
} from "@t3tools/provider-acp-registry/server";
import type { AnyProviderDriver } from "@t3tools/provider-core/server/driver";

export type BuiltInDriversEnv = AcpRegistryDriverEnv;

export const BUILT_IN_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  AmpDriver,
  CopilotDriver,
];

/** Dev servers only: the generic ACP driver runs the free `Replay (dev)` agent. */
export const DEV_ONLY_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  AcpRegistryDriver,
];

/** Neither Amp nor Copilot leaves local transcripts to count, so no driver reads usage. */
export type BuiltInUsageReadersEnv = never;

/** Order matters: aggregation keeps the first duplicate record. */
export const BUILT_IN_USAGE_DRIVERS: ReadonlyArray<
  AnyProviderDriver<BuiltInDriversEnv, BuiltInUsageReadersEnv>
> = [];
