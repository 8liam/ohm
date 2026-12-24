import { textDirection } from "~/textDirection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderInstallState } from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { resolveProviderInstanceDisplayName as agentName } from "@t3tools/client-runtime/state/provider-instance-display";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { vendorInstallerNote } from "@t3tools/client-runtime/provider-install";
import { vendorCliInstallCommand } from "@t3tools/shared/vendorCliInstall";
import type * as Atom from "effect/reactivity/Atom";
import { type M, T, useGT, useMessages } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "../../lib/utils";
import {
  enqueueSetup,
  installOutcome,
  isInstallRunning,
  ownInstallState,
  welcomeSetupStep,
  type WelcomeSetupStep,
} from "../../onboarding/welcomeSetup.logic";
import { isFirstClassAgentDriver, welcomeAgentState } from "../../onboarding/welcomePage.logic";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { waitForQuerySettled } from "../../state/waitForQuerySettled";
import { CommandBlock } from "../CommandBlock";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button, InlineButton } from "../ui/button";

type ComputerSettings = Pick<ServerSettings, "providerInstances" | "projectSettingsOverrides">;
type Platform = "darwin" | "linux" | "windows" | "unknown";

const QUIET = { reportFailure: false, reportDefect: false } as const;
// How long Set up waits for the agent's status to show a finished step before it stops.
const STEP_SETTLE_TIMEOUT_MS = 45_000;

/**
 * Stops what a stopped start began, unless the agent's current start holds the same id: the
 * server gives a running install to a second start too. Reads the holder again after each wait,
 * since a newer start can take over meanwhile.
 */
async function stopUnlessHeld(
  holder: () => Promise<string | null> | undefined,
  id: string,
  stop: () => unknown,
) {
  for (let held = holder(); held !== undefined;) {
    if ((await held) === id) return;
    const latest = holder();
    if (latest === held) break;
    held = latest;
  }
  stop();
}

// Rows share one icon column, so names, checkboxes, and steps line up down the page.
export function RowIcon({ children }: { readonly children: ReactNode }) {
  return (
    <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
      {children}
    </span>
  );
}

/** One agent on the Welcome page: icon, name, a detail line, and what sits at the end. */
export function AgentRowLayout({
  provider,
  detail,
  trailing,
  compact = false,
}: {
  readonly provider: ServerProvider;
  readonly detail: ReactNode;
  readonly trailing: ReactNode;
  readonly compact?: boolean;
}) {
  const name = agentName(provider);
  return (
    <div className={cn("flex items-center gap-3", compact ? "min-h-9" : "min-h-10 py-1")}>
      <RowIcon>
        <ProviderInstanceIcon
          driverKind={provider.driver}
          displayName={name}
          iconClassName={compact ? "size-4" : "size-[18px]"}
        />
      </RowIcon>
      <div className="min-w-0 flex-1">
        <span className={cn("block truncate text-sm text-foreground", !compact && "font-medium")}>
          {name}
        </span>
        {detail ? (
          <div className="line-clamp-2 text-xs leading-relaxed break-words text-muted-foreground">
            {detail}
          </div>
        ) : null}
      </div>
      <div className="shrink-0">{trailing}</div>
    </div>
  );
}

export function ReadyMark() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success-foreground">
      <CheckIcon className="size-3.5" />
      <T context="agent status">Ready</T>
    </span>
  );
}

function commandFailureMessage(result: AtomCommandResult<unknown, unknown>, m: M) {
  if (result._tag === "Success" || isAtomCommandInterrupted(result)) return null;
  const cause = squashAtomCommandFailure(result);
  return cause instanceof Error ? (thrownErrorMessage(cause, m) ?? cause.message) : null;
}

/**
 * Runs Set up for the Welcome page's agents. Set up queues agents, then turns each on and installs
 * its CLI at once; the page opens the first queued agent that still needs work, which signs in
 * from a terminal. Reads the latest status from the registry, because a step can finish minutes
 * after the click that asked for it.
 */
