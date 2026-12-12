import * as Schema from "effect/Schema";

export class BitbucketDataCenterNotConfiguredError extends Schema.TaggedError<BitbucketDataCenterNotConfiguredError>()(
  "BitbucketDataCenterNotConfiguredError",
  {
    /** What is wrong with a server URL that is saved but unusable. */
    problem: Schema.optional(Schema.String),
  },
) {
  get detail(): string {
    return (
      this.problem ??
      "No Bitbucket Data Center is configured. Add its server URL and an HTTP access token in Settings → Source control & issues."
    );
  }

  override get message(): string {
    return `Bitbucket Data Center failed: ${this.detail}`;
  }
}

/** An operation the Data Center REST API has no endpoint for. */
export class BitbucketDataCenterUnsupportedError extends Schema.TaggedError<BitbucketDataCenterUnsupportedError>()(
  "BitbucketDataCenterUnsupportedError",
  {
    operation: Schema.String,
    reason: Schema.String,
  },
) {
  get detail(): string {
    return `Bitbucket Data Center does not support ${this.operation}: ${this.reason}`;
  }

  override get message(): string {
    return `Bitbucket Data Center failed in ${this.operation}: ${this.detail}`;
  }
}

export type BitbucketDataCenterError =
  | BitbucketDataCenterNotConfiguredError
  | BitbucketDataCenterUnsupportedError;
