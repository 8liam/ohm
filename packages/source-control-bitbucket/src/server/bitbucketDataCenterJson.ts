import type {
  PullRequestActor,
  PullRequestCheck,
  PullRequestCheckStatus,
  PullRequestComment,
  PullRequestCommit,
  PullRequestMergeability,
  PullRequestReviewThread,
  PullRequestReviewerCandidate,
  PullRequestState,
  PullRequestThreadComment,
} from "@t3tools/contracts/pullRequest";
import type { SourceControlRepositoryCloneUrls } from "@t3tools/contracts/sourceControl";
import { trimOptionalString as trimmed } from "@t3tools/source-control-core/server/pullRequestUtils";
import { dedupeChecks } from "@t3tools/source-control-core/server/pullRequestChecks";
import { decodeJsonResult } from "@t3tools/shared/schemaJson";
import type * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import type { BitbucketDiffStat, BitbucketPullRequest } from "./bitbucketPullRequestJson.ts";

type DecodeFailure = Cause.Cause<Schema.SchemaError>;

const RawUserSchema = Schema.Struct({
  name: Schema.optional(Schema.NullOr(Schema.String)),
  slug: Schema.optional(Schema.NullOr(Schema.String)),
  displayName: Schema.optional(Schema.NullOr(Schema.String)),
  type: Schema.optional(Schema.NullOr(Schema.String)),
});

const RawRepositorySchema = Schema.Struct({
  slug: Schema.String,
  project: Schema.Struct({ key: Schema.String }),
});

const RawRefSchema = Schema.Struct({
  id: Schema.String,
  displayId: Schema.String,
  latestCommit: Schema.optional(Schema.NullOr(Schema.String)),
  repository: RawRepositorySchema,
});

const RawParticipantSchema = Schema.Struct({
  user: Schema.optional(Schema.NullOr(RawUserSchema)),
  approved: Schema.optional(Schema.Boolean),
  status: Schema.optional(Schema.NullOr(Schema.String)),
});

const RawLinksSchema = Schema.Struct({
  self: Schema.optional(Schema.Array(Schema.Struct({ href: Schema.String }))),
});

const RawPullRequestSchema = Schema.Struct({
  id: Schema.Int,
  version: Schema.Int,
  title: Schema.String,
  description: Schema.optional(Schema.NullOr(Schema.String)),
  state: Schema.String,
  draft: Schema.optional(Schema.Boolean),
  createdDate: Schema.Number,
  updatedDate: Schema.Number,
  closedDate: Schema.optional(Schema.NullOr(Schema.Number)),
  fromRef: RawRefSchema,
  toRef: RawRefSchema,
  author: Schema.optional(Schema.NullOr(RawParticipantSchema)),
  reviewers: Schema.optional(Schema.Array(RawParticipantSchema)),
  links: Schema.optional(Schema.NullOr(RawLinksSchema)),
});
export type BitbucketDataCenterRawPullRequest = typeof RawPullRequestSchema.Type;

const RawPageSchema = Schema.Struct({
  values: Schema.Array(Schema.Unknown),
  isLastPage: Schema.optional(Schema.Boolean),
  nextPageStart: Schema.optional(Schema.NullOr(Schema.Int)),
});

interface RawComment {
  readonly id: number;
  readonly version?: number | undefined;
  readonly text?: string | null | undefined;
  readonly author?: typeof RawUserSchema.Type | null | undefined;
  readonly createdDate: number;
  readonly updatedDate?: number | null | undefined;
  readonly state?: string | null | undefined;
  readonly threadResolved?: boolean | null | undefined;
  readonly comments?: ReadonlyArray<RawComment> | null | undefined;
}

