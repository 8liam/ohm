import { RegistryContext } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  AuthTerminalOperateScope,
  type AuthSessionState,
} from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ProviderInstallState } from "@t3tools/contracts/providerSetup";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { act, render } from "../../../test/render";

type SessionResult = AsyncResult.AsyncResult<AuthSessionState, Error>;
type Live<A> = Atom.Writable<AsyncResult.AsyncResult<A | null, never>>;
const state = vi.hoisted(() => ({
  session: null as unknown,
  providers: null as unknown,
  config: null as unknown,
  installs: new Map<string, unknown>(),
  refreshProviders: vi.fn(),
  mutateProviderInstance: vi.fn(),
  startProviderInstall: vi.fn(),
  cancelProviderInstall: vi.fn(),
  openTerminal: vi.fn(),
  writeTerminal: vi.fn(),
  closeTerminal: vi.fn(),
}));

vi.mock(import("@t3tools/client-runtime/state/session"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    createEnvironmentSessionAtoms: ((runtime: never) => ({
      ...actual.createEnvironmentSessionAtoms(runtime),
      sessionStateAtom: () => state.session,
    })) as never,
  };
});
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentIdentities: (() => [{ environmentId: "primary", label: "primary" }]) as never,
  usePrimaryEnvironmentId: (() => "primary") as never,
}));
// Each instance's install stream, which a test drives by setting its atom.
function liveAtom(map: Map<string, unknown>, instanceId: string) {
  let atom = map.get(instanceId);
  if (atom === undefined) {
    atom = Atom.make(AsyncResult.success(null)).pipe(Atom.keepAlive);
    map.set(instanceId, atom);
  }
  return atom;
}
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  type Target = { input: { instanceId: string } };
  return {
    ...actual,
    environmentProvidersIgnoringCheckedAtAtom: (() => state.providers) as never,
    serverEnvironment: {
      ...actual.serverEnvironment,
      providersValueAtom: (() => state.providers) as never,
      configValueAtom: (() => state.config) as never,
      providerInstallState: ((target: Target) =>
        liveAtom(state.installs, target.input.instanceId)) as never,
      refreshProviders: "refreshProviders" as never,
      mutateProviderInstance: "mutateProviderInstance" as never,
      startProviderInstall: "startProviderInstall" as never,
      cancelProviderInstall: "cancelProviderInstall" as never,
    },
  };
});
vi.mock(import("../../state/terminal"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    terminalEnvironment: {
      ...actual.terminalEnvironment,
      open: "openTerminal",
      write: "writeTerminal",
      close: "closeTerminal",
    } as never,
  };
});
vi.mock(import("../ThreadTerminalDrawer"), async (original) => ({
  ...(await original()),
  TerminalViewport: () => <div />,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: string) =>
    typeof command === "string"
      ? state[command as keyof typeof state]
      : vi.fn().mockResolvedValue(AsyncResult.success(undefined))) as never,
}));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { WelcomePage } from "./WelcomePage";

const primaryId = EnvironmentId.make("primary");
const CAN_SET_UP = { canInstall: true, canAuthenticate: true } as const;
const NO_CHATGPT_CONNECTION = /Sign in with ChatGPT|Continue with ChatGPT|ChatGPT account|sharing/i;

function agent(
  id: "amp" | "copilot",
  displayName: string,
  overrides: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(id),
    driver: ProviderDriverKind.make(id === "copilot" ? "githubCopilot" : id),
    displayName,
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-01T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    setup: CAN_SET_UP,
    ...overrides,
  };
}
const notInstalled = { installed: false, status: "error", auth: { status: "unknown" } } as const;
const signedOut = { status: "warning", auth: { status: "unauthenticated" } } as const;

function install(overrides: Partial<ProviderInstallState>): ProviderInstallState {
  return {
    driver: ProviderDriverKind.make("githubCopilot"),
    operationId: "install",
    phase: "downloading",
    downloadedBytes: 0,
    totalBytes: null,
    version: null,
    installedVersion: null,
    canRemove: false,
    message: null,
    ...overrides,
  };
}

