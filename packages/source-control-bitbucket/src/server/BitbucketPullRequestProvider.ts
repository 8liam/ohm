import {
  resolvePullRequestAuthorFilter,
  type PullRequestCapabilities,
  type PullRequestInvolvement,
  type PullRequestListFilters,
  type PullRequestViewerPermissions,
} from "@t3tools/contracts/pullRequest";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import * as Cache from "effect/Cache";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { rollupCheckStatuses } from "@t3tools/source-control-core/server/pullRequestChecks";

import * as BitbucketApi from "./BitbucketApi.ts";
import * as BitbucketDataCenterApi from "./BitbucketDataCenterApi.ts";
import * as BitbucketPullRequestApi from "./BitbucketPullRequestApi.ts";
import {
  PullRequestProviderError,
  type PullRequestProviderFailure,
  type ProviderChangeRequest,
  type ProviderChangeRequestActivity,
  type ProviderChangeRequestDetail,
  type ProviderChangeRequestSummary,
  type PullRequestProviderApi,
} from "@t3tools/source-control-core/server/PullRequestProvider";
import type { BitbucketPullRequest } from "./bitbucketPullRequestJson.ts";
import { definition } from "../shared/definition.ts";

const CAPABILITIES: PullRequestCapabilities = {
  diff: true,
  comment: true,
  actions: [...definition.changeRequestActions],
  mergeMethods: ["merge", "squash", "rebase"],
  search: true,
  reactions: false,
  mentions: false,
  referenceSigils: [],
  review: {
    inlineComment: true,
    reply: true,
    resolve: true,
    verdicts: ["comment", "approve", "request-changes"],
  },
  reviewers: { request: true, listCandidates: true, searchCandidates: true },
  edit: { changeRequest: true, comment: true },
  // Bitbucket PR properties are shared, not per-reader viewed marks.
  viewedFiles: "environment",
};

const UNAVAILABLE_REQUIREMENT = {
  missing:
    "Bitbucket needs API credentials on the server. Add them in Settings → Source control & issues.",
};

const COMMIT_READ_CAPACITY = 256;
/** A moved commit already changes the key; this only bounds how long a wrong answer can last. */
const COMMIT_READ_TTL = Duration.minutes(15);

interface PullRequestTarget {
  readonly repository: string;
  readonly number: number;
}

/** A plain object, so the cache compares and hashes it by value. */
interface CommitPair extends PullRequestTarget {
  /** Cloud and each Data Center host number their pull requests on their own. */
  readonly host: string | null;
  readonly headSha: string;
  readonly baseSha: string;
}

/**
 * Bitbucket lets the author of a pull request decline their own with no more than read access,
 * and the permission response says nothing about who opened this one — so withholding the
 * control from the one person entitled to it is the worse of the two mistakes.
 */
export function bitbucketViewerPermissions(input: {
  readonly canWrite: boolean;
}): PullRequestViewerPermissions {
  return {
    actions: CAPABILITIES.actions.filter((action) => action !== "merge" || input.canWrite),
    comment: true,
    resolve: true,
    verdicts: CAPABILITIES.review.verdicts,
    requestReviewers: true,
  };
}

function bitbucketProviderFailure(
  error: BitbucketPullRequestApi.BitbucketPullRequestApiError,
): PullRequestProviderFailure {
  if (error._tag === "BitbucketAuthenticationError") {
    return { reason: error.credentialed && error.status === 403 ? "forbidden" : "unauthenticated" };
  }
  if (error._tag === "SettingsSecretUnresolvedError") {
    return { reason: "unauthenticated" };
  }
  if (error._tag === "SourceControlRateLimitPausedError") {
    return { reason: "rate-limited", retryAt: error.retryAt };
  }
  if (
    (error._tag === "BitbucketResponseError" || error._tag === "BitbucketResponseBodyReadError") &&
    error.status === 429
  ) {
    return {
      reason: "rate-limited",
      ...(error.retryAt === undefined ? {} : { retryAt: error.retryAt }),
    };
  }
  if (
    (error._tag === "BitbucketResponseError" || error._tag === "BitbucketResponseBodyReadError") &&
    error.status === 404
  ) {
    return { reason: "not-found" };
  }
  return { reason: "failed" };
}

