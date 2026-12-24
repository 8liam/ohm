import {
  type PullRequestComment,
  type PullRequestReviewPosition,
  type PullRequestReviewThread,
} from "@t3tools/contracts/pullRequest";
import { requireSettingsSecretLiteral } from "@t3tools/contracts/settingsSecretValue";
import {
  SourceControlProviderKind,
  type SourceControlProviderAuth,
  type SourceControlProviderInfo,
  type SourceControlRepositoryCloneUrls,
} from "@t3tools/contracts/sourceControl";
import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import { sanitizeBranchFragment } from "@t3tools/shared/git";
import { isSshRemoteUrl } from "@t3tools/shared/sourceControl";
import { parseDiffFileRevisions } from "@t3tools/source-control-core/server/diffFileRevisions";
import { isCommitSha } from "@t3tools/source-control-core/server/pullRequestUtils";
import * as SourceControlHost from "@t3tools/source-control-core/server/SourceControlHost";
import * as SourceControlProvider from "@t3tools/source-control-core/server/SourceControlProvider";
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import {
  parseGitRemoteHost,
  readSourceControlHostSettings,
} from "@t3tools/source-control-core/shared/definition";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Semaphore from "effect/Semaphore";

import {
  BITBUCKET_DATA_CENTER_SERVER_URL_ERRORS,
  bitbucketDataCenterRepositoryFromPath,
  parseBitbucketDataCenterChangeRequestUrl,
  parseBitbucketDataCenterServerUrl,
  type BitbucketDataCenterRepository,
  type BitbucketDataCenterServer,
} from "../shared/dataCenter.ts";
import { definition, settings as settingsSchema } from "../shared/definition.ts";
import * as BitbucketApi from "./BitbucketApi.ts";
import {
  BitbucketDataCenterNotConfiguredError,
  BitbucketDataCenterUnsupportedError,
} from "./bitbucketDataCenterErrors.ts";
import {
  conversationFromActivities,
  dataCenterCloneUrls,
  dataCenterErrorMessage,
  dataCenterMergeability,
  dataCenterRepositoryName,
  decodeDataCenterActivitiesJson,
  decodeDataCenterApplicationPropertiesJson,
  decodeDataCenterBranchJson,
  decodeDataCenterBuildStatusesJson,
  decodeDataCenterCommitsJson,
  decodeDataCenterMergeStatusJson,
  decodeDataCenterPullRequestJson,
  decodeDataCenterPullRequestPageJson,
  decodeDataCenterRepositoryJson,
  decodeDataCenterUserJson,
  decodeDataCenterUsersJson,
  decodeDataCenterVersionedJson,
  diffStatFromPatch,
  toDataCenterPullRequest,
  type BitbucketDataCenterActivity,
  type BitbucketDataCenterPage,
  type BitbucketDataCenterRawPullRequest,
} from "./bitbucketDataCenterJson.ts";
import type { BitbucketPullRequest } from "./bitbucketPullRequestJson.ts";
import {
  BitbucketPullRequestApi,
  BitbucketPullRequestReadError,
  BitbucketViewerUnavailableError,
  type BitbucketPullRequestApiError,
} from "./BitbucketPullRequestApi.ts";
import type { NormalizedBitbucketPullRequestRecord } from "./bitbucketPullRequests.ts";

const REST_API = "/rest/api/1.0";
const BUILD_STATUS_API = "/rest/build-status/1.0";
const REQUEST_TIMEOUT = "30 seconds";
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const PAGE_SIZE = 50;
const MAX_PAGES = 10;
const REVIEWER_CANDIDATE_LIMIT = 25;
const CONCURRENCY = 4;
/** A token is sent as a header; anything else could throw an error that quotes it. */
const HEADER_SAFE = /^[\x21-\x7e]+$/u;
const KIND = SourceControlProviderKind.make("bitbucket");
const DATA_CENTER_NAME = "Bitbucket Data Center";
const NO_PIPELINES =
  "Bitbucket Data Center has no Pipelines, only statuses from an external build server. Open the check's link instead.";

const DataCenterEnvConfig = Config.all({
  serverUrl: Config.String("ENCLAVE_BITBUCKET_SERVER_URL").pipe(Config.option),
  token: Config.Redacted("ENCLAVE_BITBUCKET_SERVER_TOKEN").pipe(Config.option),
});

const MERGE_STRATEGIES = {
  "fast-forward": "ff-only",
  merge: "no-ff",
  squash: "squash",
  rebase: "rebase-no-ff",
} as const;

/** What a successful connection test read from the server. */
export interface BitbucketDataCenterConnection {
  readonly serverUrl: string;
  readonly version: string;
  readonly serverName: string | null;
  readonly account: string;
}

type DataCenterApiError = BitbucketPullRequestApiError;

interface Target {
  readonly server: BitbucketDataCenterServer;
  readonly token: string;
}

interface Response {
  readonly body: string;
  readonly truncated: boolean;
  readonly username: string | null;
}