const RawCommentSchema: Schema.Codec<RawComment> = Schema.Struct({
  id: Schema.Int,
  version: Schema.optional(Schema.Int),
  text: Schema.optional(Schema.NullOr(Schema.String)),
  author: Schema.optional(Schema.NullOr(RawUserSchema)),
  createdDate: Schema.Number,
  updatedDate: Schema.optional(Schema.NullOr(Schema.Number)),
  state: Schema.optional(Schema.NullOr(Schema.String)),
  threadResolved: Schema.optional(Schema.NullOr(Schema.Boolean)),
  comments: Schema.optional(
    Schema.NullOr(Schema.Array(Schema.suspend((): Schema.Codec<RawComment> => RawCommentSchema))),
  ),
});

const RawAnchorSchema = Schema.Struct({
  path: Schema.optional(Schema.NullOr(Schema.String)),
  line: Schema.optional(Schema.NullOr(Schema.Int)),
  lineType: Schema.optional(Schema.NullOr(Schema.String)),
  fileType: Schema.optional(Schema.NullOr(Schema.String)),
  orphaned: Schema.optional(Schema.NullOr(Schema.Boolean)),
});

const RawActivitySchema = Schema.Struct({
  id: Schema.Int,
  createdDate: Schema.Number,
  user: Schema.optional(Schema.NullOr(RawUserSchema)),
  action: Schema.String,
  commentAction: Schema.optional(Schema.NullOr(Schema.String)),
  comment: Schema.optional(Schema.NullOr(RawCommentSchema)),
  commentAnchor: Schema.optional(Schema.NullOr(RawAnchorSchema)),
});

const RawCommitSchema = Schema.Struct({
  id: Schema.String,
  message: Schema.optional(Schema.NullOr(Schema.String)),
  author: Schema.optional(Schema.NullOr(RawUserSchema)),
  authorTimestamp: Schema.optional(Schema.NullOr(Schema.Number)),
  committerTimestamp: Schema.optional(Schema.NullOr(Schema.Number)),
});

const RawBuildStatusSchema = Schema.Struct({
  state: Schema.optional(Schema.NullOr(Schema.String)),
  key: Schema.optional(Schema.NullOr(Schema.String)),
  name: Schema.optional(Schema.NullOr(Schema.String)),
  url: Schema.optional(Schema.NullOr(Schema.String)),
  description: Schema.optional(Schema.NullOr(Schema.String)),
  dateAdded: Schema.optional(Schema.NullOr(Schema.Number)),
});

const RawMergeStatusSchema = Schema.Struct({
  canMerge: Schema.optional(Schema.Boolean),
  conflicted: Schema.optional(Schema.Boolean),
  outcome: Schema.optional(Schema.NullOr(Schema.String)),
});

const RawCloneRepositorySchema = Schema.Struct({
  slug: Schema.String,
  project: Schema.Struct({ key: Schema.String }),
  links: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        clone: Schema.optional(
          Schema.Array(Schema.Struct({ href: Schema.String, name: Schema.String })),
        ),
        self: Schema.optional(Schema.Array(Schema.Struct({ href: Schema.String }))),
      }),
    ),
  ),
});

const RawBranchSchema = Schema.Struct({ displayId: Schema.String });

const RawApplicationPropertiesSchema = Schema.Struct({
  version: Schema.String,
  displayName: Schema.optional(Schema.NullOr(Schema.String)),
});

const RawErrorsSchema = Schema.Struct({
  errors: Schema.Array(Schema.Struct({ message: Schema.optional(Schema.NullOr(Schema.String)) })),
});

const RawVersionedSchema = Schema.Struct({ version: Schema.Int });

const decodePage = decodeJsonResult(RawPageSchema);
const decodePullRequestEntry = Schema.decodeUnknownExit(RawPullRequestSchema);
const decodeActivityEntry = Schema.decodeUnknownExit(RawActivitySchema);
const decodeCommitEntry = Schema.decodeUnknownExit(RawCommitSchema);
const decodeBuildStatusEntry = Schema.decodeUnknownExit(RawBuildStatusSchema);
const decodeUserEntry = Schema.decodeUnknownExit(RawUserSchema);

