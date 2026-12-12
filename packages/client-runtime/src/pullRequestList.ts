import {
  PullRequestInvolvement,
  PullRequestListFilters,
  PullRequestListState,
  type PullRequestListResult,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { SavedViewIdentity } from "./savedViews.ts";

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
