/** Hostnames that always resolve to this machine. 127.0.0.0/8 is matched separately. */
export const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "::1", "[::1]"]);

export const IPV4_LOOPBACK_PREFIX = "127.";

/** API hosts a configured site also needs, keyed by the site's host. */
export const COMPANION_API_HOSTS: Readonly<Record<string, ReadonlyArray<string>>> = {
  "github.com": ["api.github.com"],
  "bitbucket.org": ["api.bitbucket.org"],
};
