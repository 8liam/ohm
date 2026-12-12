import { assert, describe, it } from "@effect/vitest";

import {
  defaultGitHubHost,
  gitHubApiUrls,
  gitHubEnterpriseHost,
  normalizeGitHubHost,
} from "./gitHubHost.ts";

describe("gitHubApiUrls", () => {
  it("derives REST and GraphQL endpoints for each kind of GitHub host", () => {
    const fixtures = [
      ["github.com", "https://api.github.com", "https://api.github.com/graphql"],
      ["GitHub.com", "https://api.github.com", "https://api.github.com/graphql"],
      ["acme.ghe.com", "https://api.acme.ghe.com", "https://api.acme.ghe.com/graphql"],
      [
        "github.corp.example",
        "https://github.corp.example/api/v3",
        "https://github.corp.example/api/graphql",
      ],
      [
        "git.acme.internal:8443",
        "https://git.acme.internal:8443/api/v3",
        "https://git.acme.internal:8443/api/graphql",
      ],
    ] as const;
    for (const [host, rest, graphql] of fixtures) {
      assert.deepStrictEqual(gitHubApiUrls(host), { rest, graphql }, host);
    }
  });
});

describe("gitHubEnterpriseHost", () => {
  it("normalizes what a user pastes and rejects anything but a hostname", () => {
    assert.strictEqual(
      normalizeGitHubHost(" https://GitHub.Corp.Example/ "),
      "github.corp.example",
    );
    assert.strictEqual(normalizeGitHubHost("acme.ghe.com"), "acme.ghe.com");
    assert.strictEqual(normalizeGitHubHost(""), null);
    assert.strictEqual(normalizeGitHubHost("github.corp.example/evil"), null);
    assert.strictEqual(normalizeGitHubHost("user@github.corp.example"), null);
  });

  it("reads the host only while the setting is on", () => {
    const githubEnterpriseHost = "github.corp.example";
    assert.strictEqual(
      gitHubEnterpriseHost({ enableGitHubEnterprise: false, githubEnterpriseHost }),
      null,
    );
    assert.strictEqual(
      gitHubEnterpriseHost({ enableGitHubEnterprise: true, githubEnterpriseHost }),
      "github.corp.example",
    );
    assert.strictEqual(
      gitHubEnterpriseHost({ enableGitHubEnterprise: true, githubEnterpriseHost: "not a host" }),
      null,
    );
  });

  it("defaults to the enterprise host, then GH_HOST, then github.com", () => {
    assert.strictEqual(
      defaultGitHubHost({ enterpriseHost: "acme.ghe.com", ghHost: "github.corp.example" }),
      "acme.ghe.com",
    );
    assert.strictEqual(
      defaultGitHubHost({ enterpriseHost: null, ghHost: "GitHub.Corp.Example" }),
      "github.corp.example",
    );
    assert.strictEqual(
      defaultGitHubHost({ enterpriseHost: null, ghHost: undefined }),
      "github.com",
    );
  });
});
