import type { SourceControlConnectionTestResult } from "@t3tools/contracts/sourceControl";
import type { SourceControlRepositoryCloneUrls } from "@t3tools/contracts/sourceControl";
import {
  SourceControlProviderKind,
  SourceControlProviderError,
  type ChangeRequest,
} from "@t3tools/contracts/sourceControl";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as BitbucketApi from "./BitbucketApi.ts";
import * as BitbucketDataCenterApi from "./BitbucketDataCenterApi.ts";
import type { BitbucketPullRequestApiError } from "./BitbucketPullRequestApi.ts";
import type { NormalizedBitbucketPullRequestRecord } from "./bitbucketPullRequests.ts";
import * as SourceControlProvider from "@t3tools/source-control-core/server/SourceControlProvider";
import type { SourceControlApiDiscoverySpec } from "@t3tools/source-control-core/server/discovery";
import { parseGitRemoteHost } from "@t3tools/source-control-core/shared/definition";
import { type RepositoryIdentity } from "@t3tools/contracts/environment";
import { SourceControlProviderKind as Kind } from "@t3tools/contracts/sourceControl";

const isRepositoryLocatorError = Schema.is(BitbucketApi.BitbucketRepositoryLocatorError);

/** A repository named some other way is the user's to fix; Data Center says what it refused. */
const repositoryDetail = (error: BitbucketPullRequestApiError, fallback: string) =>
  isRepositoryLocatorError(error)
    ? error.detail
    : error._tag === "BitbucketResponseError" && error.userFacingDetail !== undefined
      ? error.userFacingDetail
      : error._tag === "BitbucketDataCenterNotConfiguredError" ||
          error._tag === "BitbucketDataCenterUnsupportedError"
        ? error.detail
        : fallback;

const DATA_CENTER_CLONE_PATH = /^(?:.*\/)?scm\/([^/]+\/[^/]+?)(?:\.git)?\/?$/u;

function toChangeRequest(summary: NormalizedBitbucketPullRequestRecord): ChangeRequest {
  return {
    provider: SourceControlProviderKind.make("bitbucket"),
    number: summary.number,
    title: summary.title,
    url: summary.url,
    baseRefName: summary.baseRefName,
    headRefName: summary.headRefName,
    ...(summary.headSha !== undefined ? { headSha: summary.headSha } : {}),
    state: summary.state,
    ...(summary.isDraft === true ? { isDraft: true } : {}),
    updatedAt: summary.updatedAt ?? Option.none(),
    ...(summary.isCrossRepository !== undefined
      ? { isCrossRepository: summary.isCrossRepository }
      : {}),
    ...(summary.headRepositoryNameWithOwner !== undefined
      ? { headRepositoryNameWithOwner: summary.headRepositoryNameWithOwner }
      : {}),
    ...(summary.headRepositoryOwnerLogin !== undefined
      ? { headRepositoryOwnerLogin: summary.headRepositoryOwnerLogin }
      : {}),
  };
}