export function useWelcomeSetup({
  environmentId,
  setupModeLocked,
  turnOn,
  finished,
  onCancel,
}: {
  readonly environmentId: EnvironmentId;
  readonly setupModeLocked: (provider: ServerProvider) => boolean;
  readonly turnOn: (provider: ServerProvider) => Promise<boolean>;
  // Whether the agent's setup is done, which drops it from the queue.
  readonly finished: (instanceId: ProviderInstanceId) => boolean;
  readonly onCancel: (instanceId: ProviderInstanceId) => void;
}) {
  const m = useMessages();
  const gt = useGT();
  const startInstall = useAtomCommand(serverEnvironment.startProviderInstall, QUIET);
  const cancelInstall = useAtomCommand(serverEnvironment.cancelProviderInstall, QUIET);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, QUIET);
  const [queue, setQueue] = useState<ReadonlyArray<ProviderInstanceId>>([]);
  // A finished agent leaves the queue, so a later status change offers Set up instead of reopening it.
  if (queue.some(finished)) setQueue(queue.filter((id) => !finished(id)));
  const [preparing, setPreparing] = useState<ReadonlySet<ProviderInstanceId>>(() => new Set());
  // What each agent's latest install start returned, and why one could not start. Every instance
  // of a driver shares one install stream, so rows show only the install started here.
  const [installs, setInstalls] = useState<ReadonlyMap<ProviderInstanceId, ProviderInstallState>>(
    () => new Map(),
  );
  const [installErrors, setInstallErrors] = useState<ReadonlyMap<ProviderInstanceId, string>>(
    () => new Map(),
  );
  // Each agent's running Set up, which Cancel and the page closing stop.
  const controllersRef = useRef(new Map<ProviderInstanceId, AbortController>());
  // The operation id each agent's current install start returns.
  const heldInstallsRef = useRef(new Map<ProviderInstanceId, Promise<string | null>>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ends the waits on server state when the page unmounts
  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      for (const controller of controllers.values()) controller.abort();
    };
  }, []);

  const withId = <V,>(set: ReadonlySet<V>, id: V, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };
  const withEntry = <V,>(
    map: ReadonlyMap<ProviderInstanceId, V>,
    id: ProviderInstanceId,
    value: V | undefined,
  ) => {
    const next = new Map(map);
    if (value === undefined) next.delete(id);
    else next.set(id, value);
    return next;
  };

  const installAtom = (instanceId: ProviderInstanceId) =>
    serverEnvironment.providerInstallState({ environmentId, input: { instanceId } });

  const read = (instanceId: ProviderInstanceId) => {
    const provider = appAtomRegistry
      .get(serverEnvironment.providersValueAtom(environmentId))
      ?.find((candidate) => candidate.instanceId === instanceId);
    if (provider === undefined) return null;
    const settings = appAtomRegistry.get(
      serverEnvironment.configValueAtom(environmentId),
    )?.settings;
    return { provider, step: welcomeSetupStep(provider, settings, setupModeLocked(provider)) };
  };

  // Resolves with the agent's status once `done` holds, or null when the wait is stopped.
  const waitFor = (
    instanceId: ProviderInstanceId,
    done: (snapshot: NonNullable<ReturnType<typeof read>>) => boolean,
    signal: AbortSignal,
  ) =>
    new Promise<ReturnType<typeof read>>((resolve) => {
      let finished = false;
      const unsubscribes: Array<() => void> = [];
      const finish = (snapshot: ReturnType<typeof read>) => {
        if (finished) return;
        finished = true;
        for (const unsubscribe of unsubscribes) unsubscribe();
        signal.removeEventListener("abort", onAbort);
        resolve(snapshot);
      };
      const onAbort = () => finish(null);
      const check = () => {
        const snapshot = read(instanceId);
        if (snapshot !== null && done(snapshot)) finish(snapshot);
      };
      if (signal.aborted) return finish(null);
      signal.addEventListener("abort", onAbort);
      const atoms: ReadonlyArray<Atom.Atom<unknown>> = [
        serverEnvironment.providersValueAtom(environmentId),
        serverEnvironment.configValueAtom(environmentId),
      ];
      for (const atom of atoms) unsubscribes.push(appAtomRegistry.subscribe(atom, check));
      check();
    });

  const install = async (provider: ServerProvider, signal: AbortSignal) => {
    const instanceId = provider.instanceId;
    const request = startInstall({ environmentId, input: { instanceId } });
    const runningId = (result: Awaited<typeof request>) =>
      result._tag === "Success" && isInstallRunning(result.value) ? result.value.operationId : null;
    heldInstallsRef.current.set(instanceId, request.then(runningId));
    setInstalls((current) => withEntry(current, instanceId, undefined));
    setInstallErrors((current) => withEntry(current, instanceId, undefined));
    const result = await request;
    // Cancel stops what this start began once it answers.
    if (signal.aborted) return false;
    if (result._tag !== "Success") {
      if (!isAtomCommandInterrupted(result)) {
        const message = commandFailureMessage(result, m) ?? gt`Could not install.`;
        setInstallErrors((current) => withEntry(current, instanceId, message));
      }
      return false;
    }
    setInstalls((current) => withEntry(current, instanceId, result.value));
    let seen = false;
    // Start can answer with a finished state, when there was nothing to run.
    const outcome = !isInstallRunning(result.value)
      ? installOutcome(result.value, null)
      : await waitForQuerySettled({
          registry: appAtomRegistry,
          atom: installAtom(instanceId),
          settle: (current) => {
            if (current?.operationId === result.value.operationId) {
              seen = true;
              return installOutcome(result.value, current);
            }
            // Antigravity's stream goes back to its managed runtime once this operation ends, so the
            // end itself can be missed. The agent's status then says if the CLI is there.
            return seen ? true : undefined;
          },
          signal,
        });
    // A finished install leaves the row to the agent's status; a failed one keeps its message.
    if (outcome === true) setInstalls((current) => withEntry(current, instanceId, undefined));
    return outcome === true;
  };

  // Turns the agent on and installs it. The step list shows how far it got.
  const prepare = async (instanceId: ProviderInstanceId, signal: AbortSignal) => {
    let snapshot = await waitFor(instanceId, ({ step }) => step !== "wait", signal);
    // Each pass takes one step; a step the status does not move past in time ends the run.
    for (let pass = 0; snapshot !== null && pass < 4; pass += 1) {
      const { provider, step } = snapshot;
      if (step === "turnOn") {
        if (!(await turnOn(provider))) return;
      } else if (step === "install") {
        // The server picks an install stream when it is subscribed, and Set up can have moved
        // Codex from its ChatGPT account installer to the CLI's since then.
        appAtomRegistry.refresh(installAtom(instanceId));
        if (!(await install(provider, signal))) return;
        void refreshProviders({ environmentId, input: { instanceId } });
      } else {
        return;
      }
      // The first status after a step can still be the old one, so wait for the step to change.
      snapshot = await waitFor(
        instanceId,
        (next) => next.step !== "wait" && next.step !== step,
        AbortSignal.any([signal, AbortSignal.timeout(STEP_SETTLE_TIMEOUT_MS)]),
      );
    }
  };

  const runPrepare = (instanceId: ProviderInstanceId) => {
    if (controllersRef.current.has(instanceId)) return;
    const controller = new AbortController();
    controllersRef.current.set(instanceId, controller);
    setPreparing((current) => withId(current, instanceId, true));
    void prepare(instanceId, controller.signal)
      .catch(() => undefined)
      .then(() => {
        if (controllersRef.current.get(instanceId) === controller) {
          controllersRef.current.delete(instanceId);
        }
        if (!controller.signal.aborted) {
          setPreparing((current) => withId(current, instanceId, false));
        }
      });
  };

  /** Queues agents in the order given and starts their installs at once. */
  const start = (instanceIds: ReadonlyArray<ProviderInstanceId>) => {
    setQueue((current) => enqueueSetup(current, instanceIds));
    for (const id of instanceIds) runPrepare(id);
  };

  /** Tries the install again after it failed or stopped. */
  const retryInstall = (instanceId: ProviderInstanceId) => runPrepare(instanceId);

  /** Stops the agent's install and closes it, which opens the next queued agent. */
  const cancel = (instanceId: ProviderInstanceId) => {
    controllersRef.current.get(instanceId)?.abort();
    controllersRef.current.delete(instanceId);
    setPreparing((current) => withId(current, instanceId, false));
    setQueue((current) => current.filter((id) => id !== instanceId));
    // Only the install this page started: the stream can show another instance's install.
    const held = heldInstallsRef.current.get(instanceId);
    heldInstallsRef.current.delete(instanceId);
    void held?.then((operationId) => {
      if (operationId === null) return;
      return stopUnlessHeld(
        () => heldInstallsRef.current.get(instanceId),
        operationId,
        () => cancelInstall({ environmentId, input: { instanceId, operationId } }),
      );
    });
    onCancel(instanceId);
  };

  return { queue, preparing, installs, installErrors, start, cancel, retryInstall };
}

