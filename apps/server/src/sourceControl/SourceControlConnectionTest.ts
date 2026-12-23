import type {
  SourceControlConnectionTestInput,
  SourceControlConnectionTestResult,
} from "@t3tools/contracts/sourceControl";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as SourceControlBuiltInDrivers from "./builtInDrivers.ts";

/** Calls a self-hosted forge with the server's saved settings and reports what it answered. */
export class SourceControlConnectionTest extends Context.Service<
  SourceControlConnectionTest,
  {
    readonly test: (
      input: SourceControlConnectionTestInput,
    ) => Effect.Effect<SourceControlConnectionTestResult>;
  }
>()("t3/sourceControl/SourceControlConnectionTest") {}

const make = Effect.gen(function* () {
  const drivers = yield* SourceControlBuiltInDrivers.SourceControlDrivers;

  return SourceControlConnectionTest.of({
    test: Effect.fn("SourceControlConnectionTest.test")(function* (input) {
      const testConnection = (yield* drivers.get(input.provider))?.testConnection;
      return testConnection === undefined
        ? ({
            _tag: "failed",
            detail: `This server has no connection test for ${input.provider}.`,
          } satisfies SourceControlConnectionTestResult)
        : yield* testConnection;
    }),
  });
});

export const layer = Layer.effect(SourceControlConnectionTest, make);
