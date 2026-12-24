import * as Schema from "effect/Schema";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- The redirect must come from a real HTTP/1.1 server.
import * as NodeHttp from "node:http";
import * as NodeHttp2 from "node:http2";
import * as NodeNet from "node:net";
import * as NodeTls from "node:tls";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import * as Undici from "undici";
import { afterAll, afterEach, beforeAll, describe, expect, vi } from "vite-plus/test";

import {
  allowedHostsFromSettings,
  builtinFetchUsesHttp2,
  ignoreMacosTypeOfServiceEinval,
  installHttp1FetchDispatcher,
  installOutboundAllowlist,
  isHostAllowed,
  isLoopbackHost,
  makeAllowlistDispatcher,
  OutboundHostRefusedError,
  setAllowedOutboundHosts,
  trustSystemCertificates,
} from "./outboundHttp.ts";
import { userServerUrls } from "./outboundHttpPolicy.ts";

// Non-secret, self-signed 127.0.0.1 certificate, valid until 2126; ALPN h2 requires TLS.
const TEST_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg3EwCztQysKTvzdcR
g0LWq+axzUd4tHi9PyMdqh7PlGShRANCAARfQpoLgv/tOsHWCLriDza7Ruaey2b7
mR/nS6mLu6W7+agkEqDm0mE3F/ngpPjL4Jj0IGadeMcKNKFRSBgiLdfn
-----END PRIVATE KEY-----
`;
const TEST_CERT = `-----BEGIN CERTIFICATE-----
MIIBsDCCAVagAwIBAgIUWbn2Wt5kTxii1UU57NJMt/wTaUgwCgYIKoZIzj0EAwIw
JDEiMCAGA1UEAwwZdDNjb2RlIG91dGJvdW5kIGh0dHAgdGVzdDAgFw0yNjEwMTEy
MjQyMzZaGA8yMTI2MDkxNzIyNDIzNlowJDEiMCAGA1UEAwwZdDNjb2RlIG91dGJv
dW5kIGh0dHAgdGVzdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABF9CmguC/+06
wdYIuuIPNrtG5p7LZvuZH+dLqYu7pbv5qCQSoObSYTcX+eCk+MvgmPQgZp14xwo0
oVFIGCIt1+ejZDBiMB0GA1UdDgQWBBSsekAc30Q/zdIE/tvVDQKJL5oiCDAfBgNV
HSMEGDAWgBSsekAc30Q/zdIE/tvVDQKJL5oiCDAPBgNVHRMBAf8EBTADAQH/MA8G
A1UdEQQIMAaHBH8AAAEwCgYIKoZIzj0EAwIDSAAwRQIgebUrkyP56242EJB7nCV7
A+Ke/q0rNPya3fjQa9O5B+kCIQC1SfmdNaFcNJ4JINlus4FfrRnfKiADS2MIJR9f
99BN0A==
-----END CERTIFICATE-----
`;

const server = NodeHttp2.createSecureServer(
  { allowHTTP1: true, key: TEST_KEY, cert: TEST_CERT },
  (request, response) => response.end(request.httpVersion),
);
let origin = "";
const defaultCaCertificates = NodeTls.getCACertificates("default");
const defaultDispatcher = Undici.getGlobalDispatcher();
const defaultAttemptTimeout = NodeNet.getDefaultAutoSelectFamilyAttemptTimeout();

beforeAll(async () => {
  NodeTls.setDefaultCACertificates([...defaultCaCertificates, TEST_CERT]);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `https://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}/`;
});

afterEach(() => {
  Undici.setGlobalDispatcher(defaultDispatcher);
  NodeNet.setDefaultAutoSelectFamilyAttemptTimeout(defaultAttemptTimeout);
});

