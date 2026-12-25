import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import * as GitHubEnterprise from "./GitHubEnterprise.ts";
import { GitHubApiAuthenticationError } from "./GitHubRequestPolicy.ts";
import * as GitHubRest from "./GitHubRest.ts";

const restAnswering = (
  answer: (host: string, path: string) => GitHubRest.GitHubRestResponse | null,
) =>
  GitHubRest.GitHubRest.of({
    rest: (input) => {
      const response = answer(input.host, input.path);
      return response === null
        ? Effect.fail(
            new GitHubApiAuthenticationError({ host: input.host, operation: input.operation }),
          )
        : Effect.succeed(response);
    },
    credential: () =>
      Effect.succeed({ token: Redacted.make("token"), fingerprint: "f", source: "gh" as const }),
    appCredential: () => Effect.succeedNone,
    withRepositoryAccount: (_input, effect) => effect,
  });

const ok = (body: string, headers: Record<string, string> = {}) => ({
  status: 200,
  headers,
  body,
  truncated: false,
  invalidUtf8: false,
});

const testConnection = (host: string) =>
  Effect.flatMap(GitHubEnterprise.makeTestConnection, (test) => test(host));

describe("GitHubEnterprise.testConnection", () => {
  it.effect("reports a GitHub Enterprise Server version from /meta", () =>
    Effect.gen(function* () {
      const seen: Array<string> = [];
      const result = yield* testConnection("https://GitHub.Corp.Example/").pipe(
        Effect.provideService(
          GitHubRest.GitHubRest,
          restAnswering((host, path) => {
            seen.push(`${host} ${path}`);
            return ok(JSON.stringify({ installed_version: "3.14.2" }));
          }),
        ),
      );
      assert.deepStrictEqual(seen, ["github.corp.example meta"]);
      assert.deepStrictEqual(result, {
        host: "github.corp.example",
        apiUrl: "https://github.corp.example/api/v3",
        version: "3.14.2",
      });
    }),
  );

  it.effect("succeeds without a version on ghe.com", () =>
    Effect.gen(function* () {
      const result = yield* testConnection("acme.ghe.com").pipe(
        Effect.provideService(
          GitHubRest.GitHubRest,
          restAnswering(() => ok("{}")),
        ),
      );
      assert.deepStrictEqual(result, {
        host: "acme.ghe.com",
        apiUrl: "https://api.acme.ghe.com",
        version: null,
      });
    }),
  );

  it.effect("fails with the request's own error or a bad hostname", () =>
    Effect.gen(function* () {
      const refused = yield* testConnection("github.corp.example").pipe(
        Effect.provideService(
          GitHubRest.GitHubRest,
          restAnswering(() => null),
        ),
        Effect.flip,
      );
      assert.strictEqual(
        refused.message,
        "GitHub refused the credential for github.corp.example. Run `gh auth login --hostname github.corp.example`, or check the account in Settings → Source control & issues.",
      );
      const invalid = yield* testConnection("github.corp.example/x").pipe(
        Effect.provideService(
          GitHubRest.GitHubRest,
          restAnswering(() => ok("{}")),
        ),
        Effect.flip,
      );
      assert.strictEqual(invalid._tag, "GitHubEnterpriseHostInvalidError");
    }),
  );
});
