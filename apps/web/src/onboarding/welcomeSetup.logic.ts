import type { ProviderInstanceConfig } from "@t3tools/contracts/providerInstance";
import type { ProviderInstallState } from "@t3tools/contracts/providerSetup";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";

import {
  readCodexSetupMode,
  withProviderEnabled,
} from "@t3tools/client-runtime/provider-instance-settings";
import { isBrokenVersion, welcomeAgentState } from "./welcomePage.logic";

type ComputerSettings = Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides">;

const INSTALL_RUNNING = new Set<ProviderInstallState["phase"]>([
  "downloading",
  "extracting",
  "verifying",
]);

export const isInstallRunning = (state: ProviderInstallState | null | undefined) =>
  state != null && INSTALL_RUNNING.has(state.phase);

/**
 * The next thing Set up does for an agent. Install runs in the app when the agent reports it can,
 * and falls back to a terminal on servers that cannot. A signed-out agent signs in with its own
 * CLI in a terminal. `wait` means the agent's status is still being checked; `done` means Welcome
 * has nothing left to do, and Settings handles anything that remains.
 */
export type WelcomeSetupStep =
  | "wait"
  | "turnOn"
  | "install"
  | "terminalInstall"
  | "terminalSignIn"
  | "done";

export function welcomeSetupStep(
  provider: ServerProvider,
  settings: ComputerSettings | null | undefined,
  setupModeLocked: boolean,
): WelcomeSetupStep {
  const state = welcomeAgentState(provider, settings);
  if (state === "disabled") return "turnOn";
  if (state === "checking") return "wait";
  // A ChatGPT account instance that is not ready and not signed in moves to the CLI unless policy
  // holds its mode.
  const managed =
    state !== "ready" &&
    isProviderAvailable(provider) &&
    provider.auth.status !== "authenticated" &&
    readCodexSetupMode(settings?.providerInstances[provider.instanceId]?.config) === "managed";
  if (managed && !setupModeLocked) return "turnOn";
  if (isBrokenVersion(provider)) return "done";
  if (state === "install") {
    // An older server sends no `setup`. One that cannot install this instance, such as one with a
    // custom binary path, leaves it to Settings: the terminal would install the default CLI.
    if (provider.setup === undefined) return "terminalInstall";
    return provider.setup.canInstall ? "install" : "done";
  }
  return state === "signIn" && !managed ? "terminalSignIn" : "done";
}

/** The instance Set up saves: turned on, and out of ChatGPT account mode unless policy holds it. */
export function setUpInstance(
  instance: ProviderInstanceConfig,
  setupModeLocked: boolean,
): ProviderInstanceConfig {
  const on = withProviderEnabled(instance, true);
  if (setupModeLocked || readCodexSetupMode(on.config) !== "managed") return on;
  const config = typeof on.config === "object" && on.config !== null ? on.config : {};
  return { ...on, config: { ...config, setupMode: "existing" } };
}

/**
 * The install a row shows: the one this page's latest start began. Every instance of a driver
 * shares one install stream, and right after a start it can still hold the previous operation.
 */
export const ownInstallState = (
  started: ProviderInstallState,
  current: ProviderInstallState | null,
) => (current?.operationId === started.operationId ? current : started);

/** Whether the install that `started` describes ended with the agent installed; `undefined` while it runs. */
export function installOutcome(
  started: ProviderInstallState,
  current: ProviderInstallState | null,
): boolean | undefined {
  const state = ownInstallState(started, current);
  if (isInstallRunning(state)) return undefined;
  return state.phase === "succeeded" || state.phase === "idle";
}

/** Adds agents to the Set up queue in the order given, keeping the ones already there first. */
export const enqueueSetup = <Id>(queue: ReadonlyArray<Id>, ids: ReadonlyArray<Id>) => [
  ...queue,
  ...ids.filter((id) => !queue.includes(id)),
];

/**
 * The agent open on the page: the first one queued that still needs work. The queue holds the
 * agents Set up and Set up all asked for; a ready or cancelled one drops out, which opens the next.
 */
export const openSetupAgent = <Id>(queue: ReadonlyArray<Id>, needsWork: (id: Id) => boolean) =>
  queue.find(needsWork) ?? null;
