export const GITHUB_DOT_COM = "github.com";

const HOSTNAME =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::\d{1,5})?$/;

/** API URLs are built from the host text, so anything but a bare hostname could redirect a token. */
export function isGitHubHostname(host: string): boolean {
  return HOSTNAME.test(host);
}

/** `*.ghe.com` is GitHub Enterprise Cloud with data residency, one subdomain per enterprise. */
export function isGitHubCloudHost(host: string): boolean {
  return host === GITHUB_DOT_COM || host.endsWith(".ghe.com");
}

/** Accepts what a user pastes (`https://github.corp.example/`) and keeps only the host. */
export function normalizeGitHubHost(input: string): string | null {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//u, "")
    .replace(/\/+$/u, "");
  return host !== "" && isGitHubHostname(host) ? host : null;
}

export function gitHubWebOrigin(host: string): string {
  return `https://${host}`;
}

export function gitHubApiUrls(host: string): { readonly rest: string; readonly graphql: string } {
  const normalized = host.trim().toLowerCase();
  if (normalized === GITHUB_DOT_COM) {
    return { rest: "https://api.github.com", graphql: "https://api.github.com/graphql" };
  }
  if (normalized.endsWith(".ghe.com")) {
    return {
      rest: `https://api.${normalized}`,
      graphql: `https://api.${normalized}/graphql`,
    };
  }
  return { rest: `https://${normalized}/api/v3`, graphql: `https://${normalized}/api/graphql` };
}

export interface GitHubEnterpriseSettings {
  readonly enableGitHubEnterprise: boolean;
  readonly githubEnterpriseHost: string;
}

/** The configured enterprise host, or null while the setting is off or the host is not valid. */
export function gitHubEnterpriseHost(settings: GitHubEnterpriseSettings): string | null {
  if (!settings.enableGitHubEnterprise) return null;
  return normalizeGitHubHost(settings.githubEnterpriseHost);
}

/** The host to use when no remote names one: the enterprise host, then `GH_HOST`, then github.com. */
export function defaultGitHubHost(input: {
  readonly enterpriseHost: string | null;
  readonly ghHost: string | undefined;
}): string {
  return input.enterpriseHost ?? normalizeGitHubHost(input.ghHost ?? "") ?? GITHUB_DOT_COM;
}