export const make = Effect.gen(function* () {
  const bitbucket = yield* BitbucketApi.BitbucketApi;
  const dataCenter = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;

  /** Data Center serves a call when the remote, host, or checkout it names is on its server. */
  const onDataCenter = (input: {
    readonly cwd: string;
    readonly context?: SourceControlProvider.SourceControlProviderContext | undefined;
    readonly host?: string | undefined;
  }): Effect.Effect<boolean> => {
    if (input.host !== undefined) return dataCenter.servesHost(input.host);
    if (input.context !== undefined) {
      const hostname =
        parseGitRemoteHost(input.context.remoteUrl)?.hostname ??
        URL.parse(input.context.provider.baseUrl)?.hostname;
      return hostname === undefined ? Effect.succeed(false) : dataCenter.servesHost(hostname);
    }
    return dataCenter.claimsCheckout(input.cwd);
  };

  const route = <A, E1, E2>(
    input: Parameters<typeof onDataCenter>[0],
    viaDataCenter: () => Effect.Effect<A, E1>,
    viaCloud: () => Effect.Effect<A, E2>,
  ): Effect.Effect<A, E1 | E2> =>
    onDataCenter(input).pipe(
      Effect.flatMap((serves): Effect.Effect<A, E1 | E2> =>
        serves ? viaDataCenter() : viaCloud(),
      ),
    );

  return SourceControlProvider.SourceControlProvider.of({
    kind: SourceControlProviderKind.make("bitbucket"),
    repositoryNameFromRemoteUrl: (url) => {
      const path = SourceControlProvider.repositoryPathFromRemoteUrl(url);
      return path === null ? null : (DATA_CENTER_CLONE_PATH.exec(path)?.[1] ?? null);
    },
    // A Data Center whose hostname does not say "bitbucket" is known only from settings.
    refineRepositoryIdentity: Effect.fn("BitbucketSourceControlProvider.refineRepositoryIdentity")(
      function* ({ identity }) {
        if (identity.provider !== undefined && identity.provider !== "unknown") return identity;
        const claimed = yield* dataCenter.claimsRemote(identity.locator.remoteUrl);
        return claimed === null
          ? identity
          : ({ ...identity, provider: Kind.make("bitbucket") } satisfies RepositoryIdentity);
      },
    ),
    listChangeRequests: Effect.fn("BitbucketSourceControlProvider.listChangeRequests")(
      function (input) {
        const source = SourceControlProvider.sourceControlRefFromInput(input);
        const request = {
          cwd: input.cwd,
          ...(input.context ? { context: input.context } : {}),
          headSelector: input.headSelector,
          ...(source ? { source } : {}),
          state: input.state,
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
        };
        return route(
          input,
          () => dataCenter.listBranchPullRequests(request),
          () => bitbucket.listPullRequests(request),
        ).pipe(
          Effect.map((items) => items.map(toChangeRequest)),
          Effect.mapError(
            (error) =>
              new SourceControlProviderError({
                provider: SourceControlProviderKind.make("bitbucket"),
                operation: "listChangeRequests",
                cwd: input.cwd,
                reference: SourceControlProvider.transportSafeSourceControlErrorValue(
                  input.headSelector,
                ),
                detail: repositoryDetail(error, "Failed to list change requests."),
                cause: error,
              }),
          ),
        );
      },
    ),
    getChangeRequest: Effect.fn("BitbucketSourceControlProvider.getChangeRequest")(
      function (input) {
        return route(
          input,
          () => dataCenter.getPullRequestRecord(input),
          () => bitbucket.getPullRequest(input),
        ).pipe(
          Effect.map(toChangeRequest),
          Effect.mapError(
            (error) =>
              new SourceControlProviderError({
                provider: SourceControlProviderKind.make("bitbucket"),
                operation: "getChangeRequest",
                cwd: input.cwd,
                reference: SourceControlProvider.transportSafeSourceControlErrorValue(
                  input.reference,
                ),
                detail: repositoryDetail(error, "Failed to get change request."),
                cause: error,
              }),
          ),
        );
      },
    ),
    createChangeRequest: Effect.fn("BitbucketSourceControlProvider.createChangeRequest")(
      function (input) {
        const source = SourceControlProvider.sourceControlRefFromInput(input);
        const request = {
          cwd: input.cwd,
          ...(input.context ? { context: input.context } : {}),
          baseBranch: input.baseRefName,
          headSelector: input.headSelector,
          ...(source ? { source } : {}),
          ...(input.target ? { target: input.target } : {}),
          title: input.title,
          bodyFile: input.bodyFile,
        };
        return route(
          input,
          () => dataCenter.createPullRequest(request),
          () => bitbucket.createPullRequest(request),
        ).pipe(
          Effect.mapError(
            (error) =>
              new SourceControlProviderError({
                provider: SourceControlProviderKind.make("bitbucket"),
                operation: "createChangeRequest",
                cwd: input.cwd,
                reference: SourceControlProvider.transportSafeSourceControlErrorValue(
                  input.headSelector,
                ),
                detail: repositoryDetail(error, "Failed to create change request."),
                cause: error,
              }),
          ),
        );
      },
    ),
    getRepositoryCloneUrls: Effect.fn("BitbucketSourceControlProvider.getRepositoryCloneUrls")(
      function (input) {
        return route(
          input,
          () => dataCenter.getRepositoryCloneUrls(input),
          () => bitbucket.getRepositoryCloneUrls(input),
        ).pipe(
          Effect.mapError(
            (error) =>
              new SourceControlProviderError({
                provider: SourceControlProviderKind.make("bitbucket"),
                operation: "getRepositoryCloneUrls",
                cwd: input.cwd,
                repository: SourceControlProvider.transportSafeSourceControlErrorValue(
                  input.repository,
                ),
                detail: repositoryDetail(error, "Failed to get repository clone URLs."),
                cause: error,
              }),
          ),
        );
      },
    ),
    createRepository: Effect.fn("BitbucketSourceControlProvider.createRepository")(
      function (input) {
        // A configured Data Center is where new repositories go; Cloud otherwise.
        return dataCenter.server.pipe(
          Effect.flatMap(
            (
              server,
            ): Effect.Effect<SourceControlRepositoryCloneUrls, BitbucketPullRequestApiError> =>
              server === null
                ? bitbucket.createRepository(input)
                : dataCenter.createRepository(input),
          ),
          Effect.mapError(
            (error) =>
              new SourceControlProviderError({
                provider: SourceControlProviderKind.make("bitbucket"),
                operation: "createRepository",
                cwd: input.cwd,
                repository: SourceControlProvider.transportSafeSourceControlErrorValue(
                  input.repository,
                ),
                detail: repositoryDetail(error, "Failed to create repository."),
                cause: error,
              }),
          ),
        );
      },
    ),
    getDefaultBranch: Effect.fn("BitbucketSourceControlProvider.getDefaultBranch")(
      function (input) {
        const request = { cwd: input.cwd, ...(input.context ? { context: input.context } : {}) };
        return route(
          input,
          () => dataCenter.getDefaultBranch(request),
          () => bitbucket.getDefaultBranch(request),
        ).pipe(
          Effect.mapError(
            (error) =>
              new SourceControlProviderError({
                provider: SourceControlProviderKind.make("bitbucket"),
                operation: "getDefaultBranch",
                cwd: input.cwd,
                detail: repositoryDetail(error, "Failed to get default branch."),
                cause: error,
              }),
          ),
        );
      },
    ),
    checkoutChangeRequest: Effect.fn("BitbucketSourceControlProvider.checkoutChangeRequest")(
      function (input) {
        const request = {
          cwd: input.cwd,
          ...(input.context ? { context: input.context } : {}),
          reference: input.reference,
          ...(input.force !== undefined ? { force: input.force } : {}),
        };
        return route(
          input,
          () => dataCenter.checkoutPullRequest(request),
          () => bitbucket.checkoutPullRequest(request),
        ).pipe(
          Effect.mapError(
            (error) =>
              new SourceControlProviderError({
                provider: SourceControlProviderKind.make("bitbucket"),
                operation: "checkoutChangeRequest",
                cwd: input.cwd,
                reference: SourceControlProvider.transportSafeSourceControlErrorValue(
                  input.reference,
                ),
                detail: repositoryDetail(error, "Failed to check out change request."),
                cause: error,
              }),
          ),
        );
      },
    ),
  });
});