const setInstall = (instanceId: string, value: ProviderInstallState) =>
  appAtomRegistry.set(
    liveAtom(state.installs, instanceId) as Live<ProviderInstallState>,
    AsyncResult.success(value),
  );

function pageText() {
  return document.body.textContent ?? "";
}

function button(label: string) {
  const found = [...document.querySelectorAll("button")].find(
    (element) =>
      element.textContent?.trim() === label || element.getAttribute("aria-label") === label,
  );
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}

async function click(label: string) {
  const target = button(label);
  expect(target.disabled).toBe(false);
  await act(async () => target.click());
}

// The mocked modules read `state`, so every test starts by replacing all of it.

function setup(providers: ReadonlyArray<ServerProvider>, providerInstances: object = {}) {
  const session: AuthSessionState = {
    authenticated: true,
    scopes: [
      AuthOrchestrationReadScope,
      AuthOrchestrationOperateScope,
      AuthProvidersManageScope,
      AuthTerminalOperateScope,
    ],
    auth: {
      policy: "remote-reachable",
      bootstrapMethods: ["one-time-token"],
      sessionMethods: ["bearer-access-token"],
      sessionCookieName: "t3_session",
    },
  };
  state.session = Atom.make<SessionResult>(AsyncResult.success(session)).pipe(Atom.keepAlive);
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>(providers).pipe(Atom.keepAlive);
  state.config = Atom.make({
    cwd: "/Users/dev",
    environment: { platform: { os: "darwin" } },
    keybindings: [],
    settings: { providerInstances, projectSettingsOverrides: {} },
  }).pipe(Atom.keepAlive);
  state.installs.clear();
  const ok = AsyncResult.success(undefined);
  for (const command of [
    state.refreshProviders,
    state.mutateProviderInstance,
    state.cancelProviderInstall,
    state.openTerminal,
    state.writeTerminal,
    state.closeTerminal,
  ]) {
    command.mockReset().mockResolvedValue(ok);
  }
  state.startProviderInstall
    .mockReset()
    .mockImplementation(async ({ input }: { input: { instanceId: string } }) => {
      const started = install({ operationId: `${input.instanceId}-install` });
      setInstall(input.instanceId, started);
      return AsyncResult.success(started);
    });
}

async function mountWelcome() {
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <WelcomePage environmentId={primaryId} onDone={() => {}} />
    </RegistryContext.Provider>,
  );
}

it("starts with two closed rows, then installs every agent at once and opens the first", async () => {
  setup([agent("copilot", "GitHub Copilot", notInstalled), agent("amp", "Amp", notInstalled)]);
  await using _screen = await mountWelcome();

  expect(pageText()).toContain("Set up your agents. Install and sign in to Amp or GitHub Copilot.");
  const names = [...document.querySelectorAll("span.font-medium")].map((node) => node.textContent);
  expect(names.slice(0, 2)).toEqual(["Amp", "GitHub Copilot"]);
  // Projects wait for an agent.
  expect(pageText()).toContain("Projects · after your first agent is ready");
  expect(pageText()).not.toContain("Bring in your projects");
  expect(state.startProviderInstall).not.toHaveBeenCalled();

  await click("Set up all");
  await vi.waitFor(() => expect(state.startProviderInstall).toHaveBeenCalledTimes(2));
  expect(pageText()).toContain("Install Amp");
  await act(async () => {
    setInstall(
      "copilot",
      install({ operationId: "copilot-install", downloadedBytes: 96e6, totalBytes: 160e6 }),
    );
  });
  // Copilot waits its turn, and its row still shows its install.
  expect(pageText()).toContain("Installing · 96 of 160 MB");
  await click("Show command");
  expect(pageText()).toContain("curl -fsSL https://ampcode.com/install.sh | bash");
  expect(pageText()).not.toMatch(NO_CHATGPT_CONNECTION);
});

it("shows why an install failed and tries again on Retry", async () => {
  setup([agent("amp", "Amp", notInstalled), agent("copilot", "GitHub Copilot")]);
  await using _screen = await mountWelcome();

  await click("Set up Amp");
  await vi.waitFor(() => expect(state.startProviderInstall).toHaveBeenCalledOnce());
  await act(async () =>
    setInstall(
      "amp",
      install({ operationId: "amp-install", phase: "failed", message: "No network." }),
    ),
  );
  await vi.waitFor(() => expect(pageText()).toContain("No network."));
  await click("Retry");
  await vi.waitFor(() => expect(state.startProviderInstall).toHaveBeenCalledTimes(2));
});

