import {
  OrchestrationV2GetNativeChildWorkError,
  type OrchestrationV2GetNativeChildWorkInput,
  type OrchestrationV2GetNativeChildWorkResult,
} from "@t3tools/contracts/orchestrationV2";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

/**
 * Reads what a provider-native subagent's children did, on demand. Amp and Copilot stream real
 * child sessions, so no built-in driver has hidden child work; the RPC stays for older clients.
 */
export class NativeChildWorkQuery extends Context.Service<
  NativeChildWorkQuery,
  {
    readonly getNativeChildWork: (
      input: OrchestrationV2GetNativeChildWorkInput,
    ) => Effect.Effect<
      OrchestrationV2GetNativeChildWorkResult,
      OrchestrationV2GetNativeChildWorkError
    >;
  }
>()("t3/orchestration-v2/NativeChildWorkQuery") {}

const NO_CHILDREN: OrchestrationV2GetNativeChildWorkResult = { children: [] };

export const layer = Layer.succeed(
  NativeChildWorkQuery,
  NativeChildWorkQuery.of({
    getNativeChildWork: Effect.fn("NativeChildWorkQuery.getNativeChildWork")(() =>
      Effect.succeed(NO_CHILDREN),
    ),
  }),
);
