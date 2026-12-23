// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect Crypto has no X.509 parser.
import * as NodeCrypto from "node:crypto";
import * as NodeModule from "node:module";
import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";

import type { McpServers } from "@t3tools/contracts/agentTools";
import type { EgressSettings } from "@t3tools/contracts/settings";
import { DEFAULT_EGRESS_URLS } from "@t3tools/contracts/egress";
import * as Schema from "effect/Schema";
import type * as Undici from "undici";

import {
  COMPANION_API_HOSTS,
  IPV4_LOOPBACK_PREFIX,
  LOOPBACK_HOSTNAMES,
  SUBDOMAIN_ALLOWED_DOMAINS,
  TOOL_DOWNLOAD_HOSTS,
} from "./outboundHttp.config.ts";

// undici is external to the CLI bundle; Node single-executables can load it from disk only with require.
const requireUndici = NodeModule.createRequire(import.meta.url);
const loadUndici = () => requireUndici("undici") as typeof Undici;

/** Node 26 bundles h2-capable undici 8; Node 22/24 and Electron stay on HTTP/1.1 with 6/7. */
export const builtinFetchUsesHttp2 = (bundledUndiciVersion: string | undefined) =>
  Number.parseInt(bundledUndiciVersion ?? "", 10) >= 8;

/**
 * A dispatcher on HTTP/1.1 that uses the proxy settings of --use-env-proxy / NODE_USE_ENV_PROXY
 * when fetch does. `connect` reaches only connections made from here, never a proxy's side.
 */
function makeHttp1Dispatcher(
  undici: typeof Undici,
  options: Pick<Undici.EnvHttpProxyAgent.Options, "connect" | "proxyTls" | "requestTls"> = {},
  // Node's agent comes from its internal undici copy, so `instanceof` against the npm class is false.
  proxy: Undici.EnvHttpProxyAgent.Options | undefined = undici.getGlobalDispatcher().constructor
    .name === "EnvHttpProxyAgent"
    ? {}
    : undefined,
): Undici.Dispatcher {
  return proxy === undefined
    ? new undici.Agent({ ...options, allowH2: false })
    : new undici.EnvHttpProxyAgent({
        ...proxy,
        ...options,
        allowH2: false,
        // ProxyAgent's connector forces h2 and ignores allowH2; replace it for HTTPS proxies.
        clientFactory: (origin) =>
          new undici.Pool(origin, { allowH2: false, connect: options.proxyTls ?? {} }),
      });
}

/** Preserves the EnvHttpProxyAgent installed by --use-env-proxy / NODE_USE_ENV_PROXY. */
export function installHttp1FetchDispatcher(): void {
  const undici = loadUndici();
  undici.setGlobalDispatcher(makeHttp1Dispatcher(undici));
}

/** Avoids uncaught idle-timeout errors on h2 streams (https://github.com/nodejs/undici/issues/5936). */
export function keepOutboundFetchOnHttp1(): void {
  if (builtinFetchUsesHttp2(process.versions.undici)) installHttp1FetchDispatcher();
}

// @types/node does not declare setTypeOfService yet.
type TypeOfServiceSocket = {
  setTypeOfService?: (this: NodeNet.Socket, typeOfService: number) => NodeNet.Socket;
};

// Bundled undici calls this from a socket callback without catching. On macOS,
// EINVAL after a peer reset must not exit the server over an optional QoS hint.
export function ignoreMacosTypeOfServiceEinval(
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Runs before ACP dispatch without loading the Effect graph.
  platform = process.platform,
  socketPrototype: TypeOfServiceSocket = NodeNet.Socket.prototype as TypeOfServiceSocket,
): void {
  if (platform !== "darwin") return;
  const setTypeOfService = socketPrototype.setTypeOfService;
  if (typeof setTypeOfService !== "function") return;
  socketPrototype.setTypeOfService = function (...args) {
    try {
      return setTypeOfService.apply(this, args);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EINVAL") return this;
      throw error;
    }
  };
}

