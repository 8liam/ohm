import {
  ProviderDriverKind,
  type ResolvedProviderInstanceEnvironment,
} from "@t3tools/contracts/providerInstance";
import { settingsSecretLiteral } from "@t3tools/contracts/settingsSecretValue";
import type { ProviderDriver } from "@t3tools/provider-core/server/driver";
import * as Schema from "effect/Schema";

import {
  AcpRegistrySettings,
  AmpSettings,
  type AcpRegistrySettings as AcpRegistrySettingsType,
} from "../settings.ts";
import { makeAcpAgentDriver, type AcpRegistryDriverEnv } from "./driver.ts";
import { AMP_ACP_AGENT_ID } from "./pinnedAgents.config.ts";
import { AMP_DRIVER_KIND, AMP_ENVIRONMENT } from "./agents.config.ts";

const decodeAcpRegistrySettings = Schema.decodeSync(AcpRegistrySettings);
const decodeAmpSettings = Schema.decodeSync(AmpSettings);

const pinnedAgentSettings = (input: {
  readonly agentId: string;
  readonly enabled: boolean;
  readonly commandPath: string;
  readonly customModels: AcpRegistrySettingsType["customModels"];
}): AcpRegistrySettingsType =>
  decodeAcpRegistrySettings({
    source: "registry",
    agentId: input.agentId,
    enabled: input.enabled,
    commandPath: input.commandPath,
    customModels: input.customModels,
  });

/** Driver-owned variables come last so a user-set variable cannot turn the hardening off. */
const withVariables = (
  environment: ResolvedProviderInstanceEnvironment,
  variables: ReadonlyArray<readonly [string, string, boolean]>,
): ResolvedProviderInstanceEnvironment => [
  ...environment.filter((variable) => !variables.some(([name]) => name === variable.name)),
  ...variables.map(([name, value, sensitive]) => ({ name, value, sensitive })),
];

export function ampEnvironmentVariables(
  settings: AmpSettings,
): ReadonlyArray<readonly [string, string, boolean]> {
  const token = settingsSecretLiteral(settings.ampAccessToken);
  return [
    [AMP_ENVIRONMENT.remoteControlTerminal, "0", false],
    ...(settings.ampServerUrl
      ? [[AMP_ENVIRONMENT.serverUrl, settings.ampServerUrl, false] as const]
      : []),
    ...(token ? [[AMP_ENVIRONMENT.accessToken, token, true] as const] : []),
  ];
}

const ampAgent = makeAcpAgentDriver({
  driverKind: AMP_DRIVER_KIND,
  displayName: "Amp",
  hasDefaultInstance: true,
});

export const AmpDriver: ProviderDriver<AmpSettings, AcpRegistryDriverEnv> = {
  driverKind: AMP_DRIVER_KIND,
  metadata: ampAgent.metadata,
  configSchema: AmpSettings,
  defaultConfig: () => decodeAmpSettings({}),
  create: (input) =>
    ampAgent.create({
      ...input,
      environment: withVariables(input.environment, ampEnvironmentVariables(input.config)),
      config: pinnedAgentSettings({ agentId: AMP_ACP_AGENT_ID, ...input.config }),
    }),
};

/** Runs only the local dev replay agent; production servers never register it. */
export const AcpRegistryDriver = makeAcpAgentDriver({
  driverKind: ProviderDriverKind.make("acpRegistry"),
  displayName: "ACP (dev)",
  hasDefaultInstance: false,
});
