import { AMP_DRIVER_KIND, COPILOT_DRIVER_KIND, type ProviderDriverKind } from "@t3tools/contracts";

import { AMP_ACP_AGENT_ID, COPILOT_ACP_AGENT_ID } from "./pinnedAgents.config.ts";

export { AMP_DRIVER_KIND, COPILOT_DRIVER_KIND };

export const AMP_ENVIRONMENT = {
  // Keeps Amp from offering its remote-control terminal to other machines.
  remoteControlTerminal: "AMP_REMOTE_CONTROL_TERMINAL",
  serverUrl: "AMP_URL",
  accessToken: "AMP_API_KEY",
} as const;

export const COPILOT_ENVIRONMENT = {
  gitHubHost: "GH_HOST",
} as const;

const PINNED_AGENT_DRIVERS: ReadonlyMap<string, ProviderDriverKind> = new Map([
  [AMP_ACP_AGENT_ID, AMP_DRIVER_KIND],
  [COPILOT_ACP_AGENT_ID, COPILOT_DRIVER_KIND],
]);

/** The driver that owns a pinned agent, so policy checks name the provider a user sees. */
export const pinnedAgentDriver = (agentId: string): ProviderDriverKind | undefined =>
  PINNED_AGENT_DRIVERS.get(agentId);

/** What a user runs on the host when a pinned agent is missing or signed out. */
export const PINNED_AGENT_SETUP: ReadonlyMap<
  string,
  { readonly name: string; readonly driver: "amp" | "copilot"; readonly signIn: string }
> = new Map([
  [AMP_ACP_AGENT_ID, { name: "Amp", driver: "amp", signIn: "amp login" }],
  [
    COPILOT_ACP_AGENT_ID,
    { name: "GitHub Copilot", driver: "copilot", signIn: "copilot, then /login" },
  ],
]);