export const decodeDataCenterPullRequestJson = decodeJsonResult(RawPullRequestSchema);
export const decodeDataCenterMergeStatusJson = decodeJsonResult(RawMergeStatusSchema);
export const decodeDataCenterRepositoryJson = decodeJsonResult(RawCloneRepositorySchema);
export const decodeDataCenterBranchJson = decodeJsonResult(RawBranchSchema);
export const decodeDataCenterApplicationPropertiesJson = decodeJsonResult(
  RawApplicationPropertiesSchema,
);
export const decodeDataCenterVersionedJson = decodeJsonResult(RawVersionedSchema);
export const decodeDataCenterUserJson = decodeJsonResult(RawUserSchema);
const decodeErrors = decodeJsonResult(RawErrorsSchema);

export interface BitbucketDataCenterPage<A> {
  readonly items: ReadonlyArray<A>;
  /** The `start` of the next page, or null on the last one. */
  readonly nextStart: number | null;
}

const isoFromEpoch = (millis: number) => DateTime.formatIso(DateTime.makeUnsafe(millis));

/** The first message of a Data Center error body, the text its own UI shows. */
export function dataCenterErrorMessage(body: string): string | null {
  const decoded = decodeErrors(body);
  if (!Result.isSuccess(decoded)) return null;
  return (
    decoded.success.errors.map((error) => trimmed(error.message)).find((m) => m !== null) ?? null
  );
}

function toActor(raw: typeof RawUserSchema.Type | null | undefined): PullRequestActor | null {
  const login = trimmed(raw?.name) ?? trimmed(raw?.slug);
  return login === null
    ? null
    : {
        login,
        name: trimmed(raw?.displayName),
        avatarUrl: null,
        ...(raw?.type === "SERVICE" ? { isBot: true } : {}),
      };
}

function toState(state: string): PullRequestState {
  switch (state.toUpperCase()) {
    case "MERGED":
      return "merged";
    case "DECLINED":
      return "closed";
    default:
      return "open";
  }
}

export function dataCenterRepositoryName(repository: typeof RawRepositorySchema.Type): string {
  return `${repository.project.key}/${repository.slug}`;
}

export function toDataCenterPullRequest(
  raw: BitbucketDataCenterRawPullRequest,
): BitbucketPullRequest {
  const reviewers = (raw.reviewers ?? []).flatMap((reviewer) => toActor(reviewer.user) ?? []);
  return {
    number: raw.id,
    title: raw.title,
    url: raw.links?.self?.[0]?.href ?? "",
    author: toActor(raw.author?.user),
    headBranch: raw.fromRef.displayId,
    headSha: trimmed(raw.fromRef.latestCommit),
    headRepositoryNameWithOwner: dataCenterRepositoryName(raw.fromRef.repository),
    baseBranch: raw.toRef.displayId,
    baseSha: trimmed(raw.toRef.latestCommit),
    state: toState(raw.state),
    isDraft: raw.draft ?? false,
    mergeability: "unknown",
    createdAt: isoFromEpoch(raw.createdDate),
    updatedAt: isoFromEpoch(raw.updatedDate),
    closedAt: raw.closedDate == null ? null : isoFromEpoch(raw.closedDate),
    body: raw.description ?? "",
    reviewRequestLogins: reviewers.map((reviewer) => reviewer.login),
    reviewers,
    reviewerIds: (raw.reviewers ?? []).flatMap((reviewer) => trimmed(reviewer.user?.name) ?? []),
    // Data Center reports verdicts with their time in the activity stream, not here.
    reviews: [],
  };
}

function pageOf<A>(
  raw: string,
  decodeEntry: (entry: unknown) => A | null,
): Result.Result<BitbucketDataCenterPage<A>, DecodeFailure> {
  const decoded = decodePage(raw);
  if (!Result.isSuccess(decoded)) return Result.fail(decoded.failure);
  const items = decoded.success.values.flatMap((entry) => decodeEntry(entry) ?? []);
  return Result.succeed({
    items,
    nextStart:
      decoded.success.isLastPage === false ? (decoded.success.nextPageStart ?? null) : null,
  });
}

