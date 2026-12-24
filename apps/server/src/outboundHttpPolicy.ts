import type { ServerSettings } from "@t3tools/contracts/settings";
import {
  definition as bitbucketDataCenter,
  settings as bitbucketDataCenterSettings,
} from "@t3tools/source-control-bitbucket-data-center/shared/definition";
import { readSourceControlHostSettings } from "@t3tools/source-control-core/shared/definition";
import {
  gitHubApiUrls,
  gitHubEnterpriseHostFromSettings,
} from "@t3tools/source-control-github/shared/definition";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import { allowedHostsFromSettings, setAllowedOutboundHosts } from "./outboundHttp.ts";
import * as ServerSettingsModule from "./serverSettings.ts";

/** Servers the user pointed an integration at. Saving the URL is the consent to contact it. */
export function userServerUrls(settings: ServerSettings, envBitbucketServerUrl = ""): string[] {
  const dataCenter = readSourceControlHostSettings(
    bitbucketDataCenterSettings,
    settings.sourceControlHosts[bitbucketDataCenter.kind],
  );
  const urls = [envBitbucketServerUrl, dataCenter.serverUrl];
  const enterprise = gitHubEnterpriseHostFromSettings(settings.sourceControlHosts["github"]);
  if (enterprise !== null) urls.push(enterprise, gitHubApiUrls(enterprise).rest);
  for (const generator of Object.values(settings.textGenerators)) {
    if (generator.enabled) urls.push(generator.baseUrl);
  }
  for (const source of Object.values(settings.usageLimitSources)) {
    if (source.enabled) urls.push(source.url);
  }
  return urls;
}

/** Keeps the egress allowlist in step with the saved and managed settings. */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const envBitbucketServerUrl = Option.getOrElse(
      yield* Config.String("ENCLAVE_BITBUCKET_SERVER_URL").pipe(Config.option),
      () => "",
    );
    const apply = (settings: ServerSettings) =>
      Effect.sync(() =>
        setAllowedOutboundHosts(
          allowedHostsFromSettings(
            settings.egress,
            settings.mcpServers,
            userServerUrls(settings, envBitbucketServerUrl),
          ),
        ),
      );
    const settings = yield* ServerSettingsModule.ServerSettingsService;
    const changes = yield* settings.subscribeChanges;
    yield* settings.getSettings.pipe(
      Effect.flatMap(apply),
      Effect.catch((cause) =>
        Effect.logWarning("egress allowlist kept its defaults: settings did not load", { cause }),
      ),
    );
    yield* changes.pipe(Stream.runForEach(apply), Effect.forkScoped);
  }).pipe(Effect.withSpan("OutboundHttpPolicy.start")),
);