/** Bitbucket has no review-requested filter, so the rows are narrowed here. */
function isReviewRequested(pullRequest: BitbucketPullRequest, viewer: string): boolean {
  const login = viewer.toLowerCase();
  return (
    pullRequest.author?.login.toLowerCase() !== login &&
    pullRequest.reviewRequestLogins.some((candidate) => candidate.toLowerCase() === login)
  );
}

/**
 * Bitbucket can only narrow by the signed-in account. The service filters other authors from
 * the rows, and drops the viewer's rows that an author filter excludes.
 */
function viewerRole(input: {
  readonly involvement: PullRequestInvolvement;
  readonly viewer: string;
  readonly filters?: PullRequestListFilters | undefined;
}): "author" | "reviewer" | undefined {
  if (input.involvement === "reviewing") return "reviewer";
  if (input.involvement === "authored") return "author";
  const author = input.filters?.author;
  return author !== undefined &&
    resolvePullRequestAuthorFilter(author, input.viewer).toLowerCase() ===
      input.viewer.toLowerCase()
    ? "author"
    : undefined;
}

function toChangeRequest(pullRequest: BitbucketPullRequest): ProviderChangeRequest {
  return {
    number: pullRequest.number,
    title: pullRequest.title,
    url: pullRequest.url,
    author: pullRequest.author,
    headBranch: pullRequest.headBranch,
    ...(pullRequest.headSha ? { headSha: pullRequest.headSha } : {}),
    ...(pullRequest.headRepositoryNameWithOwner
      ? { headRepositoryNameWithOwner: pullRequest.headRepositoryNameWithOwner }
      : {}),
    baseBranch: pullRequest.baseBranch,
    state: pullRequest.state,
    isDraft: pullRequest.isDraft,
    mergeability: pullRequest.mergeability,
    additions: 0,
    deletions: 0,
    createdAt: pullRequest.createdAt,
    updatedAt: pullRequest.updatedAt,
    reviewRequestLogins: pullRequest.reviewRequestLogins,
    labels: [],
  };
}

/** The write's reply has no `closed_on`, line counts, or conflict state, so those stay absent. */
function toActionSummary(pullRequest: BitbucketPullRequest): ProviderChangeRequestSummary {
  return {
    number: pullRequest.number,
    title: pullRequest.title,
    url: pullRequest.url,
    author: pullRequest.author,
    headBranch: pullRequest.headBranch,
    baseBranch: pullRequest.baseBranch,
    state: pullRequest.state,
    isDraft: pullRequest.isDraft,
    updatedAt: pullRequest.updatedAt,
    ...(pullRequest.headSha ? { headSha: pullRequest.headSha } : {}),
  };
}