export type WelcomeSetup = ReturnType<typeof useWelcomeSetup>;

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

/**
 * A first-class agent's row on the Welcome page. Closed, it is one line with a status and an
 * action. Open, it shows its install or sign-in step with one main action.
 */
export function SetupAgentRow({
  environmentId,
  provider,
  settings,
  phase,
  open,
  waiting,
  primary,
  canSetUp,
  terminalAvailable,
  platform,
  setup,
  onOpenTerminal,
  settingsLink,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider;
  readonly settings: ComputerSettings | null | undefined;
  readonly phase: WelcomeSetupStep;
  readonly open: boolean;
  // Queued behind the open agent.
  readonly waiting: boolean;
  // The first agent to set up gets the filled Set up button.
  readonly primary: boolean;
  readonly canSetUp: boolean;
  // Whether this agent has a terminal command to fall back on.
  readonly terminalAvailable: boolean;
  readonly platform: Platform;
  readonly setup: WelcomeSetup;
  readonly onOpenTerminal: () => void;
  readonly settingsLink: (label: string) => ReactNode;
}) {
  const gt = useGT();
  const messages = useMessages();
  const instanceId = provider.instanceId;
  const installQuery = useEnvironmentQuery(
    provider.setup?.canInstall
      ? serverEnvironment.providerInstallState({ environmentId, input: { instanceId } })
      : null,
    messages,
  );
  const started = setup.installs.get(instanceId);
  const install = started === undefined ? null : ownInstallState(started, installQuery.data);
  const name = agentName(provider);
  const state = welcomeAgentState(provider, settings);

  if (!open) {
    const detail =
      state === "ready" ? (
        provider.auth.label
      ) : isInstallRunning(install) ? (
        <InstallProgressText install={install} />
      ) : phase === "done" ? (
        (provider.compatibilityAdvisory?.message ??
        provider.unavailableReason ??
        provider.message ??
        null)
      ) : phase === "wait" ? (
        gt`Checking…`
      ) : waiting ? (
        phase === "terminalSignIn" ? (
          gt`Installed · up next`
        ) : (
          gt({ context: "agent setup status" })`Up next`
        )
      ) : (
        gt`Not set up`
      );
    const trailing =
      state === "ready" ? (
        <ReadyMark />
      ) : waiting ? null : phase === "done" ? (
        settingsLink(
          provider.installed && provider.compatibilityAdvisory?.status === "broken"
            ? gt({ context: "verb, updates an agent CLI" })`Update`
            : gt`Details`,
        )
      ) : phase === "wait" ? null : (
        <Button
          size="xs"
          variant={primary ? "default" : "outline"}
          aria-label={gt`Set up ${{ agent: name }}`}
          disabled={!canSetUp}
          onClick={() => setup.start([instanceId])}
        >
          <T>Set up</T>
        </Button>
      );
    return <AgentRowLayout provider={provider} detail={detail} trailing={trailing} />;
  }

  return (
    <div>
      <AgentRowLayout
        provider={provider}
        detail={null}
        trailing={
          <Button
            size="xs"
            variant="outline"
            aria-label={gt`Cancel setup: ${{ agent: name }}`}
            onClick={() => setup.cancel(instanceId)}
          >
            <T>Cancel</T>
          </Button>
        }
      />
      <div className="mb-3 ml-8 pt-1 text-sm">
        {phase === "terminalSignIn" ? (
          <>
            <StepTitle>{gt`Sign in to ${{ agent: name }}`}</StepTitle>
            <StepText>
              <T>Sign in from a terminal here. This page updates when you are done.</T>
            </StepText>
            <StepActions>
              <Button size="xs" disabled={!terminalAvailable} onClick={onOpenTerminal}>
                <T>Open terminal</T>
              </Button>
            </StepActions>
          </>
        ) : (
          <InstallStep
            provider={provider}
            terminal={phase === "terminalInstall"}
            install={install}
            canSetUp={canSetUp}
            terminalAvailable={terminalAvailable}
            platform={platform}
            setup={setup}
            onOpenTerminal={onOpenTerminal}
          />
        )}
      </div>
    </div>
  );
}

