import { AMP_DRIVER_KIND, COPILOT_DRIVER_KIND } from "@t3tools/contracts/acpRegistry";
import { type ProviderDriverKind } from "@t3tools/contracts/providerInstance";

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

/** The vendor CLI a pinned agent needs on the host, named when it is missing. */
export const PINNED_AGENT_SETUP: ReadonlyMap<
  string,
  { readonly name: string; readonly driver: "amp" | "copilot" }
> = new Map([
  [AMP_ACP_AGENT_ID, { name: "Amp", driver: "amp" }],
  [COPILOT_ACP_AGENT_ID, { name: "GitHub Copilot", driver: "copilot" }],
]);

/**
 * The Amp sign-in check: `amp login` prints the account's email once signed in. Signed out, it can
 * wait on a browser flow, so it runs with stdin closed and is killed after the timeout.
 */
export const AMP_SIGN_IN_PROBE = {
  args: ["login"],
  timeout: "4 seconds",
  forceKillAfter: "1 second",
  maxOutputBytes: 16_384,
  emailPattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/u,
} as const;