type CaStore = {
  getCACertificates: typeof NodeTls.getCACertificates;
  setDefaultCACertificates?: typeof NodeTls.setDefaultCACertificates | undefined;
};

/** Add the OS roots that a corporate proxy or private server may rely on. */
export function trustSystemCertificates(tls: CaStore = NodeTls): void {
  const current = tls.getCACertificates("default");
  // With --use-openssl-ca only NODE_EXTRA_CA_CERTS is enumerable. Replacing it drops OpenSSL roots.
  if (current.length <= tls.getCACertificates("extra").length) return;
  const known = new Set(current);
  // oxlint-disable-next-line effecttsgo/global-date -- TLS is configured before the CLI runtime starts.
  const now = Date.now();
  // An expired issuer in the trust store can shadow a valid chain sent by the server.
  const added = tls
    .getCACertificates("system")
    .filter(
      (cert) =>
        !known.has(cert) && new NodeCrypto.X509Certificate(cert).validToDate.getTime() > now,
    );
  if (added.length === 0) return;
  const ca = [...current, ...added];
  if (tls.setDefaultCACertificates) {
    tls.setDefaultCACertificates(ca);
    return;
  }
  // Node 22.16-22.18 and 23 need fetch to carry the CAs on direct, proxy and tunneled connections.
  const undici = loadUndici();
  undici.setGlobalDispatcher(
    makeHttp1Dispatcher(undici, { connect: { ca }, proxyTls: { ca }, requestTls: { ca } }),
  );
}

/**
 * Node's 250 ms Happy Eyeballs attempt timeout abandons a working-but-slow IPv4
 * connect when IPv6 is advertised but unroutable, which broke the ACP registry
 * fetch. A larger `--network-family-autoselection-attempt-timeout` still wins.
 */
export function extendConnectionAttemptTimeout(): void {
  NodeNet.setDefaultAutoSelectFamilyAttemptTimeout(
    Math.max(NodeNet.getDefaultAutoSelectFamilyAttemptTimeout(), 1_000),
  );
}

export class OutboundHostRefusedError extends Schema.TaggedError<OutboundHostRefusedError>()(
  "OutboundHostRefusedError",
  { host: Schema.String },
) {
  override get message(): string {
    return `Ohm refused a request to ${this.host}: the host is not on the egress allowlist. An administrator can add it under the egress settings.`;
  }
}

/** Lowercase, without brackets or a trailing dot, so `[::1]` and `GitHub.com.` compare equal. */
const normalizeHost = (host: string): string =>
  host
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.$/, "");

export const isLoopbackHost = (host: string): boolean => {
  const normalized = normalizeHost(host);
  return (
    LOOPBACK_HOSTNAMES.has(normalized) ||
    (NodeNet.isIPv4(normalized) && normalized.startsWith(IPV4_LOOPBACK_PREFIX))
  );
};

const hostOf = (value: string): string | undefined => {
  if (value === "") return undefined;
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
  return url === null || url.hostname === "" ? undefined : normalizeHost(url.hostname);
};

/**
 * Every host the egress settings name, plus the API hosts a known site needs, the tools' pinned
 * downloads, the HTTP MCP servers the user added, with their sign-in hosts, and the servers the
 * user pointed an integration at, such as a Bitbucket Data Center.
 */
export function allowedHostsFromSettings(
  egress: EgressSettings,
  mcpServers: McpServers = {},
  userServerUrls: ReadonlyArray<string> = [],
): ReadonlySet<string> {
  const hosts = new Set<string>(TOOL_DOWNLOAD_HOSTS);
  for (const server of Object.values(mcpServers)) {
    const { transport } = server;
    if (!server.enabled || transport.type !== "http") continue;
    for (const site of [transport.url, transport.oauth?.issuer, transport.oauth?.tokenEndpoint]) {
      const host = site === undefined ? undefined : hostOf(site);
      if (host !== undefined) hosts.add(host);
    }
  }
  const sites = [
    egress.githubUrl,
    egress.bitbucketUrl,
    egress.jiraUrl,
    egress.ampUrl,
    egress.npmRegistryUrl,
    ...egress.additionalHosts,
    ...userServerUrls,
  ];
  for (const site of sites) {
    const host = hostOf(site);
    if (host === undefined) continue;
    hosts.add(host);
    for (const companion of COMPANION_API_HOSTS[host] ?? []) hosts.add(companion);
  }
  return hosts;
}