export class BitbucketDataCenterApi extends Context.Service<
  BitbucketDataCenterApi,
  {
    /** The configured server without reading its token, or null when none is. */
    readonly server: Effect.Effect<BitbucketDataCenterServer | null>;
    readonly servesHost: (host: string) => Effect.Effect<boolean>;
    readonly claimsRemote: (remoteUrl: string) => Effect.Effect<SourceControlProviderInfo | null>;
    /** Whether a remote of the checkout at `cwd` is on the configured server. */
    readonly claimsCheckout: (cwd: string) => Effect.Effect<boolean>;
    readonly probeAuth: Effect.Effect<SourceControlProviderAuth>;
    readonly testConnection: Effect.Effect<BitbucketDataCenterConnection, DataCenterApiError>;
    readonly listBranchPullRequests: (input: {
      readonly cwd: string;
      readonly context?: SourceControlProvider.SourceControlProviderContext;
      readonly headSelector: string;
      readonly source?: SourceControlProvider.SourceControlRefSelector;
      readonly state: "open" | "closed" | "merged" | "all";
      readonly limit?: number;
    }) => Effect.Effect<ReadonlyArray<NormalizedBitbucketPullRequestRecord>, DataCenterApiError>;
    readonly getPullRequestRecord: (input: {
      readonly cwd: string;
      readonly context?: SourceControlProvider.SourceControlProviderContext;
      readonly reference: string;
    }) => Effect.Effect<NormalizedBitbucketPullRequestRecord, DataCenterApiError>;
    readonly getRepositoryCloneUrls: (input: {
      readonly cwd: string;
      readonly context?: SourceControlProvider.SourceControlProviderContext;
      readonly repository: string;
    }) => Effect.Effect<SourceControlRepositoryCloneUrls, DataCenterApiError>;
    readonly createRepository: (input: {
      readonly repository: string;
      readonly visibility: "public" | "private";
    }) => Effect.Effect<SourceControlRepositoryCloneUrls, DataCenterApiError>;
    readonly createPullRequest: (input: {
      readonly cwd: string;
      readonly context?: SourceControlProvider.SourceControlProviderContext;
      readonly baseBranch: string;
      readonly headSelector: string;
      readonly source?: SourceControlProvider.SourceControlRefSelector;
      readonly target?: SourceControlProvider.SourceControlRefSelector;
      readonly title: string;
      readonly bodyFile: string;
    }) => Effect.Effect<void, DataCenterApiError>;
    readonly getDefaultBranch: (input: {
      readonly cwd: string;
      readonly context?: SourceControlProvider.SourceControlProviderContext;
    }) => Effect.Effect<string | null, DataCenterApiError>;
    readonly checkoutPullRequest: (input: {
      readonly cwd: string;
      readonly context?: SourceControlProvider.SourceControlProviderContext;
      readonly reference: string;
      readonly force?: boolean;
    }) => Effect.Effect<void, DataCenterApiError>;
  }
>()("@t3tools/source-control-bitbucket/server/BitbucketDataCenterApi") {}

function repositoryPath(repository: BitbucketDataCenterRepository): string {
  return `${REST_API}/projects/${encodeURIComponent(repository.projectKey)}/repos/${encodeURIComponent(repository.slug)}`;
}

function remotePath(remoteUrl: string): string | null {
  const trimmed = remoteUrl.trim();
  const scp = /^[^/\\:\s]+@[^@:/]+:(.+)$/u.exec(trimmed);
  if (scp?.[1]) return scp[1];
  return URL.parse(trimmed)?.pathname ?? null;
}

function stateParam(state: "open" | "closed" | "merged" | "all"): string {
  switch (state) {
    case "open":
      return "OPEN";
    case "closed":
      return "DECLINED";
    case "merged":
      return "MERGED";
    case "all":
      return "ALL";
  }
}

function toRecord(raw: BitbucketDataCenterRawPullRequest): NormalizedBitbucketPullRequestRecord {
  const pullRequest = toDataCenterPullRequest(raw);
  const head = dataCenterRepositoryName(raw.fromRef.repository);
  return {
    number: pullRequest.number,
    title: pullRequest.title,
    url: pullRequest.url,
    baseRefName: pullRequest.baseBranch,
    headRefName: pullRequest.headBranch,
    ...(pullRequest.headSha === null ? {} : { headSha: pullRequest.headSha }),
    state: pullRequest.state,
    isDraft: pullRequest.isDraft,
    updatedAt: DateTime.make(raw.updatedDate),
    isCrossRepository: head !== dataCenterRepositoryName(raw.toRef.repository),
    headRepositoryNameWithOwner: head,
    headRepositoryOwnerLogin: raw.fromRef.repository.project.key,
  };
}

function anchorOf(path: string, oldPath: string | undefined, position: PullRequestReviewPosition) {
  const base = {
    path,
    ...(oldPath === undefined ? {} : { srcPath: oldPath }),
    diffType: "EFFECTIVE",
  };
  switch (position.kind) {
    case "added":
      return { ...base, line: position.newLine, lineType: "ADDED", fileType: "TO" };
    case "deleted":
      return { ...base, line: position.oldLine, lineType: "REMOVED", fileType: "FROM" };
    case "context":
      return position.side === "left"
        ? { ...base, line: position.oldLine, lineType: "CONTEXT", fileType: "FROM" }
        : { ...base, line: position.newLine, lineType: "CONTEXT", fileType: "TO" };
  }
}

