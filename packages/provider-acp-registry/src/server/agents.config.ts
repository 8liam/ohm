export { AMP_DRIVER_KIND, COPILOT_DRIVER_KIND } from "@t3tools/contracts";

export const AMP_ENVIRONMENT = {
  // Keeps Amp from offering its remote-control terminal to other machines.
  remoteControlTerminal: "AMP_REMOTE_CONTROL_TERMINAL",
  serverUrl: "AMP_URL",
  accessToken: "AMP_API_KEY",
} as const;

export const COPILOT_ENVIRONMENT = {
  gitHubHost: "GH_HOST",
} as const;
