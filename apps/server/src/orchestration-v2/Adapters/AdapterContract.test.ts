import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  AcpProviderCapabilities,
  makeAcpAdapter,
  type AcpAdapterFlavor,
} from "@t3tools/provider-acp/server/adapter";
import { makeAcpContractDriver } from "@t3tools/provider-acp/testing";
import * as AdapterContract from "@t3tools/provider-testing/adapterContract";
import { resolveSelfInvocation } from "@t3tools/shared/nodeRuntime";
import * as Effect from "effect/Effect";

const GENERIC_ACP_DRIVER = ProviderDriverKind.make("acpRegistry");

AdapterContract.suite(
  "Generic ACP adapter",
  makeAcpContractDriver({
    driver: GENERIC_ACP_DRIVER,
    defaultModel: "acp-test-model",
    makeAdapter: ({ attach }) =>
      Effect.gen(function* () {
        const selfInvocation = yield* resolveSelfInvocation();
        const flavor: AcpAdapterFlavor = {
          driver: GENERIC_ACP_DRIVER,
          capabilities: AcpProviderCapabilities,
          makeRuntime: (input) => Effect.succeed(attach(input)),
        };
        return yield* makeAcpAdapter({
          instanceId: ProviderInstanceId.make("acp-contract"),
          flavor,
          selfInvocation,
        });
      }),
  }),
);
