import * as SourceControlHost from "@t3tools/source-control-core/server/SourceControlHost";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as GitHubClient from "../shared/definition.ts";
import { defaultGitHubHost, gitHubApiUrls, normalizeGitHubHost } from "../shared/gitHubHost.ts";
import * as GitHubRest from "./GitHubRest.ts";

/** The enterprise host the server's settings enable, or null. An unreadable setting reads as off. */
export const readEnterpriseHost = (
  sourceControlHost: SourceControlHost.SourceControlHost["Service"],
): Effect.Effect<string | null> =>
  sourceControlHost.settings.get.pipe(
    Effect.map((settings) =>
      GitHubClient.gitHubEnterpriseHostFromSettings(
        settings.sourceControlHosts[GitHubClient.definition.kind],
      ),
    ),
    Effect.orElseSucceed(() => null),
  );

/** The host to use when nothing names one. */
export const readDefaultHost = (
  sourceControlHost: SourceControlHost.SourceControlHost["Service"],
  ghHost: string | undefined,
): Effect.Effect<string> =>
  readEnterpriseHost(sourceControlHost).pipe(
    Effect.map((enterpriseHost) => defaultGitHubHost({ enterpriseHost, ghHost })),
  );

export class GitHubEnterpriseHostInvalidError extends Schema.TaggedError<GitHubEnterpriseHostInvalidError>()(
  "GitHubEnterpriseHostInvalidError",
  { host: Schema.String },
) {
  override get message(): string {
    return `"${this.host}" is not a hostname. Enter one like github.example.com or acme.ghe.com.`;
  }
}

export interface GitHubEnterpriseConnection {
  readonly host: string;
  readonly apiUrl: string;
  /** GitHub Enterprise Server's version; null on github.com and `*.ghe.com`, which report none. */
  readonly version: string | null;
}

const decodeMeta = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ installed_version: Schema.optional(Schema.String) })),
);

/**
 * Reads `/meta` on a host with the credential its requests would use. A failure is the request's
 * own error, so its message says what to fix. Built like the driver's other readers: the
 * returned function carries the shared `GitHubRest`, so callers need no layer of their own.
 */
export const makeTestConnection = Effect.gen(function* () {
  const api = yield* GitHubRest.GitHubRest;
  return Effect.fn("GitHubEnterprise.testConnection")(function* (rawHost: string) {
    const host = normalizeGitHubHost(rawHost);
    if (host === null) return yield* new GitHubEnterpriseHostInvalidError({ host: rawHost });
    const response = yield* api.rest({ host, operation: "testEnterpriseConnection", path: "meta" });
    const version =
      Option.getOrUndefined(decodeMeta(response.body))?.installed_version ??
      response.headers["x-github-enterprise-version"] ??
      null;
    return { host, apiUrl: gitHubApiUrls(host).rest, version } satisfies GitHubEnterpriseConnection;
  });
});
