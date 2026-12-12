import type { ServerProvider } from "@t3tools/contracts";
import { isVendorCliInstallDriver, vendorCliSignInCommand } from "@t3tools/shared/vendorCliInstall";

/** An installed agent is ready unless the server reports it signed out. */
export function getOnboardingProviderState(provider: ServerProvider | undefined) {
  if (provider === undefined) return "checking";
  if (!provider.enabled || provider.status === "disabled") return "disabled";
  if (!provider.installed && provider.status === "warning" && provider.auth.status === "unknown")
    return "checking";
  if (!provider.installed) return "install";
  if (provider.auth.status === "unauthenticated") return "signIn";
  return provider.status === "ready" ? "ready" : "attention";
}

/** The terminal sign-in command for Amp and GitHub Copilot; other agents have none. */
export function resolveOnboardingProviderLoginCommand(provider: ServerProvider): string | null {
  return isVendorCliInstallDriver(provider.driver) ? vendorCliSignInCommand(provider.driver) : null;
}
