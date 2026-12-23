import type {
  ServerNpmRelease,
  ServerNpmReleaseError,
  ServerNpmReleaseInput,
} from "@t3tools/contracts/server";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

// Ohm publishes no npm package, and the `t3` package on npm belongs to T3 Code.
export class NpmRelease extends Context.Service<
  NpmRelease,
  {
    readonly get: (
      input: ServerNpmReleaseInput,
    ) => Effect.Effect<ServerNpmRelease | null, ServerNpmReleaseError>;
  }
>()("t3/cloud/npmRelease") {}

export const layer = Layer.succeed(
  NpmRelease,
  NpmRelease.of({ get: Effect.fn("NpmRelease.get")(() => Effect.succeed(null)) }),
);