export const make = Effect.gen(function* () {
  const cloud = yield* BitbucketPullRequestApi.BitbucketPullRequestApi;
  const dataCenter = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;
  const dataCenterPullRequests = yield* BitbucketDataCenterApi.BitbucketDataCenterPullRequestApi;
  const cloudServesHost = yield* BitbucketApi.BitbucketServesHost.pipe(Effect.orDie);

  /**
   * The configured Data Center serves its own host; Cloud serves bitbucket.org. Any other host
   * goes to Data Center, which says it is not configured rather than sending a Cloud token there.
   */
  const forHost = (
    host: string | undefined,
  ): BitbucketPullRequestApi.BitbucketPullRequestApi["Service"] => {
    const pick =
      host === undefined
        ? Effect.succeed(cloud)
        : dataCenter
            .servesHost(host)
            .pipe(
              Effect.map((serves) =>
                serves || !cloudServesHost(host) ? dataCenterPullRequests : cloud,
              ),
            );
    return {
      getViewer: () => Effect.flatMap(pick, (api) => api.getViewer()),
      listPullRequests: (input) => Effect.flatMap(pick, (api) => api.listPullRequests(input)),
      getPullRequest: (input) => Effect.flatMap(pick, (api) => api.getPullRequest(input)),
      getRepositoryPermission: (input) =>
        Effect.flatMap(pick, (api) => api.getRepositoryPermission(input)),
      getPullRequestDiff: (input) => Effect.flatMap(pick, (api) => api.getPullRequestDiff(input)),
      getDiffStat: (input) => Effect.flatMap(pick, (api) => api.getDiffStat(input)),
      getFileRevisions: (input) => Effect.flatMap(pick, (api) => api.getFileRevisions(input)),
      getMergeability: (input) => Effect.flatMap(pick, (api) => api.getMergeability(input)),
      listComments: (input) => Effect.flatMap(pick, (api) => api.listComments(input)),
      listCommits: (input) => Effect.flatMap(pick, (api) => api.listCommits(input)),
      listChecks: (input) => Effect.flatMap(pick, (api) => api.listChecks(input)),
      readCheckLogs: (input) => Effect.flatMap(pick, (api) => api.readCheckLogs(input)),
      rerunChecks: (input) => Effect.flatMap(pick, (api) => api.rerunChecks(input)),
      listReviewerCandidates: (input) =>
        Effect.flatMap(pick, (api) => api.listReviewerCandidates(input)),
      setReviewerRequest: (input) => Effect.flatMap(pick, (api) => api.setReviewerRequest(input)),
      runAction: (input) => Effect.flatMap(pick, (api) => api.runAction(input)),
      updateChangeRequest: (input) => Effect.flatMap(pick, (api) => api.updateChangeRequest(input)),
      comment: (input) => Effect.flatMap(pick, (api) => api.comment(input)),
      updateComment: (input) => Effect.flatMap(pick, (api) => api.updateComment(input)),
      submitReview: (input) => Effect.flatMap(pick, (api) => api.submitReview(input)),
      replyToComment: (input) => Effect.flatMap(pick, (api) => api.replyToComment(input)),
      setCommentResolution: (input) =>
        Effect.flatMap(pick, (api) => api.setCommentResolution(input)),
    };
  };

  const fail =
    (operation: string) => (error: BitbucketPullRequestApi.BitbucketPullRequestApiError) =>
      new PullRequestProviderError({
        provider: SourceControlProviderKind.make("bitbucket"),
        operation,
        ...bitbucketProviderFailure(error),
        detail:
          error._tag === "SettingsSecretUnresolvedError"
            ? error.message
            : error._tag === "BitbucketResponseError"
              ? (error.userFacingDetail ?? error.detail)
              : error.detail,
        cause: error,
      });

  const recoverRead = <A>(
    read: Effect.Effect<A, BitbucketPullRequestApi.BitbucketPullRequestApiError>,
    fallback: A,
  ) => {
    const recover = () => Effect.succeed(fallback);
    return Effect.catchTags(read, {
      BitbucketAuthenticationError: (error) =>
        error.status === 429 ? Effect.fail(error) : recover(),
      BitbucketResponseError: (error) => (error.status === 429 ? Effect.fail(error) : recover()),
      BitbucketUntrustedUrlError: recover,
      BitbucketRepositoryLocatorError: recover,
      BitbucketRequestError: recover,
      BitbucketResponseBodyReadError: (error) =>
        error.status === 429 ? Effect.fail(error) : recover(),
      BitbucketResponseDecodeError: recover,
      BitbucketRepositoryVcsResolveError: recover,
      BitbucketRepositoryRemotesListError: recover,
      BitbucketRepositoryRemoteNotFoundError: recover,
      BitbucketPullRequestBodyReadError: recover,
      BitbucketCheckoutError: recover,
      BitbucketPullRequestReadError: recover,
      BitbucketViewerUnavailableError: recover,
      BitbucketRepositoryUnsupportedError: recover,
      BitbucketDiffCommitError: recover,
      BitbucketDataCenterNotConfiguredError: recover,
      BitbucketDataCenterUnsupportedError: recover,
    });
  };

  // Bitbucket redirects both reads to a URL naming the source and destination commits, so an
  // answer holds until either moves. That makes it no copy of the pull request to forget: the
  // service forgets provider reads before each detail read, which would empty these every time.
  const commitPairCache = <A>(
    read: (
      api: BitbucketPullRequestApi.BitbucketPullRequestApi["Service"],
      target: PullRequestTarget,
    ) => Effect.Effect<A, BitbucketPullRequestApi.BitbucketPullRequestApiError>,
  ) =>
    Cache.makeWith((pair: CommitPair) => read(forHost(pair.host ?? undefined), pair), {
      capacity: COMMIT_READ_CAPACITY,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? COMMIT_READ_TTL : Duration.zero),
    });
  const diffStats = yield* commitPairCache((api, target) => api.getDiffStat(target));
  const conflicts = yield* commitPairCache((api, target) => api.getMergeability(target));

  const pullRequestWithCommitReads = (host: string | undefined, target: PullRequestTarget) => {
    const api = forHost(host);
    return api.getPullRequest(target).pipe(
      Effect.flatMap((pullRequest) => {
        const { headSha, baseSha } = pullRequest;
        const pair =
          headSha === null || baseSha === null
            ? null
            : { ...target, host: host ?? null, headSha, baseSha };
        return Effect.all(
          [
            pair === null ? api.getDiffStat(target) : Cache.get(diffStats, pair),
            recoverRead(
              pair === null ? api.getMergeability(target) : Cache.get(conflicts, pair),
              "unknown" as const,
            ),
          ],
          { concurrency: 2 },
        ).pipe(
          Effect.map(([diffStat, mergeability]) => [pullRequest, diffStat, mergeability] as const),
        );
      }),
    );
  };

  const provider: PullRequestProviderApi = {
    kind: SourceControlProviderKind.make("bitbucket"),
    capabilities: CAPABILITIES,
    servesHost: () => true,
    unavailableRequirement: UNAVAILABLE_REQUIREMENT,
    readsPublicHostWithoutCheckout: true,

    getViewer: (input) =>
      forHost(input.host)
        .getViewer()
        .pipe(Effect.mapError(fail("getViewer"))),

    listChangeRequests: (input) =>
      forHost(input.host)
        .listPullRequests({
          repository: input.repository,
          state: input.state,
          limit: input.limit,
          query: input.query,
          cursor: input.cursor,
          viewerAs: viewerRole(input),
          draft: input.filters?.draft === undefined ? undefined : input.filters.draft === "only",
        })
        .pipe(
          Effect.mapError(fail("listChangeRequests")),
          Effect.map((batch) => ({
            items: batch.items
              .filter(
                (pullRequest) =>
                  input.involvement !== "reviewing" || isReviewRequested(pullRequest, input.viewer),
              )
              .map(toChangeRequest),
            truncated: batch.truncated,
            continues: true,
          })),
        ),

    getChangeRequestChecks: (input) =>
      Effect.all(
        [forHost(input.host).getPullRequest(input), forHost(input.host).listChecks(input)],
        { concurrency: 2 },
      ).pipe(
        Effect.map(([pullRequest, checks]) => ({ state: pullRequest.state, checks })),
        Effect.mapError(fail("getChangeRequestChecks")),
      ),

    getCheckLogs: (input) =>
      forHost(input.host)
        .readCheckLogs(input)
        .pipe(Effect.mapError(fail("getCheckLogs"))),

    rerunChecks: (input) =>
      forHost(input.host)
        .rerunChecks(input)
        .pipe(Effect.mapError(fail("rerunChecks"))),

    getChangeRequestPreview: (input) =>
      forHost(input.host)
        .getPullRequest({ repository: input.repository, number: input.number })
        .pipe(
          Effect.mapError(fail("getChangeRequestPreview")),
          Effect.map((pullRequest) => ({
            number: pullRequest.number,
            title: pullRequest.title,
            url: pullRequest.url,
            author: pullRequest.author,
            state: pullRequest.state,
            isDraft: pullRequest.isDraft,
            createdAt: pullRequest.createdAt,
          })),
        ),

    getChangeRequest: (input) => {
      const target = { repository: input.repository, number: input.number };
      return Effect.all(
        [
          pullRequestWithCommitReads(input.host, target),
          // Null keeps the last known checks state; an empty list would claim no checks exist.
          recoverRead(forHost(input.host).listChecks(target), null),
          recoverRead(forHost(input.host).getRepositoryPermission(target), true),
        ],
        { concurrency: 3 },
      ).pipe(
        Effect.mapError(fail("getChangeRequest")),
        Effect.map(
          ([
            [pullRequest, diffStat, mergeability],
            checks,
            canWrite,
          ]): ProviderChangeRequestDetail => ({
            ...toChangeRequest(pullRequest),
            mergeability,
            additions: diffStat.additions,
            deletions: diffStat.deletions,
            changedFiles: diffStat.changedFiles,
            body: pullRequest.body,
            mergedAt: pullRequest.state === "merged" ? pullRequest.closedAt : null,
            closedAt: pullRequest.state === "closed" ? pullRequest.closedAt : null,
            reviewers: pullRequest.reviewers,
            checks: checks ?? [],
            ...(checks === null
              ? {}
              : { checksState: rollupCheckStatuses(checks.map((check) => check.status)) }),
            // Bitbucket exposes no strategy permissions; unsupported strategies fail at merge.
            mergeCapabilities: { merge: true, squash: true, rebase: true },
            viewerPermissions: bitbucketViewerPermissions({ canWrite }),
          }),
        ),
      );
    },

    getChangeRequestSummary: (input) => {
      const target = { repository: input.repository, number: input.number };
      // Statuses stay: sync's snapshot feeds the checks badge and a new watch's pending state.
      return Effect.all(
        [
          pullRequestWithCommitReads(input.host, target),
          recoverRead(forHost(input.host).listChecks(target), null),
        ],
        { concurrency: 2 },
      ).pipe(
        Effect.mapError(fail("getChangeRequestSummary")),
        Effect.map(
          ([[pullRequest, diffStat, mergeability], checks]): ProviderChangeRequestSummary => ({
            ...toActionSummary(pullRequest),
            mergedAt: pullRequest.state === "merged" ? pullRequest.closedAt : null,
            closedAt: pullRequest.state === "closed" ? pullRequest.closedAt : null,
            additions: diffStat.additions,
            deletions: diffStat.deletions,
            changedFiles: diffStat.changedFiles,
            mergeability,
            ...(checks === null
              ? {}
              : { checksState: rollupCheckStatuses(checks.map((check) => check.status)) }),
          }),
        ),
      );
    },

    getChangeRequestActivity: (input) => {
      const target = { repository: input.repository, number: input.number };
      return Effect.all(
        [
          forHost(input.host).getPullRequest(target),
          recoverRead(forHost(input.host).listComments(target), {
            comments: [],
            threads: [],
            truncated: true,
          }),
          recoverRead(forHost(input.host).listCommits(target), []),
        ],
        { concurrency: 3 },
      ).pipe(
        Effect.mapError(fail("getChangeRequestActivity")),
        Effect.map(([pullRequest, comments, commits]): ProviderChangeRequestActivity => ({
          comments: [...comments.comments, ...pullRequest.reviews].toSorted((left, right) =>
            left.createdAt.localeCompare(right.createdAt),
          ),
          commentCount: comments.comments.length + pullRequest.reviews.length,
          commentsTruncated: comments.truncated,
          reviewThreads: comments.threads,
          commits,
        })),
      );
    },

    getViewerPermissions: (input) =>
      forHost(input.host)
        .getRepositoryPermission({ repository: input.repository })
        .pipe(
          Effect.mapError(fail("getViewerPermissions")),
          Effect.map((canWrite) => bitbucketViewerPermissions({ canWrite })),
        ),

    // `/diff` returns the whole patch without pagination.
    getDiff: (input) =>
      forHost(input.host)
        .getPullRequestDiff({
          repository: input.repository,
          number: input.number,
          ...(input.commit === undefined ? {} : { commit: input.commit }),
        })
        .pipe(
          Effect.mapError(fail("getDiff")),
          Effect.map((diff) => ({ ...diff, nextCursor: null })),
        ),

    getFileRevisions: (input) =>
      forHost(input.host)
        .getFileRevisions({
          repository: input.repository,
          number: input.number,
          paths: input.paths,
        })
        .pipe(Effect.mapError(fail("getFileRevisions"))),

    // Bitbucket supports user reviewers only.
    listReviewerCandidates: (input) =>
      forHost(input.host)
        .listReviewerCandidates({
          repository: input.repository,
          number: input.number,
          query: input.query,
        })
        .pipe(Effect.mapError(fail("listReviewerCandidates"))),

    setReviewerRequest: (input) =>
      forHost(input.host)
        .setReviewerRequest({
          repository: input.repository,
          number: input.number,
          reviewers: input.reviewers,
          requested: input.requested,
        })
        .pipe(Effect.mapError(fail("setReviewerRequest"))),

    runAction: (input) =>
      forHost(input.host)
        .runAction({
          repository: input.repository,
          number: input.number,
          action: input.action,
          ...(input.mergeMethod === undefined ? {} : { mergeMethod: input.mergeMethod }),
        })
        .pipe(
          Effect.mapError(fail("runAction")),
          Effect.map((pullRequest) => pullRequest && toActionSummary(pullRequest)),
        ),

    updateChangeRequest: (input) =>
      forHost(input.host)
        .updateChangeRequest({
          repository: input.repository,
          number: input.number,
          title: input.title,
          body: input.body,
        })
        .pipe(Effect.mapError(fail("updateChangeRequest"))),

    comment: (input) =>
      forHost(input.host)
        .comment({ repository: input.repository, number: input.number, body: input.body })
        .pipe(Effect.mapError(fail("comment"))),

    updateComment: (input) =>
      forHost(input.host)
        .updateComment({
          repository: input.repository,
          number: input.number,
          commentId: input.commentId,
          body: input.body,
        })
        .pipe(Effect.mapError(fail("updateComment"))),

    submitReview: (input) =>
      forHost(input.host)
        .submitReview({
          repository: input.repository,
          number: input.number,
          verdict: input.verdict,
          body: input.body,
          comments: input.comments,
        })
        .pipe(Effect.mapError(fail("submitReview"))),

    replyToThread: (input) =>
      forHost(input.host)
        .replyToComment({
          repository: input.repository,
          number: input.number,
          commentId: input.threadId,
          body: input.body,
        })
        .pipe(Effect.mapError(fail("replyToThread"))),

    setReaction: () =>
      Effect.fail(
        new PullRequestProviderError({
          provider: SourceControlProviderKind.make("bitbucket"),
          operation: "setReaction",
          reason: "failed",
          detail: "Bitbucket does not support reactions.",
        }),
      ),

    setThreadResolution: (input) =>
      forHost(input.host)
        .setCommentResolution({
          repository: input.repository,
          number: input.number,
          commentId: input.threadId,
          resolved: input.resolved,
        })
        .pipe(Effect.mapError(fail("setThreadResolution"))),
  };

  return provider;
});