export function decodeDataCenterPullRequestPageJson(
  raw: string,
): Result.Result<BitbucketDataCenterPage<BitbucketDataCenterRawPullRequest>, DecodeFailure> {
  return pageOf(raw, (entry) => {
    const decoded = decodePullRequestEntry(entry);
    return Exit.isSuccess(decoded) ? decoded.value : null;
  });
}

export type BitbucketDataCenterActivity = typeof RawActivitySchema.Type;

export function decodeDataCenterActivitiesJson(
  raw: string,
): Result.Result<BitbucketDataCenterPage<BitbucketDataCenterActivity>, DecodeFailure> {
  return pageOf(raw, (entry) => {
    const decoded = decodeActivityEntry(entry);
    return Exit.isSuccess(decoded) ? decoded.value : null;
  });
}

const REVIEW_STATES: Readonly<Record<string, string>> = {
  APPROVED: "approved",
  REVIEWED: "changes_requested",
};

function threadComment(comment: RawComment): PullRequestThreadComment {
  return {
    id: String(comment.id),
    author: toActor(comment.author),
    body: comment.text ?? "",
    createdAt: isoFromEpoch(comment.createdDate),
    ...(comment.updatedDate != null && comment.updatedDate !== comment.createdDate
      ? { editedAt: isoFromEpoch(comment.updatedDate) }
      : {}),
    url: null,
  };
}

function flattenReplies(comment: RawComment): ReadonlyArray<RawComment> {
  return [comment, ...(comment.comments ?? []).flatMap(flattenReplies)];
}

export interface BitbucketDataCenterConversation {
  readonly comments: ReadonlyArray<PullRequestComment>;
  readonly threads: ReadonlyArray<PullRequestReviewThread>;
}

/**
 * Reads the conversation out of a pull request's activity stream. A root comment carries its
 * replies nested, so each `ADDED` activity is one whole thread.
 */
export function conversationFromActivities(
  activities: ReadonlyArray<BitbucketDataCenterActivity>,
): BitbucketDataCenterConversation {
  const comments: PullRequestComment[] = [];
  const threads: PullRequestReviewThread[] = [];
  for (const activity of activities) {
    const reviewState = REVIEW_STATES[activity.action];
    const actor = toActor(activity.user);
    if (reviewState !== undefined && actor !== null) {
      comments.push({
        id: `activity-${activity.id}`,
        kind: "review",
        author: actor,
        body: "",
        createdAt: isoFromEpoch(activity.createdDate),
        url: null,
        path: null,
        reviewState,
      });
      continue;
    }
    if (activity.action !== "COMMENTED" || activity.commentAction !== "ADDED") continue;
    const root = activity.comment;
    if (root == null) continue;
    const entries = flattenReplies(root).filter((entry) => (entry.text ?? "").trim().length > 0);
    const path = trimmed(activity.commentAnchor?.path);
    for (const entry of entries) {
      comments.push({
        id: String(entry.id),
        kind: path === null ? "issue-comment" : "review-comment",
        author: toActor(entry.author),
        body: entry.text ?? "",
        createdAt: isoFromEpoch(entry.createdDate),
        url: null,
        path,
        reviewState: null,
      });
    }
    if (path === null || entries.length === 0) continue;
    const anchor = activity.commentAnchor;
    const line = anchor?.line;
    threads.push({
      id: String(root.id),
      path,
      line: typeof line === "number" && line > 0 ? line : null,
      side: anchor?.fileType === "FROM" ? "left" : "right",
      isResolved: root.state === "RESOLVED" || root.threadResolved === true,
      isOutdated: anchor?.orphaned === true,
      comments: entries.map(threadComment),
    });
  }
  return {
    comments: comments.toSorted((left, right) => left.createdAt.localeCompare(right.createdAt)),
    threads,
  };
}