const isAllowedSubdomain = (host: string, allowed: ReadonlySet<string>): boolean => {
  for (let dot = host.indexOf("."); dot !== -1; dot = host.indexOf(".", dot + 1)) {
    const domain = host.slice(dot + 1);
    if (SUBDOMAIN_ALLOWED_DOMAINS.has(domain) && allowed.has(domain)) return true;
  }
  return false;
};

export const isHostAllowed = (host: string, allowed: ReadonlySet<string>): boolean => {
  const normalized = normalizeHost(host);
  return (
    isLoopbackHost(normalized) || allowed.has(normalized) || isAllowedSubdomain(normalized, allowed)
  );
};

const noop = () => {};

/** The request never started, so there is nothing to pause or abort. */
const refusedController = (reason: Error): Undici.Dispatcher.DispatchController => ({
  aborted: true,
  paused: false,
  reason,
  abort: noop,
  pause: noop,
  resume: noop,
});

/**
 * Refuses a request to a host outside the allowlist before it connects. fetch dispatches each
 * redirect hop again, so a redirect to an unlisted host is refused too.
 */
export function makeAllowlistDispatcher(
  inner: Undici.Dispatcher,
  readAllowed: () => ReadonlySet<string>,
): Undici.Dispatcher {
  return inner.compose((dispatch) => (options, handler) => {
    const origin = typeof options.origin === "string" ? options.origin : options.origin?.toString();
    const host = origin === undefined ? undefined : URL.parse(origin)?.hostname;
    if (host !== undefined && isHostAllowed(host, readAllowed())) {
      return dispatch(options, handler);
    }
    const error = new OutboundHostRefusedError({ host: host ?? String(origin) });
    handler.onResponseError?.(refusedController(error), error);
    return true;
  });
}

let settingsHosts: ReadonlySet<string> = allowedHostsFromSettings({
  ...DEFAULT_EGRESS_URLS,
  additionalHosts: [],
});
let issueTrackerHosts: ReadonlySet<string> = new Set();
let allowedHosts: ReadonlySet<string> = settingsHosts;

/** Replaces the hosts the settings allow; loopback is always allowed. */
export function setAllowedOutboundHosts(hosts: ReadonlySet<string>): void {
  settingsHosts = hosts;
  allowedHosts = new Set([...settingsHosts, ...issueTrackerHosts]);
}

/** Replaces the sites of the issue tracker credentials the user saved, such as a Jira site. */
export function setIssueTrackerHosts(hosts: Iterable<string>): void {
  issueTrackerHosts = new Set([...hosts].map(normalizeHost));
  allowedHosts = new Set([...settingsHosts, ...issueTrackerHosts]);
}

export const isOutboundHostAllowed = (host: string): boolean => isHostAllowed(host, allowedHosts);

const allowlistDispatchers = new WeakSet<Undici.Dispatcher>();

/**
 * Wraps the global fetch dispatcher, so every server request passes the egress allowlist.
 * Run it again after anything replaces the global dispatcher; a wrapped one is left alone.
 */
export function installOutboundAllowlist(): void {
  const undici = loadUndici();
  const current = undici.getGlobalDispatcher();
  if (allowlistDispatchers.has(current)) return;
  const wrapped = makeAllowlistDispatcher(current, () => allowedHosts);
  allowlistDispatchers.add(wrapped);
  undici.setGlobalDispatcher(wrapped);
}