afterAll(async () => {
  NodeTls.setDefaultCACertificates(defaultCaCertificates);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const versionViaGlobalDispatcher = async () => (await Undici.request(origin)).body.text();

const versionViaBuiltinFetch = () =>
  HttpClient.get(origin).pipe(
    Effect.flatMap((response) => response.text),
    Effect.provide(FetchHttpClient.layer),
  );

describe("installHttp1FetchDispatcher", () => {
  it("makes the global dispatcher negotiate HTTP/1.1 and keeps the env proxy agent", async () => {
    Undici.setGlobalDispatcher(new Undici.Agent());
    expect(await versionViaGlobalDispatcher()).toBe("2.0");

    installHttp1FetchDispatcher();
    expect(await versionViaGlobalDispatcher()).toBe("1.1");

    Undici.setGlobalDispatcher(new Undici.EnvHttpProxyAgent());
    installHttp1FetchDispatcher();
    expect(Undici.getGlobalDispatcher()).toBeInstanceOf(Undici.EnvHttpProxyAgent);
  });

  // Only bundled undici 8 (Node 26+) offers fetch h2 and can prove dispatcher replacement.
  it.effect.runIf(builtinFetchUsesHttp2(process.versions.undici))(
    "moves the built-in fetch off HTTP/2",
    () =>
      Effect.gen(function* () {
        expect(yield* versionViaBuiltinFetch()).toBe("2.0");
        installHttp1FetchDispatcher();
        expect(yield* versionViaBuiltinFetch()).toBe("1.1");
      }),
  );
});

describe("trustSystemCertificates", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("preserves OpenSSL trust when only extra certificates are enumerable", () => {
    trustSystemCertificates({
      getCACertificates: (type) =>
        type === "system" ? [TEST_CERT] : [NodeTls.rootCertificates[0]!],
      setDefaultCACertificates: () => expect.unreachable("OpenSSL roots cannot be replaced"),
    });
  });

  it("skips an expired system CA", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2127, 0, 1) });
    try {
      trustSystemCertificates({
        getCACertificates: (type) => {
          if (type === "system") return [TEST_CERT];
          return type === "default" ? [NodeTls.rootCertificates[0]!] : [];
        },
        setDefaultCACertificates: () => expect.unreachable("The only new CA has expired"),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it.effect.each([
    { path: "Node TLS", fallback: false },
    { path: "the HTTP/1.1 proxy dispatcher", fallback: true },
  ])("trusts a system-only CA via $path", ({ fallback }) =>
    Effect.gen(function* () {
      const previous = NodeTls.getCACertificates("default");
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => NodeTls.setDefaultCACertificates(previous)),
      );
      NodeTls.setDefaultCACertificates(defaultCaCertificates);
      vi.stubEnv("no_proxy", "127.0.0.1");
      Undici.setGlobalDispatcher(new Undici.EnvHttpProxyAgent());
      expect(yield* Effect.flip(versionViaBuiltinFetch())).toMatchObject({
        reason: {
          _tag: "TransportError",
          cause: { cause: { code: "DEPTH_ZERO_SELF_SIGNED_CERT" } },
        },
      });
      trustSystemCertificates({
        getCACertificates: (type) =>
          type === "system" ? [TEST_CERT] : NodeTls.getCACertificates(type),
        setDefaultCACertificates: fallback ? undefined : NodeTls.setDefaultCACertificates,
      });
      const version = yield* versionViaBuiltinFetch();
      expect(Undici.getGlobalDispatcher()).toBeInstanceOf(Undici.EnvHttpProxyAgent);
      if (fallback) expect(version).toBe("1.1");
    }).pipe(Effect.scoped),
  );
});

describe("ignoreMacosTypeOfServiceEinval", () => {
  const errnoError = (code: string) =>
    Object.assign(new Error(`setTypeOfService ${code}`), { code, syscall: "setTypeOfService" });

  it("swallows only an Error with code EINVAL on macOS", () => {
    let error: unknown = errnoError("EINVAL");
    const prototype = {
      setTypeOfService(this: NodeNet.Socket, _typeOfService: number): NodeNet.Socket {
        throw error;
      },
    };
    ignoreMacosTypeOfServiceEinval("darwin", prototype);

    const socket = new NodeNet.Socket();
    expect(prototype.setTypeOfService.call(socket, 0)).toBe(socket);

    error = errnoError("EPERM");
    expect(() => prototype.setTypeOfService.call(socket, 0)).toThrow(error);

    error = { code: "EINVAL" };
    expect(() => prototype.setTypeOfService.call(socket, 0)).toThrow();
  });
});

