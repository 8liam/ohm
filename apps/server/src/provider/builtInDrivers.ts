import {
  AcpRegistryDriver,
  type AcpRegistryDriverEnv,
  AmpDriver,
} from "@t3tools/provider-acp-registry/server";
import { CopilotDriver, type CopilotDriverEnv } from "@t3tools/provider-copilot/server";
import type { AnyProviderDriver } from "@t3tools/provider-core/server/driver";
import type * as SqlClient from "effect/sql/SqlClient";

import { ampTurnUsageReader, copilotTurnUsageReader } from "../usage/turnUsageReader.ts";

export type BuiltInDriversEnv = AcpRegistryDriverEnv | CopilotDriverEnv;

export const BUILT_IN_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  AmpDriver,
  CopilotDriver,
];

/** Dev servers only: the generic ACP driver runs the free `Replay (dev)` agent. */
export const DEV_ONLY_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  AcpRegistryDriver,
];

/** Usage comes from recorded turns, so it needs no access to the agents' own files. */
export type BuiltInUsageReadersEnv = SqlClient.SqlClient;

/** Order matters: aggregation keeps the first duplicate record. */
export const BUILT_IN_USAGE_DRIVERS: ReadonlyArray<
  AnyProviderDriver<BuiltInDriversEnv, BuiltInUsageReadersEnv>
> = [
  { ...AmpDriver, usage: ampTurnUsageReader },
  { ...CopilotDriver, usage: copilotTurnUsageReader },
];
