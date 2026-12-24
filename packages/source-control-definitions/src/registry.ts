import * as Bitbucket from "@t3tools/source-control-bitbucket/shared/definition";
import * as BitbucketDataCenter from "@t3tools/source-control-bitbucket-data-center/shared/definition";
import { makeSourceControlDefinitionRegistry } from "@t3tools/source-control-core/shared/definition";
import * as GitHub from "@t3tools/source-control-github/shared/definition";

/** GitHub comes first as the client default for unknown hosts. */
export const builtInSourceControlDefinitions = makeSourceControlDefinitionRegistry(
  [GitHub.definition, Bitbucket.definition, BitbucketDataCenter.definition],
  {
    recognizeRemotesIn: [
      GitHub.definition.kind,
      // Bitbucket Cloud also claims self-hosted names, for a server too old to tell them apart.
      BitbucketDataCenter.definition.kind,
      Bitbucket.definition.kind,
    ],
  },
);
