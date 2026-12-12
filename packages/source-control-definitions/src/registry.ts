import * as Bitbucket from "@t3tools/source-control-bitbucket/shared/definition";
import { makeSourceControlDefinitionRegistry } from "@t3tools/source-control-core/shared/definition";
import * as GitHub from "@t3tools/source-control-github/shared/definition";

/** GitHub comes first as the client default for unknown hosts. */
export const builtInSourceControlDefinitions = makeSourceControlDefinitionRegistry(
  [GitHub.definition, Bitbucket.definition],
  {
    recognizeRemotesIn: [GitHub.definition.kind, Bitbucket.definition.kind],
  },
);
