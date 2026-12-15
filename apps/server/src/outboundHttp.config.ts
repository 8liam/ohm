/** Hostnames that always resolve to this machine. 127.0.0.0/8 is matched separately. */
export const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "::1", "[::1]"]);

export const IPV4_LOOPBACK_PREFIX = "127.";

/**
 * Hosts a configured site also needs, keyed by the site's host. GitHub release downloads, such as
 * the pinned Amp ACP adapter, redirect to its asset hosts.
 */
export const COMPANION_API_HOSTS: Readonly<Record<string, ReadonlyArray<string>>> = {
  "github.com": [
    "api.github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
  ],
  "bitbucket.org": ["api.bitbucket.org"],
  "ampcode.com": ["ampcode.app"],
};

/**
 * Allowed domains whose subdomains are allowed too, such as the hosts that serve images in Amp
 * threads. A subdomain passes only while its domain is on the list.
 */
export const SUBDOMAIN_ALLOWED_DOMAINS: ReadonlySet<string> = new Set([
  "ampcode.com",
  "ampcode.app",
]);

/**
 * Pinned downloads that agent tools need, each checked against a SHA-256 before use, so they are
 * allowed whatever the egress settings say. Chrome for Testing runs the preview and `html_render`.
 */
export const TOOL_DOWNLOAD_HOSTS: ReadonlyArray<string> = ["storage.googleapis.com"];
