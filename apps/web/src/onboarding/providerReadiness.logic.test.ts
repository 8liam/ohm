import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import {
  getOnboardingProviderState,
  resolveOnboardingProviderLoginCommand,
} from "./providerReadiness.logic";

const readyCodex: ServerProvider = {
  instanceId: ProviderInstanceId.make("codex"),
  driver: ProviderDriverKind.make("codex"),
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "unknown" },
  checkedAt: "2026-08-23T00:00:00.000Z",
  models: [],
  slashCommands: [],
  skills: [],
};

describe("getOnboardingProviderState", () => {
  it("treats an installed provider as ready unless the server reports it signed out", () => {
    expect(getOnboardingProviderState(readyCodex)).toBe("ready");
    expect(getOnboardingProviderState({ ...readyCodex, auth: { status: "authenticated" } })).toBe(
      "ready",
    );
    expect(
      getOnboardingProviderState({
        ...readyCodex,
        status: "warning",
        auth: { status: "unauthenticated" },
      }),
    ).toBe("signIn");
  });

  it("asks for a look when an installed provider is not ready", () => {
    expect(getOnboardingProviderState({ ...readyCodex, status: "error" })).toBe("attention");
    expect(getOnboardingProviderState({ ...readyCodex, status: "warning" })).toBe("attention");
  });

  it("offers installation only when an enabled provider is missing", () => {
    expect(getOnboardingProviderState({ ...readyCodex, installed: false, status: "error" })).toBe(
      "install",
    );
  });
});

describe("resolveOnboardingProviderLoginCommand", () => {
  it("signs in to Amp from a terminal, and has no command for other agents", () => {
    const withDriver = (driver: string) => ({
      ...readyCodex,
      driver: ProviderDriverKind.make(driver),
    });
    expect(resolveOnboardingProviderLoginCommand(withDriver("amp"))).toBe("amp login");
    expect(resolveOnboardingProviderLoginCommand(withDriver("devReplay"))).toBeNull();
  });
});