export const makeDiscovery = Effect.gen(function* () {
  const bitbucket = yield* BitbucketApi.BitbucketApi;
  const dataCenter = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;

  return {
    type: "api",
    kind: SourceControlProviderKind.make("bitbucket"),
    label: "Bitbucket",
    installHint:
      "Add a Bitbucket Data Center URL and token, or a Bitbucket Cloud token, in Settings → Source control & issues.",
    // Data Center, when configured, is the Bitbucket this server works with.
    probeAuth: dataCenter.server.pipe(
      Effect.flatMap((server) => (server === null ? bitbucket.probeAuth : dataCenter.probeAuth)),
    ),
    refineUnknownRemote: ({ context }) => dataCenter.claimsRemote(context.remoteUrl),
  } satisfies SourceControlApiDiscoverySpec;
});

/** Data Center's version and the token's user, or the exact reason the server gave none. */
export const makeConnectionTest = Effect.gen(function* () {
  const dataCenter = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;
  return dataCenter.testConnection.pipe(
    Effect.map((connection): SourceControlConnectionTestResult => ({
      _tag: "connected",
      ...connection,
    })),
    Effect.catch((error) =>
      Effect.succeed<SourceControlConnectionTestResult>({
        _tag: "failed",
        detail: repositoryDetail(
          error,
          error._tag === "BitbucketResponseError"
            ? error.detail
            : error._tag === "SettingsSecretUnresolvedError"
              ? error.message
              : error._tag === "BitbucketViewerUnavailableError"
                ? "Bitbucket Data Center answered without naming a user, so it did not accept the token."
                : error.detail,
        ),
      }),
    ),
  );
});