/** @public */
export const make = Effect.gen(function* () {
  const env = yield* DataCenterEnvConfig;
  const host = yield* SourceControlHost.SourceControlHost;
  const git = host.git;
  const httpClient = yield* HttpClient.HttpClient;
  const fileSystem = yield* FileSystem.FileSystem;
  const limits = yield* SourceControlRateLimit.SourceControlRateLimit;
  const slots = yield* Semaphore.make(CONCURRENCY);

  const envServerUrl = Option.getOrElse(env.serverUrl, () => "");
  const envToken = Option.getOrElse(Option.map(env.token, Redacted.value), () => "");

  const serverFrom = (configured: string): BitbucketDataCenterServer | null => {
    const parsed = parseBitbucketDataCenterServerUrl(configured || envServerUrl);
    return parsed?.ok === true ? parsed.server : null;
  };

  const readSettings = (withSecrets: boolean) =>
    (withSecrets ? host.settings.getWithSecrets(definition.kind) : host.settings.get).pipe(
      Effect.map((saved) => ({
        bitbucket: readSourceControlHostSettings(
          settingsSchema,
          saved.sourceControlHosts[definition.kind],
        ),
        secretProviders: saved.secretProviders,
      })),
      Effect.catch((error) =>
        // No cause: a settings decode error can quote a hand-edited token.
        Effect.logWarning("failed to read Bitbucket Data Center settings", {
          operation: error.operation,
        }).pipe(
          Effect.as({
            bitbucket: readSourceControlHostSettings(settingsSchema, {}),
            secretProviders: {},
          }),
        ),
      ),
    );

  const server = readSettings(false).pipe(
    Effect.map(({ bitbucket }) => serverFrom(bitbucket.bitbucketServerUrl)),
  );

  const target: Effect.Effect<Target, DataCenterApiError> = Effect.gen(function* () {
    const { bitbucket, secretProviders } = yield* readSettings(true);
    const parsed = parseBitbucketDataCenterServerUrl(bitbucket.bitbucketServerUrl || envServerUrl);
    if (parsed?.ok === false) {
      return yield* new BitbucketDataCenterNotConfiguredError({
        problem: BITBUCKET_DATA_CENTER_SERVER_URL_ERRORS[parsed.reason],
      });
    }
    if (parsed === null) return yield* new BitbucketDataCenterNotConfiguredError({});
    const configured = parsed.server;
    const saved = yield* requireSettingsSecretLiteral(
      bitbucket.bitbucketServerToken,
      secretProviders,
    );
    const token = HEADER_SAFE.test(saved) ? saved : HEADER_SAFE.test(envToken) ? envToken : "";
    if (token.length === 0) {
      return yield* new BitbucketDataCenterNotConfiguredError({
        problem:
          "Add a Bitbucket Data Center HTTP access token in Settings → Source control & issues.",
      });
    }
    return { server: configured, token };
  });

  const servesHost = (hostname: string) =>
    server.pipe(
      Effect.map(
        (configured) =>
          configured !== null &&
          (hostname.toLowerCase() === configured.hostname ||
            hostname.toLowerCase() === configured.host),
      ),
    );

  const claimsRemote = (remoteUrl: string) =>
    server.pipe(
      Effect.map((configured): SourceControlProviderInfo | null => {
        const remote = parseGitRemoteHost(remoteUrl);
        return configured !== null && remote?.hostname === configured.hostname
          ? { kind: KIND, name: DATA_CENTER_NAME, baseUrl: configured.url }
          : null;
      }),
    );

  const throttled = Effect.fn("BitbucketDataCenterApi.throttled")(
    function* <A>(
      serverHost: string,
      method: string,
      effect: Effect.Effect<A, DataCenterApiError>,
    ) {
      const key = { provider: KIND, host: serverHost };
      const interactive = yield* SourceControlRateLimit.Interactive;
      const lease = yield* limits.check(
        key,
        interactive || method !== "GET" ? { allowPaused: true } : undefined,
      );
      return yield* effect.pipe(
        Effect.tap(() => limits.recordSuccess({ ...key, lease })),
        Effect.tapError((error) =>
          error._tag === "BitbucketResponseError" && error.status === 429
            ? limits.recordRateLimit({ ...key, lease, retryAt: error.retryAt })
            : Effect.void,
        ),
      );
    },
    (effect) => slots.withPermit(effect),
  );

  const call = Effect.fn("BitbucketDataCenterApi.call")(function* (input: {
    readonly method: "GET" | "POST" | "PUT" | "DELETE";
    readonly path: string;
    readonly query?: Readonly<Record<string, string | ReadonlyArray<string>>>;
    readonly body?: unknown;
    readonly maxBytes?: number;
    /** The `.diff` endpoint answers 406 to `application/json`. */
    readonly accept?: "text/plain";
    /** For a probe of a token not yet saved. */
    readonly target?: Target;
  }): Effect.fn.Return<Response, DataCenterApiError> {
    const resolved = input.target ?? (yield* target);
    const url = `${resolved.server.url}${input.path}`;
    const base = HttpClientRequest.make(input.method)(
      url,
      input.query === undefined ? {} : { urlParams: input.query },
    ).pipe(
      HttpClientRequest.bearerToken(resolved.token),
      input.accept === undefined
        ? HttpClientRequest.acceptJson
        : HttpClientRequest.accept(input.accept),
    );
    const request =
      input.body === undefined ? base : base.pipe(HttpClientRequest.bodyJsonUnsafe(input.body));
    return yield* throttled(
      resolved.server.host,
      input.method,
      httpClient.execute(request).pipe(
        Effect.mapError(
          (cause): DataCenterApiError =>
            new BitbucketApi.BitbucketRequestError({ operation: "request", cause }),
        ),
        Effect.flatMap((response) =>
          collectUint8StreamText({
            stream: response.stream,
            maxBytes: input.maxBytes ?? MAX_RESPONSE_BYTES,
          }).pipe(
            Effect.mapError(
              (cause): DataCenterApiError =>
                new BitbucketApi.BitbucketResponseBodyReadError({
                  operation: "request",
                  status: response.status,
                  cause,
                }),
            ),
            Effect.flatMap((collected) =>
              Effect.gen(function* () {
                if (response.status >= 200 && response.status < 300) {
                  return {
                    body: collected.text,
                    truncated: collected.truncated,
                    username: response.headers["x-ausername"] ?? null,
                  };
                }
                const now = yield* Clock.currentTimeMillis;
                const message = dataCenterErrorMessage(collected.text);
                return yield* new BitbucketApi.BitbucketResponseError({
                  operation: "request",
                  status: response.status,
                  responseBodyLength: collected.text.length,
                  retryAt: SourceControlRateLimit.retryAtFromHeader(
                    response.headers["retry-after"],
                    now,
                  ),
                  ...(message === null ? {} : { userFacingDetail: message }),
                });
              }),
            ),
          ),
        ),
        Effect.timeout(REQUEST_TIMEOUT),
        Effect.catchTags({
          TimeoutError: (cause) =>
            Effect.fail(new BitbucketApi.BitbucketRequestError({ operation: "request", cause })),
        }),
      ),
    );
  });

  const read = <A>(
    operation: string,
    response: Effect.Effect<Response, DataCenterApiError>,
    decode: (body: string) => Result.Result<A, unknown>,
  ): Effect.Effect<A, DataCenterApiError> =>
    response.pipe(
      Effect.flatMap((value) => {
        const decoded = decode(value.body);
        return Result.isSuccess(decoded)
          ? Effect.succeed(decoded.success)
          : Effect.fail(new BitbucketPullRequestReadError({ operation, cause: decoded.failure }));
      }),
    );

  const pages = <A>(input: {
    readonly operation: string;
    readonly path: string;
    readonly query?: Readonly<Record<string, string | ReadonlyArray<string>>>;
    readonly decode: (body: string) => Result.Result<BitbucketDataCenterPage<A>, unknown>;
    /** Stops once this many items are read. */
    readonly limit?: number;
  }): Effect.Effect<
    { readonly items: ReadonlyArray<A>; readonly truncated: boolean },
    DataCenterApiError
  > => {
    const step = (
      start: number,
      page: number,
      collected: ReadonlyArray<A>,
    ): Effect.Effect<
      { readonly items: ReadonlyArray<A>; readonly truncated: boolean },
      DataCenterApiError
    > =>
      read(
        input.operation,
        call({
          method: "GET",
          path: input.path,
          query: { ...input.query, start: String(start), limit: String(PAGE_SIZE) },
        }),
        input.decode,
      ).pipe(
        Effect.flatMap((result) => {
          const items = [...collected, ...result.items];
          const full = input.limit !== undefined && items.length >= input.limit;
          if (result.nextStart === null || full || page >= MAX_PAGES) {
            return Effect.succeed({
              items: input.limit === undefined ? items : items.slice(0, input.limit),
              truncated:
                result.nextStart !== null ||
                (input.limit !== undefined && items.length > input.limit),
            });
          }
          return step(result.nextStart, page + 1, items);
        }),
      );
    return step(0, 1, []);
  };

  const withRepository = <A>(
    repository: string,
    use: (
      path: string,
      located: BitbucketDataCenterRepository,
    ) => Effect.Effect<A, DataCenterApiError>,
  ): Effect.Effect<A, DataCenterApiError> => {
    const located = bitbucketDataCenterRepositoryFromPath(repository);
    return located === null
      ? Effect.fail(new BitbucketApi.BitbucketRepositoryLocatorError({ repository }))
      : use(repositoryPath(located), located);
  };

  const rawPullRequest = (repository: string, number: number) =>
    withRepository(repository, (path) =>
      read(
        "getPullRequest",
        call({ method: "GET", path: `${path}/pull-requests/${number}` }),
        decodeDataCenterPullRequestJson,
      ),
    );

  const viewer: Effect.Effect<string, DataCenterApiError> = call({
    method: "GET",
    path: `${REST_API}/application-properties`,
  }).pipe(
    Effect.flatMap((response) =>
      response.username === null
        ? Effect.fail(new BitbucketViewerUnavailableError())
        : Effect.succeed(response.username),
    ),
  );

  const viewerSlug = viewer.pipe(
    Effect.flatMap((name) =>
      read(
        "getViewer",
        call({ method: "GET", path: `${REST_API}/users/${encodeURIComponent(name)}` }),
        decodeDataCenterUserJson,
      ).pipe(Effect.map((user) => user.slug ?? name)),
    ),
  );

  const patch = (input: { readonly repository: string; readonly number: number }) =>
    withRepository(input.repository, (path) =>
      call({
        method: "GET",
        path: `${path}/pull-requests/${input.number}.diff`,
        maxBytes: MAX_RESPONSE_BYTES,
        accept: "text/plain",
      }).pipe(Effect.map((response) => ({ patch: response.body, truncated: response.truncated }))),
    );

  const activities = (input: { readonly repository: string; readonly number: number }) =>
    withRepository(input.repository, (path) =>
      pages<BitbucketDataCenterActivity>({
        operation: "listComments",
        path: `${path}/pull-requests/${input.number}/activities`,
        decode: decodeDataCenterActivitiesJson,
      }),
    );

  const putPullRequest = (
    repository: string,
    raw: BitbucketDataCenterRawPullRequest,
    changes: {
      readonly title?: string | undefined;
      readonly body?: string | undefined;
      readonly reviewers?: ReadonlyArray<string>;
    },
  ) =>
    withRepository(repository, (path) =>
      call({
        method: "PUT",
        path: `${path}/pull-requests/${raw.id}`,
        body: {
          version: raw.version,
          title: changes.title ?? raw.title,
          description: changes.body ?? raw.description ?? "",
          reviewers: (
            changes.reviewers ?? (raw.reviewers ?? []).flatMap((entry) => entry.user?.name ?? [])
          ).map((name) => ({ user: { name } })),
        },
      }),
    ).pipe(Effect.asVoid);

  const editComment = (
    input: { readonly repository: string; readonly number: number; readonly commentId: string },
    change: (version: number) => Record<string, unknown>,
  ) =>
    withRepository(input.repository, (path) => {
      const commentPath = `${path}/pull-requests/${input.number}/comments/${encodeURIComponent(input.commentId)}`;
      return read(
        "updateComment",
        call({ method: "GET", path: commentPath }),
        decodeDataCenterVersionedJson,
      ).pipe(
        Effect.flatMap(({ version }) =>
          call({ method: "PUT", path: commentPath, body: change(version) }),
        ),
        Effect.asVoid,
      );
    });

  const postComment = (
    input: { readonly repository: string; readonly number: number },
    body: Record<string, unknown>,
  ) =>
    withRepository(input.repository, (path) =>
      call({ method: "POST", path: `${path}/pull-requests/${input.number}/comments`, body }),
    ).pipe(Effect.asVoid);

  const pullRequests = BitbucketPullRequestApi.of({
    getViewer: Effect.fn("BitbucketDataCenterApi.pullRequests.getViewer")(function () {
      return viewer;
    }),

    listPullRequests: Effect.fn("BitbucketDataCenterApi.pullRequests.listPullRequests")(
      function (input) {
        return withRepository(input.repository, (path) =>
          Effect.gen(function* () {
            const cursor = input.cursor;
            const seen = new Set(cursor?.seenAt ?? []);
            const query = input.query?.trim() ?? "";
            const viewerRole =
              input.viewerAs === undefined
                ? {}
                : {
                    "role.1": input.viewerAs === "author" ? "AUTHOR" : "REVIEWER",
                    "username.1": yield* viewer,
                  };
            return yield* pages({
              operation: "listPullRequests",
              path: `${path}/pull-requests`,
              query: {
                state: stateParam(input.state === "closed" ? "closed" : input.state),
                order: "NEWEST",
                ...(query.length === 0 ? {} : { filterText: query }),
                ...viewerRole,
              },
              decode: (body) =>
                Result.map(decodeDataCenterPullRequestPageJson(body), (page) => ({
                  ...page,
                  items: page.items
                    .map(toDataCenterPullRequest)
                    .filter(
                      (pullRequest) =>
                        cursor === undefined ||
                        (pullRequest.updatedAt <= cursor.updatedBefore &&
                          !seen.has(pullRequest.number)),
                    )
                    .filter(
                      (pullRequest) =>
                        input.draft === undefined || pullRequest.isDraft === input.draft,
                    ),
                })),
              limit: input.limit,
            });
          }),
        );
      },
    ),

    getPullRequest: Effect.fn("BitbucketDataCenterApi.pullRequests.getPullRequest")(
      function (input) {
        return rawPullRequest(input.repository, input.number).pipe(
          Effect.map(toDataCenterPullRequest),
        );
      },
    ),

    // Reading repository permissions needs admin; writes enforce access and say why they fail.
    getRepositoryPermission: Effect.fn(
      "BitbucketDataCenterApi.pullRequests.getRepositoryPermission",
    )(function (input) {
      return withRepository(input.repository, () => Effect.succeed(true));
    }),

    getPullRequestDiff: Effect.fn("BitbucketDataCenterApi.pullRequests.getPullRequestDiff")(
      function (input) {
        return input.commit === undefined
          ? patch(input)
          : Effect.fail(
              new BitbucketDataCenterUnsupportedError({
                operation: "getPullRequestDiff",
                reason: isCommitSha(input.commit)
                  ? "one commit's patch within a pull request has no raw diff endpoint."
                  : "the named commit was not a commit sha.",
              }),
            );
      },
    ),

    getDiffStat: Effect.fn("BitbucketDataCenterApi.pullRequests.getDiffStat")(function (input) {
      return patch(input).pipe(Effect.map((diff) => diffStatFromPatch(diff.patch)));
    }),

    getFileRevisions: Effect.fn("BitbucketDataCenterApi.pullRequests.getFileRevisions")(
      function (input) {
        return patch(input).pipe(
          Effect.map((diff) => {
            const all = parseDiffFileRevisions(diff.patch);
            const revisions = new Map(
              input.paths.flatMap((path) => {
                const revision = all.get(path);
                return revision === undefined ? [] : [[path, revision] as const];
              }),
            );
            return { revisions, complete: !diff.truncated };
          }),
        );
      },
    ),

    getMergeability: Effect.fn("BitbucketDataCenterApi.pullRequests.getMergeability")(
      function (input) {
        return withRepository(input.repository, (path) =>
          read(
            "getMergeability",
            call({ method: "GET", path: `${path}/pull-requests/${input.number}/merge` }),
            decodeDataCenterMergeStatusJson,
          ).pipe(Effect.map(dataCenterMergeability)),
        );
      },
    ),

    listComments: Effect.fn("BitbucketDataCenterApi.pullRequests.listComments")(function (input) {
      return activities(input).pipe(
        Effect.map((result) => {
          const conversation = conversationFromActivities(result.items);
          return {
            comments: conversation.comments,
            threads: conversation.threads,
            truncated: result.truncated,
          } satisfies {
            readonly comments: ReadonlyArray<PullRequestComment>;
            readonly threads: ReadonlyArray<PullRequestReviewThread>;
            readonly truncated: boolean;
          };
        }),
      );
    }),

    listCommits: Effect.fn("BitbucketDataCenterApi.pullRequests.listCommits")(function (input) {
      return withRepository(input.repository, (path) =>
        pages({
          operation: "listCommits",
          path: `${path}/pull-requests/${input.number}/commits`,
          decode: decodeDataCenterCommitsJson,
        }),
      ).pipe(Effect.map((result) => result.items.toReversed()));
    }),

    listChecks: Effect.fn("BitbucketDataCenterApi.pullRequests.listChecks")(function (input) {
      return rawPullRequest(input.repository, input.number).pipe(
        Effect.flatMap((raw) => {
          const sha = raw.fromRef.latestCommit;
          return sha == null
            ? Effect.succeed([])
            : pages({
                operation: "listChecks",
                path: `${BUILD_STATUS_API}/commits/${encodeURIComponent(sha)}`,
                decode: decodeDataCenterBuildStatusesJson,
              }).pipe(Effect.map((result) => result.items));
        }),
      );
    }),

    readCheckLogs: Effect.fn("BitbucketDataCenterApi.pullRequests.readCheckLogs")(function (input) {
      return Effect.succeed(
        input.checks.map(({ name, url }) => ({
          name,
          url,
          log: null,
          truncated: false,
          detail: NO_PIPELINES,
        })),
      );
    }),

    rerunChecks: Effect.fn("BitbucketDataCenterApi.pullRequests.rerunChecks")(function (input) {
      return Effect.succeed(
        input.checks.map(({ name }) => ({ name, rerun: false, detail: NO_PIPELINES })),
      );
    }),

    listReviewerCandidates: Effect.fn("BitbucketDataCenterApi.pullRequests.listReviewerCandidates")(
      function (input) {
        return withRepository(input.repository, (_path, located) =>
          Effect.all(
            [
              rawPullRequest(input.repository, input.number),
              read(
                "listReviewerCandidates",
                call({
                  method: "GET",
                  path: `${REST_API}/users`,
                  query: {
                    ...(input.query?.trim() ? { filter: input.query.trim() } : {}),
                    "permission.1": "REPO_READ",
                    "permission.1.projectKey": located.projectKey,
                    "permission.1.repositorySlug": located.slug,
                    limit: String(REVIEWER_CANDIDATE_LIMIT),
                  },
                }),
                decodeDataCenterUsersJson,
              ),
            ],
            { concurrency: 2 },
          ),
        ).pipe(
          Effect.map(([raw, page]) => {
            const requested = new Set(
              (raw.reviewers ?? []).flatMap((entry) => entry.user?.name ?? []),
            );
            const author = raw.author?.user?.name;
            return {
              candidates: page.items
                .filter((candidate) => candidate.login !== author)
                .map((candidate) => ({ ...candidate, isRequested: requested.has(candidate.id) })),
              truncated: page.nextStart !== null,
            };
          }),
        );
      },
    ),

    setReviewerRequest: Effect.fn("BitbucketDataCenterApi.pullRequests.setReviewerRequest")(
      function (input) {
        return rawPullRequest(input.repository, input.number).pipe(
          Effect.flatMap((raw) => {
            const current = (raw.reviewers ?? []).flatMap((entry) => entry.user?.name ?? []);
            const named = new Set(input.reviewers.map((reviewer) => reviewer.id));
            const reviewers = input.requested
              ? [...new Set([...current, ...named])]
              : current.filter((name) => !named.has(name));
            return putPullRequest(input.repository, raw, { reviewers });
          }),
        );
      },
    ),

    runAction: Effect.fn("BitbucketDataCenterApi.pullRequests.runAction")(function (input) {
      return rawPullRequest(input.repository, input.number).pipe(
        Effect.flatMap((raw) =>
          withRepository(
            input.repository,
            (path): Effect.Effect<BitbucketPullRequest, DataCenterApiError> => {
              const base = `${path}/pull-requests/${raw.id}`;
              const version = { version: String(raw.version) };
              switch (input.action) {
                case "merge":
                  return read(
                    "runAction",
                    call({
                      method: "POST",
                      path: `${base}/merge`,
                      query: version,
                      body:
                        input.mergeMethod === undefined
                          ? {}
                          : { strategyId: MERGE_STRATEGIES[input.mergeMethod] },
                    }),
                    decodeDataCenterPullRequestJson,
                  ).pipe(Effect.map(toDataCenterPullRequest));
                case "close":
                  return read(
                    "runAction",
                    call({ method: "POST", path: `${base}/decline`, query: version, body: {} }),
                    decodeDataCenterPullRequestJson,
                  ).pipe(Effect.map(toDataCenterPullRequest));
                case "reopen":
                  return read(
                    "runAction",
                    call({ method: "POST", path: `${base}/reopen`, query: version, body: {} }),
                    decodeDataCenterPullRequestJson,
                  ).pipe(Effect.map(toDataCenterPullRequest));
                default:
                  return Effect.fail(
                    new BitbucketDataCenterUnsupportedError({
                      operation: input.action,
                      reason: "the REST API has no endpoint for it.",
                    }),
                  );
              }
            },
          ),
        ),
      );
    }),

    updateChangeRequest: Effect.fn("BitbucketDataCenterApi.pullRequests.updateChangeRequest")(
      function (input) {
        return rawPullRequest(input.repository, input.number).pipe(
          Effect.flatMap((raw) =>
            putPullRequest(input.repository, raw, { title: input.title, body: input.body }),
          ),
        );
      },
    ),

    comment: Effect.fn("BitbucketDataCenterApi.pullRequests.comment")(function (input) {
      return postComment(input, { text: input.body });
    }),

    updateComment: Effect.fn("BitbucketDataCenterApi.pullRequests.updateComment")(function (input) {
      return editComment(input, (version) => ({ version, text: input.body }));
    }),

    replyToComment: Effect.fn("BitbucketDataCenterApi.pullRequests.replyToComment")(
      function (input) {
        return postComment(input, { text: input.body, parent: { id: Number(input.commentId) } });
      },
    ),

    setCommentResolution: Effect.fn("BitbucketDataCenterApi.pullRequests.setCommentResolution")(
      function (input) {
        return editComment(input, (version) => ({
          version,
          state: input.resolved ? "RESOLVED" : "OPEN",
        }));
      },
    ),

    submitReview: Effect.fn("BitbucketDataCenterApi.pullRequests.submitReview")(function* (input) {
      for (const draft of input.comments) {
        yield* postComment(input, {
          text: draft.body,
          anchor: anchorOf(draft.path, draft.oldPath, draft.position),
        });
      }
      if (input.body.trim().length > 0) yield* postComment(input, { text: input.body });
      if (input.verdict === "comment") return;
      const slug = yield* viewerSlug;
      yield* withRepository(input.repository, (path) =>
        call({
          method: "PUT",
          path: `${path}/pull-requests/${input.number}/participants/${encodeURIComponent(slug)}`,
          body: { status: input.verdict === "approve" ? "APPROVED" : "NEEDS_WORK" },
        }),
      );
    }),
  });

  /** The Data Center repository a checkout's remote or a reference names. */
  const resolveRepository = Effect.fn("BitbucketDataCenterApi.resolveRepository")(
    function* (input: {
      readonly cwd: string;
      readonly context?: SourceControlProvider.SourceControlProviderContext;
      readonly reference?: string;
    }) {
      const configured = yield* server;
      if (configured === null) return yield* new BitbucketDataCenterNotConfiguredError({});
      const url = input.reference ? URL.parse(input.reference) : null;
      const link = url ? parseBitbucketDataCenterChangeRequestUrl(url) : null;
      if (link !== null && link.host === configured.hostname) {
        const repository = bitbucketDataCenterRepositoryFromPath(link.repository);
        if (repository !== null) return repository;
      }
      const fromRemote = (remoteUrl: string) => {
        if (parseGitRemoteHost(remoteUrl)?.hostname !== configured.hostname) return null;
        const path = remotePath(remoteUrl);
        return path === null ? null : bitbucketDataCenterRepositoryFromPath(path);
      };
      const fromContext = input.context ? fromRemote(input.context.remoteUrl) : null;
      if (fromContext !== null) return fromContext;
      const listRemotes = yield* git
        .remotes(input.cwd)
        .pipe(
          Effect.mapError(
            (cause) =>
              new BitbucketApi.BitbucketRepositoryVcsResolveError({ cwd: input.cwd, cause }),
          ),
        );
      const remotes = yield* listRemotes.pipe(
        Effect.mapError(
          (cause) =>
            new BitbucketApi.BitbucketRepositoryRemotesListError({ cwd: input.cwd, cause }),
        ),
      );
      for (const remote of remotes.remotes) {
        const repository = fromRemote(remote.url);
        if (repository !== null) return repository;
      }
      return yield* new BitbucketApi.BitbucketRepositoryRemoteNotFoundError({ cwd: input.cwd });
    },
  );

  const repositoryName = (repository: BitbucketDataCenterRepository) =>
    `${repository.projectKey}/${repository.slug}`;

  const cloneUrls = (repository: BitbucketDataCenterRepository) =>
    read(
      "getRepository",
      call({ method: "GET", path: repositoryPath(repository) }),
      decodeDataCenterRepositoryJson,
    ).pipe(Effect.map(dataCenterCloneUrls));

  const pullRequestNumber = (reference: string) => {
    const match = /(?:pull-requests\/)?#?(\d+)(?:\D.*)?$/u.exec(reference.trim());
    return match?.[1] === undefined ? null : Number(match[1]);
  };

  const recordFromReference = Effect.fn("BitbucketDataCenterApi.recordFromReference")(
    function* (input: {
      readonly cwd: string;
      readonly context?: SourceControlProvider.SourceControlProviderContext;
      readonly reference: string;
    }) {
      const repository = yield* resolveRepository(input);
      const number = pullRequestNumber(input.reference);
      if (number === null) {
        return yield* new BitbucketApi.BitbucketResponseError({
          operation: "getPullRequest",
          status: 404,
          responseBodyLength: 0,
          userFacingDetail: `"${input.reference}" does not name a pull request.`,
        });
      }
      const raw = yield* rawPullRequest(repositoryName(repository), number);
      return { repository, raw };
    },
  );

  const checkoutRemote = Effect.fn("BitbucketDataCenterApi.checkoutRemote")(function* (input: {
    readonly cwd: string;
    readonly context: SourceControlProvider.SourceControlProviderContext | undefined;
    readonly repository: BitbucketDataCenterRepository;
    readonly source: { readonly slug: string; readonly project: { readonly key: string } };
    readonly isCrossRepository: boolean;
  }) {
    if (!input.isCrossRepository) {
      const name =
        input.context?.remoteName ??
        (yield* git.resolvePrimaryRemoteName(input.cwd).pipe(Effect.orElseSucceed(() => null)));
      if (name !== null) return name;
    }
    const urls = yield* cloneUrls({
      projectKey: input.source.project.key,
      slug: input.source.slug,
    });
    const origin = yield* git
      .readConfigValue(input.cwd, "remote.origin.url")
      .pipe(Effect.orElseSucceed(() => null));
    return yield* git.ensureRemote({
      cwd: input.cwd,
      preferredName: (input.isCrossRepository
        ? input.source.project.key
        : input.repository.projectKey
      ).toLowerCase(),
      url: origin !== null && isSshRemoteUrl(origin) ? urls.sshUrl : urls.url,
    });
  });

  const testWith = Effect.fn("BitbucketDataCenterApi.testWith")(function* (resolved: Target) {
    const properties = yield* call({
      method: "GET",
      path: `${REST_API}/application-properties`,
      target: resolved,
    });
    const decoded = decodeDataCenterApplicationPropertiesJson(properties.body);
    if (!Result.isSuccess(decoded)) {
      return yield* new BitbucketPullRequestReadError({
        operation: "testConnection",
        cause: decoded.failure,
      });
    }
    // The properties answer anonymous requests; only a token Data Center accepted names a user.
    if (properties.username === null) return yield* new BitbucketViewerUnavailableError();
    return {
      serverUrl: resolved.server.url,
      version: decoded.success.version,
      serverName: decoded.success.displayName ?? null,
      account: properties.username,
    } satisfies BitbucketDataCenterConnection;
  });

  const claimsCheckout = Effect.fn("BitbucketDataCenterApi.claimsCheckout")(function* (
    cwd: string,
  ) {
    const configured = yield* server;
    if (configured === null) return false;
    const remotes = yield* Effect.flatten(git.remotes(cwd)).pipe(Effect.option);
    return Option.match(remotes, {
      onNone: () => false,
      onSome: (result) =>
        result.remotes.some(
          (remote) => parseGitRemoteHost(remote.url)?.hostname === configured.hostname,
        ),
    });
  });

  const api = BitbucketDataCenterApi.of({
    server,
    servesHost,
    claimsRemote,
    claimsCheckout,
    testConnection: target.pipe(Effect.flatMap(testWith)),
    probeAuth: target.pipe(
      Effect.flatMap(testWith),
      Effect.map((connection): SourceControlProviderAuth => ({
        status: "authenticated",
        account: Option.some(connection.account),
        host: Option.some(new URL(connection.serverUrl).host),
        detail: Option.some(`Bitbucket Data Center ${connection.version}`),
      })),
      Effect.catch((error) =>
        server.pipe(
          Effect.map((configured): SourceControlProviderAuth => ({
            status: "unauthenticated",
            account: Option.none(),
            host: configured === null ? Option.none() : Option.some(configured.host),
            detail: Option.some(
              error._tag === "BitbucketResponseError"
                ? (error.userFacingDetail ?? error.detail)
                : error._tag === "SettingsSecretUnresolvedError"
                  ? error.message
                  : error.detail,
            ),
          })),
        ),
      ),
    ),

    listBranchPullRequests: Effect.fn("BitbucketDataCenterApi.listBranchPullRequests")(
      function (input) {
        return resolveRepository(input).pipe(
          Effect.flatMap((repository) =>
            pages({
              operation: "listPullRequests",
              path: `${repositoryPath(repository)}/pull-requests`,
              query: {
                state: stateParam(input.state),
                direction: "OUTGOING",
                at: `refs/heads/${SourceControlProvider.sourceBranch(input)}`,
                order: "NEWEST",
              },
              decode: decodeDataCenterPullRequestPageJson,
              limit: input.limit ?? 20,
            }),
          ),
          Effect.map((result) => {
            const owner = input.source?.owner?.toUpperCase();
            return result.items
              .filter(
                (raw) =>
                  owner === undefined || raw.fromRef.repository.project.key.toUpperCase() === owner,
              )
              .map(toRecord);
          }),
        );
      },
    ),

    getPullRequestRecord: Effect.fn("BitbucketDataCenterApi.getPullRequestRecord")(
      function (input) {
        return recordFromReference(input).pipe(Effect.map(({ raw }) => toRecord(raw)));
      },
    ),

    getRepositoryCloneUrls: Effect.fn("BitbucketDataCenterApi.getRepositoryCloneUrls")(
      function (input) {
        return withRepository(input.repository, (_path, repository) =>
          cloneUrls(repository).pipe(
            Effect.mapError((error) =>
              error._tag === "BitbucketResponseError" && error.status === 404
                ? new BitbucketApi.BitbucketResponseError({
                    ...error,
                    userFacingDetail: SourceControlProvider.repositoryNotFoundDetail(
                      repositoryName(repository),
                    ),
                  })
                : error,
            ),
          ),
        );
      },
    ),

    createRepository: Effect.fn("BitbucketDataCenterApi.createRepository")(function (input) {
      return withRepository(input.repository, (_path, repository) =>
        read(
          "createRepository",
          call({
            method: "POST",
            path: `${REST_API}/projects/${encodeURIComponent(repository.projectKey)}/repos`,
            body: { name: repository.slug, scmId: "git", public: input.visibility === "public" },
          }),
          decodeDataCenterRepositoryJson,
        ).pipe(Effect.map(dataCenterCloneUrls)),
      );
    }),

    createPullRequest: Effect.fn("BitbucketDataCenterApi.createPullRequest")(function* (input) {
      const repository = yield* resolveRepository(input);
      const description = yield* fileSystem.readFileString(input.bodyFile).pipe(
        Effect.mapError(
          (cause) =>
            new BitbucketApi.BitbucketPullRequestBodyReadError({
              cwd: input.cwd,
              bodyFile: input.bodyFile,
              cause,
            }),
        ),
      );
      const sourceProject = input.source?.owner?.toUpperCase() ?? repository.projectKey;
      const sourceSlug = input.source?.repository ?? repository.slug;
      yield* call({
        method: "POST",
        path: `${repositoryPath(repository)}/pull-requests`,
        body: {
          title: input.title,
          description,
          fromRef: {
            id: `refs/heads/${SourceControlProvider.sourceBranch(input)}`,
            repository: { slug: sourceSlug, project: { key: sourceProject } },
          },
          toRef: {
            id: `refs/heads/${input.target?.refName ?? input.baseBranch}`,
            repository: { slug: repository.slug, project: { key: repository.projectKey } },
          },
        },
      });
    }),

    getDefaultBranch: Effect.fn("BitbucketDataCenterApi.getDefaultBranch")(function (input) {
      return resolveRepository(input).pipe(
        Effect.flatMap((repository) =>
          read(
            "getDefaultBranch",
            call({ method: "GET", path: `${repositoryPath(repository)}/branches/default` }),
            decodeDataCenterBranchJson,
          ),
        ),
        Effect.map((branch): string | null => branch.displayId),
        // An empty repository has no default branch yet.
        Effect.catchIf(
          (error) => error._tag === "BitbucketResponseError" && error.status === 404,
          () => Effect.succeed(null),
        ),
      );
    }),

    checkoutPullRequest: Effect.fn("BitbucketDataCenterApi.checkoutPullRequest")(function (input) {
      return Effect.gen(function* () {
        const { repository, raw } = yield* recordFromReference(input);
        const source = raw.fromRef.repository;
        const isCrossRepository =
          dataCenterRepositoryName(source).toLowerCase() !==
          dataCenterRepositoryName(raw.toRef.repository).toLowerCase();
        const remoteBranch = raw.fromRef.displayId;
        const localBranch = isCrossRepository
          ? `t3code/pr-${raw.id}/${sanitizeBranchFragment(remoteBranch)}`
          : remoteBranch;
        const remoteName = yield* checkoutRemote({
          cwd: input.cwd,
          context: input.context,
          repository,
          source,
          isCrossRepository,
        });
        const localBranchNames = yield* git.listLocalBranchNames(input.cwd);
        if (input.force === true || !localBranchNames.includes(localBranch)) {
          yield* git.fetchRemoteBranch({ cwd: input.cwd, remoteName, remoteBranch, localBranch });
        } else {
          yield* git.fetchRemoteTrackingBranch({ cwd: input.cwd, remoteName, remoteBranch });
        }
        yield* git.setBranchUpstream({
          cwd: input.cwd,
          branch: localBranch,
          remoteName,
          remoteBranch,
        });
        yield* Effect.scoped(git.switchRef({ cwd: input.cwd, refName: localBranch }));
      }).pipe(
        Effect.mapError((cause): DataCenterApiError =>
          typeof cause === "object" && cause !== null && "_tag" in cause && isDataCenterError(cause)
            ? cause
            : new BitbucketApi.BitbucketCheckoutError({
                cwd: input.cwd,
                reference: input.reference,
                cause,
              }),
        ),
      );
    }),
  });
  return { api, pullRequests };
});