function InstallProgressText({ install }: { readonly install: ProviderInstallState | null }) {
  const gt = useGT();
  if (install === null || install.totalBytes === null) return gt`Installing…`;
  return gt`Installing · ${{ downloaded: megabytes(install.downloadedBytes) }} of ${{ total: megabytes(install.totalBytes) }} MB`;
}

function StepTitle({ children }: { readonly children: ReactNode }) {
  return <p className="leading-5 font-medium text-foreground">{children}</p>;
}

function StepText({
  children,
  dir,
}: {
  readonly children: ReactNode;
  readonly dir?: ReturnType<typeof textDirection>;
}) {
  return (
    <p dir={dir} className="mt-0.5 text-muted-foreground">
      {children}
    </p>
  );
}

function StepActions({ children }: { readonly children: ReactNode }) {
  return <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>;
}

function InstallStep({
  provider,
  terminal,
  install,
  canSetUp,
  terminalAvailable,
  platform,
  setup,
  onOpenTerminal,
}: {
  readonly provider: ServerProvider;
  // An older server that cannot install for the user: the step opens a terminal.
  readonly terminal: boolean;
  readonly install: ProviderInstallState | null;
  readonly canSetUp: boolean;
  readonly terminalAvailable: boolean;
  readonly platform: Platform;
  readonly setup: WelcomeSetup;
  readonly onOpenTerminal: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [showCommand, setShowCommand] = useState(false);
  const instanceId = provider.instanceId;
  const title = <StepTitle>{gt`Install ${{ agent: agentName(provider) }}`}</StepTitle>;
  if (terminal) {
    return (
      <>
        {title}
        <StepText>
          <T>This server cannot install it for you. Install it in a terminal here.</T>
        </StepText>
        <StepActions>
          <Button size="xs" disabled={!terminalAvailable} onClick={onOpenTerminal}>
            <T>Open terminal</T>
          </Button>
        </StepActions>
      </>
    );
  }
  const running = isInstallRunning(install);
  const startError = setup.installErrors.get(instanceId) ?? null;
  const failed = startError !== null || install?.phase === "failed";
  const installerNote = vendorInstallerNote(provider, install);
  const command = isFirstClassAgentDriver(provider.driver)
    ? vendorCliInstallCommand(provider.driver, platform)
    : null;
  return (
    <>
      {title}
      {running && install?.totalBytes ? (
        <div className="mt-2 h-0.5 w-48 max-w-full rounded-full bg-border">
          <div
            className="h-0.5 rounded-full bg-foreground"
            style={{
              width: `${Math.min(100, Math.round((install.downloadedBytes / install.totalBytes) * 100))}%`,
            }}
          />
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className="mt-0.5 text-destructive">
          {startError ?? install?.message ?? gt`Could not install.`}
        </p>
      ) : (
        <>
          {running ? (
            <StepText>
              <InstallProgressText install={install} />
            </StepText>
          ) : setup.preparing.has(instanceId) ? (
            <StepText>{gt`Starting the official installer…`}</StepText>
          ) : null}
        </>
      )}
      {installerNote === null ? null : (
        <StepText dir={textDirection(m(installerNote))}>{m(installerNote)}</StepText>
      )}
      <StepActions>
        {!running && !setup.preparing.has(instanceId) ? (
          <Button size="xs" disabled={!canSetUp} onClick={() => setup.retryInstall(instanceId)}>
            {failed ? gt`Retry` : gt({ context: "verb, installs an agent CLI" })`Install`}
          </Button>
        ) : null}
        {command !== null ? (
          <InlineButton tone="muted" onClick={() => setShowCommand((shownNow) => !shownNow)}>
            {showCommand ? gt`Hide command` : gt`Show command`}
          </InlineButton>
        ) : null}
      </StepActions>
      {showCommand && command !== null ? (
        <div className="mt-2">
          <CommandBlock command={command} />
        </div>
      ) : null}
    </>
  );
}