it("stops an install that was still starting when setup is cancelled", async () => {
  setup([agent("amp", "Amp", notInstalled), agent("copilot", "GitHub Copilot")]);
  const started = Promise.withResolvers<unknown>();
  state.startProviderInstall.mockReturnValueOnce(started.promise);
  await using _screen = await mountWelcome();

  await click("Set up Amp");
  await vi.waitFor(() => expect(state.startProviderInstall).toHaveBeenCalledOnce());
  await click("Cancel setup: Amp");
  expect(state.cancelProviderInstall).not.toHaveBeenCalled();
  await act(async () =>
    started.resolve(AsyncResult.success(install({ operationId: "amp-install" }))),
  );
  await vi.waitFor(() =>
    expect(state.cancelProviderInstall).toHaveBeenCalledWith({
      environmentId: primaryId,
      input: { instanceId: "amp", operationId: "amp-install" },
    }),
  );
});

it("shows why an install could not start, and never treats or stops another instance's install as its own", async () => {
  setup([agent("copilot", "GitHub Copilot", notInstalled), agent("amp", "Amp")]);
  const busy =
    "Another GitHub Copilot install is running on this computer. Try again when it finishes.";
  state.startProviderInstall.mockResolvedValueOnce(
    AsyncResult.failure(Cause.fail(new Error(busy))),
  );
  await using _screen = await mountWelcome();

  // The driver's install stream shows an install another Codex instance started.
  await act(async () => setInstall("copilot", install({ operationId: "copilot-work-install" })));
  expect(pageText()).not.toContain("Installing");
  await click("Set up GitHub Copilot");
  await vi.waitFor(() => expect(pageText()).toContain(busy));
  expect(pageText()).not.toContain("Installing");
  button("Retry");
  await click("Cancel setup: GitHub Copilot");
  await act(async () => {});
  expect(state.cancelProviderInstall).not.toHaveBeenCalled();
});

it("shows an installed agent as ready when its sign-in is not known to be missing", async () => {
  setup([
    agent("amp", "Amp", { auth: { status: "authenticated", label: "dev@example.com" } }),
    agent("copilot", "GitHub Copilot", { auth: { status: "unknown" } }),
  ]);
  await using _screen = await mountWelcome();

  expect(pageText()).toContain("You're set. 2 agents ready.");
  expect(pageText()).toContain("dev@example.com");
  expect(pageText()).not.toMatch(/Sign in/i);
  expect(pageText()).not.toContain("ACP Registry");
  expect(pageText()).not.toContain("usage stats");
  expect(state.startProviderInstall).not.toHaveBeenCalled();
});

it("installs a missing agent from a terminal on a server that cannot install it", async () => {
  setup([
    agent("amp", "Amp", { ...notInstalled, setup: undefined }),
    agent("copilot", "GitHub Copilot"),
  ]);
  await using _screen = await mountWelcome();

  await click("Set up Amp");
  await click("Open terminal");
  await vi.waitFor(() => expect(state.writeTerminal).toHaveBeenCalledOnce());
  expect(state.writeTerminal.mock.calls[0]![0].input.data).toBe(
    "curl -fsSL https://ampcode.com/install.sh | bash",
  );
});

it("signs a signed-out Amp in with `amp login` in the setup terminal", async () => {
  setup([agent("amp", "Amp", signedOut), agent("copilot", "GitHub Copilot")]);
  await using _screen = await mountWelcome();

  await click("Set up Amp");
  await vi.waitFor(() => expect(pageText()).toContain("Sign in to Amp"));
  expect(state.startProviderInstall).not.toHaveBeenCalled();
  await click("Open terminal");
  await vi.waitFor(() => expect(state.writeTerminal).toHaveBeenCalledOnce());
  expect(state.writeTerminal.mock.calls[0]![0].input.data).toBe("amp login");
});