export function decodeDataCenterCommitsJson(
  raw: string,
): Result.Result<BitbucketDataCenterPage<PullRequestCommit>, DecodeFailure> {
  return pageOf(raw, (entry) => {
    const decoded = decodeCommitEntry(entry);
    if (Exit.isFailure(decoded)) return null;
    const commit = decoded.value;
    const timestamp = commit.committerTimestamp ?? commit.authorTimestamp;
    if (timestamp == null) return null;
    const author = toActor(commit.author);
    return {
      oid: commit.id,
      messageHeadline: (commit.message ?? "").split("\n")[0] ?? "",
      committedDate: isoFromEpoch(timestamp),
      authors: author === null ? [] : [author],
    };
  });
}

function toBuildStatus(state: string | null | undefined): PullRequestCheckStatus {
  switch (state?.toUpperCase()) {
    case "SUCCESSFUL":
      return "success";
    case "FAILED":
      return "failure";
    case "INPROGRESS":
      return "pending";
    case "CANCELLED":
      return "cancelled";
    default:
      return "neutral";
  }
}

export function decodeDataCenterBuildStatusesJson(
  raw: string,
): Result.Result<BitbucketDataCenterPage<PullRequestCheck>, DecodeFailure> {
  const page = pageOf(raw, (entry) => {
    const decoded = decodeBuildStatusEntry(entry);
    if (Exit.isFailure(decoded)) return null;
    const status = decoded.value;
    const name = trimmed(status.name) ?? trimmed(status.key);
    if (name === null) return null;
    return {
      check: {
        name,
        status: toBuildStatus(status.state),
        description: trimmed(status.description),
        url: trimmed(status.url),
      },
      workflowName: trimmed(status.key),
      at: status.dateAdded == null ? null : isoFromEpoch(status.dateAdded),
    };
  });
  return Result.map(page, (value) => ({ ...value, items: dedupeChecks(value.items) }));
}

export function decodeDataCenterUsersJson(
  raw: string,
): Result.Result<BitbucketDataCenterPage<PullRequestReviewerCandidate>, DecodeFailure> {
  return pageOf(raw, (entry) => {
    const decoded = decodeUserEntry(entry);
    if (Exit.isFailure(decoded)) return null;
    const actor = toActor(decoded.value);
    return actor === null ? null : { ...actor, id: actor.login, kind: "user", isRequested: false };
  });
}

export function dataCenterMergeability(
  status: typeof RawMergeStatusSchema.Type,
): PullRequestMergeability {
  if (status.conflicted === true || status.outcome === "CONFLICTED") return "conflicting";
  return status.outcome === "CLEAN" || status.canMerge === true ? "mergeable" : "unknown";
}

export function dataCenterCloneUrls(
  raw: typeof RawCloneRepositorySchema.Type,
): SourceControlRepositoryCloneUrls {
  const nameWithOwner = `${raw.project.key}/${raw.slug}`;
  const clone = raw.links?.clone ?? [];
  const http = clone.find((entry) => entry.name.toLowerCase() === "http")?.href;
  const ssh = clone.find((entry) => entry.name.toLowerCase() === "ssh")?.href;
  const url = http ?? raw.links?.self?.[0]?.href ?? nameWithOwner;
  return { nameWithOwner, url, sshUrl: ssh ?? url };
}

/** Line counts read from a unified patch, for a host whose API reports none. */
export function diffStatFromPatch(patch: string): BitbucketDiffStat {
  let additions = 0;
  let deletions = 0;
  let changedFiles = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) changedFiles += 1;
    else if (line.startsWith("+") && !line.startsWith("+++ ")) additions += 1;
    else if (line.startsWith("-") && !line.startsWith("--- ")) deletions += 1;
  }
  return { additions, deletions, changedFiles };
}