const DATA_CENTER_ERROR_TAGS: ReadonlySet<string> = new Set([
  "BitbucketUntrustedUrlError",
  "BitbucketRepositoryLocatorError",
  "BitbucketRequestError",
  "BitbucketResponseError",
  "BitbucketResponseBodyReadError",
  "BitbucketResponseDecodeError",
  "BitbucketRepositoryVcsResolveError",
  "BitbucketRepositoryRemotesListError",
  "BitbucketRepositoryRemoteNotFoundError",
  "BitbucketPullRequestBodyReadError",
  "BitbucketCheckoutError",
  "SourceControlRateLimitPausedError",
  "SettingsSecretUnresolvedError",
  "BitbucketPullRequestReadError",
  "BitbucketViewerUnavailableError",
  "BitbucketRepositoryUnsupportedError",
  "BitbucketDiffCommitError",
  "BitbucketDataCenterNotConfiguredError",
  "BitbucketDataCenterUnsupportedError",
]);

function isDataCenterError(cause: { readonly _tag: unknown }): cause is DataCenterApiError {
  return typeof cause._tag === "string" && DATA_CENTER_ERROR_TAGS.has(cause._tag);
}

/** Data Center's pull request reads and writes, in the shape the Cloud ones take. */
export class BitbucketDataCenterPullRequestApi extends Context.Service<
  BitbucketDataCenterPullRequestApi,
  BitbucketPullRequestApi["Service"]
>()(
  "@t3tools/source-control-bitbucket/server/BitbucketDataCenterApi/BitbucketDataCenterPullRequestApi",
) {}

export const layer = Layer.effectContext(
  make.pipe(
    Effect.map(({ api, pullRequests }) =>
      Context.make(BitbucketDataCenterApi, api).pipe(
        Context.add(BitbucketDataCenterPullRequestApi, pullRequests),
      ),
    ),
  ),
);
