import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { AcpRegistrySettings, AmpSettings } from "@t3tools/provider-acp-registry/settings";
import * as AcpRegistrySupport from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import {
  AMP_ACP_AGENT_ID,
  ampEnvironmentVariables,
  makeAcpRegistryTextGeneration,
} from "@t3tools/provider-acp-registry/testing";
import { ProviderHost } from "@t3tools/provider-core/server/ProviderHost";
import * as TestProviderHost from "@t3tools/provider-testing/TestProviderHost";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

export const AMP_EVAL_INSTANCE_ID = ProviderInstanceId.make("amp");

const AMP_DEFAULT_SETTINGS = Schema.decodeSync(AmpSettings)({});
const AMP_REGISTRY_SETTINGS = Schema.decodeSync(AcpRegistrySettings)({
  source: "registry",
  agentId: AMP_ACP_AGENT_ID,
});

/** Text generation on the signed-in `amp` CLI, as the server runs it for the default Amp instance. */
export const makeAmpTextGeneration = Effect.gen(function* () {
  const { paths } = yield* ProviderHost;
  const path = yield* Path.Path;
  const catalog = yield* AcpRegistrySupport.makeAcpRegistryCatalog({
    cacheDir: paths.providerStatusCacheDir,
    toolsDir: path.join(paths.baseDir, "tools"),
  });
  const environment: NodeJS.ProcessEnv = { ...process.env };
  for (const [name, value] of ampEnvironmentVariables(AMP_DEFAULT_SETTINGS)) {
    environment[name] = value;
  }
  return yield* makeAcpRegistryTextGeneration({
    instanceId: AMP_EVAL_INSTANCE_ID,
    settings: AMP_REGISTRY_SETTINGS,
    environment,
  }).pipe(Effect.provideService(AcpRegistrySupport.AcpRegistryCatalog, catalog));
});

const layerPlatform = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);

/** Everything `makeAmpTextGeneration` needs, with provider state in a scoped temp directory. */
export const layerAmpTextGeneration = Layer.mergeAll(
  layerPlatform,
  FetchHttpClient.layer,
  TestProviderHost.layer().pipe(Layer.provide(layerPlatform)),
  Layer.succeed(HostProcess.Environment, process.env),
);
