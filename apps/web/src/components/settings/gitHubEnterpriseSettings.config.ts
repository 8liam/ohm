import type { ServerSettings } from "@t3tools/contracts/settings";
import { msg } from "gt-react";

export const GITHUB_SOURCE_CONTROL_KIND = "github";

export const GITHUB_ENTERPRISE_MESSAGES = {
  title: msg("GitHub Enterprise"),
  comingSoon: msg("Coming soon"),
  description: msg(
    "Use GitHub Enterprise Server or GitHub Enterprise Cloud with data residency (ghe.com) for pull requests and issues.",
  ),
  enableTitle: msg("Enable GitHub Enterprise"),
  enableDescription: msg(
    "Experimental. Repositories on this host use GitHub, and it becomes the default when no remote names one.",
  ),
  hostTitle: msg("Enterprise host"),
  hostDescription: msg(
    "The hostname only, such as github.example.com or acme.ghe.com. Save a token for it under GitHub above, or run gh auth login --hostname with this host on the server.",
  ),
  hostPlaceholder: msg("github.example.com"),
} as const;

export interface GitHubEnterpriseFormValue {
  readonly enableGitHubEnterprise: boolean;
  readonly githubEnterpriseHost: string;
}

/** The server validates the host on read; the client only reads what was saved. */
export function readGitHubEnterpriseSettings(
  settings: Pick<ServerSettings, "sourceControlHosts">,
): GitHubEnterpriseFormValue {
  const saved = settings.sourceControlHosts[GITHUB_SOURCE_CONTROL_KIND];
  return {
    enableGitHubEnterprise: saved?.enableGitHubEnterprise === true,
    githubEnterpriseHost:
      typeof saved?.githubEnterpriseHost === "string" ? saved.githubEnterpriseHost : "",
  };
}
