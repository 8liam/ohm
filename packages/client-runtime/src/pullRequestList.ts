import {
  PullRequestInvolvement,
  PullRequestListFilters,
  PullRequestListState,
  type PullRequestListEntry,
  type PullRequestListResult,
} from "@t3tools/contracts/pullRequest";
import * as Schema from "effect/Schema";

import { SavedViewIdentity } from "./savedViews.ts";

/** Newest update first, parsing each row's time once; an unreadable time sorts as 0. */
export function sortByUpdatedAtDesc<T extends Pick<PullRequestListEntry, "updatedAt">>(
  entries: ReadonlyArray<T>,
): Array<T> {
  return entries
    .map((entry) => ({ entry, updatedAtMs: Date.parse(entry.updatedAt) || 0 }))
    .sort((left, right) => right.updatedAtMs - left.updatedAtMs)
    .map(({ entry }) => entry);
}

/**
 * Rows to request line counts for next, out of those without any. Some hosts never supply counts,
 * so rows no answer has covered go first; after them the rest repeat, which lets a refresh retry them.
 */
export function nextPullRequestStatsRows<Row>(
  uncounted: ReadonlyArray<Row>,
  wasAnswered: (row: Row) => boolean,
  limit: number,
): ReadonlyArray<Row> {
  const unanswered = uncounted.filter((row) => !wasAnswered(row));
  return (unanswered.length > 0 ? unanswered : uncounted).slice(0, limit);
}

/** A pull request list's saved filters, per environment scope. */
export const PullRequestListControls = Schema.Struct({
  state: PullRequestListState,
  involvement: PullRequestInvolvement,
  filters: PullRequestListFilters,
  projectId: Schema.optional(Schema.String),
  projectEnvironmentId: Schema.optional(Schema.String),
  sort: Schema.Literals(["updated", "created", "oldest"]),
});
export type PullRequestListControls = typeof PullRequestListControls.Type;

export const PullRequestSavedView = Schema.Struct({
  ...SavedViewIdentity.fields,
  environmentId: Schema.NullOr(Schema.String),
  controls: PullRequestListControls,
  query: Schema.String,
});
export type PullRequestSavedView = typeof PullRequestSavedView.Type;

export interface PullRequestListAnsweredHead {
  readonly environmentId: string;
  readonly projectId?: string | undefined;
  readonly projectIds?: readonly string[] | undefined;
  readonly head: Pick<PullRequestListResult, "errors" | "providers" | "viewers">;
}

export type PullRequestSavedViewScope = Pick<
  PullRequestSavedView,
  "environmentId" | "controls" | "query"
>;