const isOutboundHostRefused = Schema.is(OutboundHostRefusedError);

const egress = (overrides: Partial<Parameters<typeof allowedHostsFromSettings>[0]> = {}) => ({
  githubUrl: "https://github.com",
  bitbucketUrl: "",
  jiraUrl: "",
  ampUrl: "https://ampcode.com",
  npmRegistryUrl: "https://registry.npmjs.org",
  additionalHosts: [],
  ...overrides,
});

describe("egress allowlist", () => {
  it("treats only this machine's names and 127.0.0.0/8 as loopback", () => {
    for (const host of ["localhost", "LOCALHOST", "127.0.0.1", "127.8.9.10", "::1", "[::1]"]) {
      expect(isLoopbackHost(host), host).toBe(true);
    }
    for (const host of ["0.0.0.0", "128.0.0.1", "localhost.example.com", "10.0.0.1", "::2"]) {
      expect(isLoopbackHost(host), host).toBe(false);
    }
  });

  it("allows the hosts the egress settings name, with the API host a known site needs", () => {
    expect([...allowedHostsFromSettings(egress())].toSorted()).toEqual([
      "ampcode.app",
      "ampcode.com",
      "api.github.com",
      "github.com",
      "objects.githubusercontent.com",
      "registry.npmjs.org",
      "release-assets.githubusercontent.com",
      "storage.googleapis.com",
    ]);
    const org = allowedHostsFromSettings(
      egress({
        githubUrl: "https://GHE.Corp.Example/",
        bitbucketUrl: "bitbucket.corp.example:7990",
        jiraUrl: "https://jira.corp.example/jira",
        ampUrl: "",
        npmRegistryUrl: "",
        additionalHosts: ["huggingface.co", "not a url"],
      }),
    );
    expect([...org].toSorted()).toEqual([
      "bitbucket.corp.example",
      "ghe.corp.example",
      "huggingface.co",
      "jira.corp.example",
      "storage.googleapis.com",
    ]);
    expect(allowedHostsFromSettings(egress({ bitbucketUrl: "https://bitbucket.org" }))).toContain(
      "api.bitbucket.org",
    );
    const withMcp = allowedHostsFromSettings(egress(), {
      linear: {
        enabled: true,
        transport: {
          type: "http",
          url: "https://mcp.linear.app/mcp",
          headers: [],
          oauth: { clientId: "id", issuer: "https://auth.linear.app" },
        },
      },
      off: {
        enabled: false,
        transport: { type: "http", url: "https://off.example/mcp", headers: [] },
      },
    });
    expect(withMcp).toContain("mcp.linear.app");
    expect(withMcp).toContain("auth.linear.app");
    expect(withMcp).not.toContain("off.example");
  });

  it("allows the servers the user pointed an integration at", () => {
    const settings = {
      ...DEFAULT_SERVER_SETTINGS,
      sourceControlHosts: {
        "bitbucket-data-center": { serverUrl: "https://git.corp.example:7990/bitbucket" },
        github: { enableGitHubEnterprise: true, githubEnterpriseHost: "acme.ghe.com" },
      },
      textGenerators: {
        [ProviderInstanceId.make("local")]: {
          kind: "openaiCompatible" as const,
          baseUrl: "https://llm.corp.example/v1",
          apiKey: "",
          enabled: true,
        },
        [ProviderInstanceId.make("off")]: {
          kind: "anthropic" as const,
          baseUrl: "https://off.example",
          apiKey: "",
          enabled: false,
        },
      },
    };
    const allowed = allowedHostsFromSettings(
      egress({ githubUrl: "", ampUrl: "", npmRegistryUrl: "" }),
      {},
      userServerUrls(settings, "https://env-bitbucket.corp.example"),
    );
    expect([...allowed].toSorted()).toEqual([
      "acme.ghe.com",
      "api.acme.ghe.com",
      "env-bitbucket.corp.example",
      "git.corp.example",
      "llm.corp.example",
      "storage.googleapis.com",
    ]);
  });

  it("refuses every host outside the list and always allows loopback", () => {
    const allowed = allowedHostsFromSettings(egress({ githubUrl: "", ampUrl: "" }));
    expect(isHostAllowed("registry.npmjs.org.", allowed)).toBe(true);
    expect(isHostAllowed("127.0.0.1", allowed)).toBe(true);
    expect(isHostAllowed("github.com", allowed)).toBe(false);
    expect(isHostAllowed("registry.npmjs.org.evil.example", allowed)).toBe(false);
  });

  it("allows Amp's domains and their subdomains only while Amp is allowed", () => {
    const amp = allowedHostsFromSettings(egress());
    for (const host of ["ampcode.com", "static.ampcode.com", "ampcode.app", "a.b.ampcode.app"]) {
      expect(isHostAllowed(host, amp), host).toBe(true);
    }
    for (const host of ["ampcode.com.evil.example", "evilampcode.com", "notampcode.app"]) {
      expect(isHostAllowed(host, amp), host).toBe(false);
    }
    const off = allowedHostsFromSettings(egress({ ampUrl: "" }));
    for (const host of ["ampcode.com", "static.ampcode.com", "ampcode.app", "a.b.ampcode.app"]) {
      expect(isHostAllowed(host, off), host).toBe(false);
    }
  });

  const refusedHost = (error: unknown): string | undefined => {
    const cause = error instanceof Error ? error.cause : undefined;
    return isOutboundHostRefused(cause) ? cause.host : undefined;
  };

  it("fails a request to an unlisted host with an error that names it", async () => {
    const mock = new Undici.MockAgent();
    mock.disableNetConnect();
    mock.get("https://api.github.com").intercept({ path: "/" }).reply(200, "listed");
    const dispatcher = makeAllowlistDispatcher(mock, () => allowedHostsFromSettings(egress()));
    try {
      const listed = await Undici.fetch("https://api.github.com/", { dispatcher });
      expect(await listed.text()).toBe("listed");

      const refused = await Undici.fetch("https://telemetry.example/v1", { dispatcher }).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(refusedHost(refused)).toBe("telemetry.example");
      expect(String((refused as Error).cause)).toContain("telemetry.example");
    } finally {
      await mock.close();
    }
  });

  it("checks every redirect hop, and picks up allowlist changes without reinstalling", async () => {
    const redirector = NodeHttp.createServer((_request, response) => {
      response.writeHead(302, { location: "https://elsewhere.example/" });
      response.end();
    });
    await new Promise<void>((resolve) => redirector.listen(0, "127.0.0.1", resolve));
    const port = (redirector.address() as NodeNet.AddressInfo).port;
    Undici.setGlobalDispatcher(new Undici.Agent());
    setAllowedOutboundHosts(new Set());
    installOutboundAllowlist();
    const installed = Undici.getGlobalDispatcher();
    installOutboundAllowlist();
    try {
      expect(Undici.getGlobalDispatcher()).toBe(installed);
      const redirected = await Undici.fetch(`http://127.0.0.1:${port}/`).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(refusedHost(redirected)).toBe("elsewhere.example");

      setAllowedOutboundHosts(new Set(["elsewhere.example"]));
      const refused = await Undici.fetch("https://github.com/").then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(refusedHost(refused)).toBe("github.com");
    } finally {
      setAllowedOutboundHosts(allowedHostsFromSettings(egress()));
      await new Promise<void>((resolve) => redirector.close(() => resolve()));
    }
  });
});
