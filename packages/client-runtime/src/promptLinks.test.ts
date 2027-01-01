import type { RepositoryIdentity } from "@t3tools/contracts/environment";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { describe, expect, it } from "vite-plus/test";

import {
  findPromptLinkProjects,
  findPromptLinkPullRequestThread,
  promptLinkRepositoryOf,
  parseNewThreadLink,
  resolvePromptLinkModelSelection,
} from "./promptLinks.ts";

const github = (path: string) => ({
  host: "github.com",
  path,
  url: `https://github.com/${path}`,
});

describe("parseNewThreadLink", () => {
  const parse = (params: Record<string, string>) =>
    parseNewThreadLink(new URLSearchParams(params).toString());

  it("reads a repository by GitHub short form or by any known host's URL", () => {
    expect(
      parseNewThreadLink(
        "?prompt=Rate+me&repo=https://github.com/pingdotgg/t3code.git&provider=Codex&model=gpt-5",
      ),
    ).toEqual({
      ok: true,
      value: {
        kind: "new",
        prompt: { text: "Rate me", hiddenCharacters: 0 },
        repository: github("pingdotgg/t3code"),
        provider: "codex",
        model: "gpt-5",
      },
    });
    for (const [repo, repository] of [
      ["octocat/Hello-World", github("octocat/Hello-World")],
      ["http://github.com/octocat/Hello-World", github("octocat/Hello-World")],
      ["https://www.github.com/octocat/Hello-World", github("octocat/Hello-World")],
      ["https://github.com/octocat/Hello-World?tab=readme-ov-file", github("octocat/Hello-World")],
      ["https://github.com/octocat/Hello-World/#readme", github("octocat/Hello-World")],
      ["https://github.com/octocat/Hello-World/tree/main", github("octocat/Hello-World")],
      ["https://github.com/octocat/Hello-World/pull/3/files", github("octocat/Hello-World")],
      [
        "https://github.com/octocat/Hello-World/commit/0123456789abcdef0123456789abcdef01234567",
        github("octocat/Hello-World"),
      ],
      [
        "https://bitbucket.org/atlassian/radar/pull-requests/92",
        {
          host: "bitbucket.org",
          path: "atlassian/radar",
          url: "https://bitbucket.org/atlassian/radar",
        },
      ],
      [
        "https://bitbucket.org/atlassian/python-bitbucket/src/main/README.md",
        {
          host: "bitbucket.org",
          path: "atlassian/python-bitbucket",
          url: "https://bitbucket.org/atlassian/python-bitbucket",
        },
      ],
    ] as const) {
      const link = parse({ prompt: "x", repo });
      expect(link.ok && link.value.kind === "new" && link.value.repository).toEqual(repository);
    }
  });

  it("reads a pull request by GitHub short form or by any known host's URL", () => {
    const t3code = { repository: github("pingdotgg/t3code"), number: 42 };
    for (const [pr, pullRequest] of [
      ["pingdotgg/t3code/42", t3code],
      ["pingdotgg/t3code#42", t3code],
      ["https://github.com/pingdotgg/t3code/pull/42/files", t3code],
      [
        "https://bitbucket.org/atlassian/python-bitbucket/pull-requests/7/overview",
        {
          repository: {
            host: "bitbucket.org",
            path: "atlassian/python-bitbucket",
            url: "https://bitbucket.org/atlassian/python-bitbucket",
          },
          number: 7,
        },
      ],
    ] as const) {
      const route = { "bitbucket.org": "pull-requests" }[pullRequest.repository.host] ?? "pull";
      const expected = {
        ...pullRequest,
        url: `${pullRequest.repository.url}/${route}/${pullRequest.number}`,
      };
      expect(parse({ pr })).toEqual({
        ok: true,
        value: { kind: "pull-request", pullRequest: expected, prompt: null },
      });
    }
  });

  it("gives the address Git can clone for a Bitbucket Data Center pull request", () => {
    const link = parse({
      pr: "https://bitbucket.example.test/projects/WEB/repos/shop/pull-requests/42",
    });
    expect(
      link.ok && link.value.kind === "pull-request" && link.value.pullRequest.repository.url,
    ).toBe("https://bitbucket.example.test/scm/WEB/shop.git");
  });

  it("refuses repositories and pull requests it cannot read", () => {
    for (const repo of ["../etc", "https://example.test/a/b", "file:///etc/passwd", "a"]) {
      expect(parse({ prompt: "x", repo }).ok).toBe(false);
    }
    // Pages that are not a repository, and Bitbucket Data Center routes no definition reads.
    for (const repo of [
      "https://github.com/a/b/issues/9",
      "https://github.com/a/b/c",
      "https://bitbucket.org/ws/web/downloads/app.zip",
      "https://bitbucket.example.test/projects/PROJ/repos/web/browse",
      "https://bitbucket.example.test/scm/proj/web.git",
    ]) {
      expect(parse({ prompt: "x", repo }).ok, repo).toBe(false);
    }
    for (const pr of ["a/b", "https://example.test/a/b/pull/1", "https://github.com/a/b/pull/0"]) {
      expect(parse({ pr }).ok).toBe(false);
    }
  });

  describe("on a self-hosted hostname that does not name its host", () => {
    const url = "https://git.example.com/acme/web";
    const repo = { prompt: "Review", repo: url };
    const pr = { pr: `${url}/pulls/7` };
    const forgejo = (canonicalKey: string, remoteUrl: string, webUrl: string) => ({
      repositoryIdentity: {
        canonicalKey,
        locator: { source: "git-remote", remoteName: "origin", remoteUrl },
        provider: SourceControlProviderKind.make("forgejo"),
        webUrl,
      } satisfies RepositoryIdentity,
    });
    const https = forgejo("git.example.com/acme/web", `${url}.git`, url);
    const read = (
      params: Record<string, string>,
      options: Parameters<typeof parseNewThreadLink>[2],
    ) => {
      const link = parseNewThreadLink(new URLSearchParams(params).toString(), undefined, options);
      if (!link.ok) return null;
      return link.value.kind === "new" ? link.value.repository : link.value.pullRequest.repository;
    };

    it("opens the project whose checkout vouches for the host, and refuses without one", () => {
      const alias = forgejo("ssh.example.com/acme/web", "git@ssh.example.com:acme/web.git", url);
      const repository = { host: "git.example.com", path: "acme/web", url };
      for (const project of [https, alias]) {
        for (const params of [repo, pr, { ...repo, repo: `${url}/src/branch/main` }]) {
          expect(read(params, { projects: [project] })).toEqual(repository);
        }
        expect(findPromptLinkProjects([project], repository)).toEqual([project]);
        expect(promptLinkRepositoryOf(project.repositoryIdentity)).toEqual(repository);
      }
      expect(read({ ...repo, repo: `${url}/issues/7` }, { projects: [https] })).toBeNull();
      const elsewhere = forgejo("git.example.org/acme/web", "https://git.example.org/acme/web", "");
      for (const params of [repo, pr]) {
        expect(read(params, { projects: [elsewhere] })).toBeNull();
        expect(read(params, { anyHost: true })).toEqual(repository);
      }
    });

    it("copies the web port, and opens only a checkout of the server on it", () => {
      const ported = "https://git.example.com:3000/acme/web";
      const key = "git.example.com/acme/web";
      const ssh = "git@git.example.com:acme/web.git";
      const standard = [https, forgejo(key, ssh, url)];
      for (const project of [forgejo(key, `${ported}.git`, ported), forgejo(key, ssh, ported)]) {
        const copied = promptLinkRepositoryOf(project.repositoryIdentity);
        expect(copied?.url).toBe(ported);
        expect(findPromptLinkProjects([...standard, project], copied!)).toEqual([project]);
      }
      const project = forgejo(key, `${ported}.git`, ported);
      const otherPort = { ...repo, repo: "https://git.example.com:4000/acme/web" };
      expect(read(otherPort, { projects: [project] })).toBeNull();
    });
  });
});

const identity = (canonicalKey: string, origin?: string): RepositoryIdentity => ({
  canonicalKey,
  locator: { source: "git-remote", remoteName: "origin", remoteUrl: `https://${canonicalKey}` },
  ...(origin ? { origin: { canonicalKey: origin } } : {}),
});

describe("findPromptLinkProjects", () => {
  it("keeps exact matches in order, never a fork of the repository or an archived project", () => {
    const projects = [
      {
        id: "fork",
        repositoryIdentity: identity("github.com/pingdotgg/t3code", "github.com/me/t3code"),
      },
      { id: "none", repositoryIdentity: null },
      {
        id: "archived",
        archivedAt: "2026-12-01T00:00:00.000Z",
        repositoryIdentity: identity("github.com/pingdotgg/t3code"),
      },
      { id: "recent", repositoryIdentity: identity("github.com/PingDotGG/T3Code") },
      { id: "older", repositoryIdentity: identity("github.com/pingdotgg/t3code") },
    ];
    const ids = (path: string) =>
      findPromptLinkProjects(projects, github(path)).map((project) => project.id);
    expect(ids("pingdotgg/t3code")).toEqual(["recent", "older"]);
    expect(ids("me/t3code")).toEqual(["fork"]);
    expect(ids("gitlab/x")).toEqual([]);

    expect(
      findPromptLinkProjects(
        [
          {
            id: "archived-only",
            archivedAt: "2026-12-01T00:00:00.000Z",
            repositoryIdentity: identity("github.com/pingdotgg/t3code"),
          },
        ],
        github("pingdotgg/t3code"),
      ),
    ).toEqual([]);
  });

  it("matches a Bitbucket checkout cloned over its SSH host", () => {
    const projects = [
      { id: "ssh", repositoryIdentity: identity("altssh.bitbucket.org/acme/web") },
      { id: "github", repositoryIdentity: identity("github.com/acme/web") },
    ];
    const repository = {
      host: "bitbucket.org",
      path: "Acme/Web",
      url: "https://bitbucket.org/Acme/Web",
    };
    expect(findPromptLinkProjects(projects, repository).map((project) => project.id)).toEqual([
      "ssh",
    ]);
  });
});

describe("findPromptLinkPullRequestThread", () => {
  it("takes the newest open linked thread, never a side chat that inherited the link", () => {
    const link: ThreadPullRequestLink = {
      host: "github.com",
      repository: "acme/web",
      number: 7,
      url: "https://github.com/acme/web/pull/7",
      source: "manual",
      linkedAt: "2026-01-01T00:00:00.000Z",
      snapshot: null,
      stack: null,
    };
    const thread = (id: string, updatedAt: string, sideChat?: boolean) => ({
      id,
      updatedAt,
      pullRequests: [link],
      ...(sideChat === undefined ? {} : { lineage: { sideChat } }),
    });
    const found = findPromptLinkPullRequestThread(
      [
        thread("old", "2026-01-01T00:00:00.000Z"),
        thread("parent", "2026-01-02T00:00:00.000Z", false),
        thread("side-chat", "2026-01-03T00:00:00.000Z", true),
        {
          ...thread("archived", "2026-01-04T00:00:00.000Z"),
          archivedAt: "2026-01-04T00:00:00.000Z",
        },
      ],
      { repository: github("acme/web"), number: 7, url: "https://github.com/acme/web/pull/7" },
    );
    expect(found?.id).toBe("parent");
  });
});

describe("resolvePromptLinkModelSelection", () => {
  const provider = (
    instanceId: string,
    driver: string,
    status: "ready" | "warning" | "error" | "disabled" = "ready",
    models: ReadonlyArray<{
      readonly slug: string;
      readonly name: string;
      readonly aliases?: ReadonlyArray<string>;
      readonly isDefault?: boolean;
    }> = [
      { slug: "small", name: "Small" },
      { slug: "big", name: "Big", aliases: ["opus"], isDefault: true },
    ],
  ) => ({
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    status,
    models,
  });

  it("maps the requested provider and model onto a usable instance", () => {
    const providers = [provider("broken", "claudeAgent", "error"), provider("work", "claudeAgent")];
    expect(
      resolvePromptLinkModelSelection(providers, { provider: "claude", model: "small" }),
    ).toEqual({
      selection: { instanceId: "work", model: "small" },
      exact: true,
    });
    expect(
      resolvePromptLinkModelSelection(providers, { provider: "claudeagent", model: "opus" }),
    ).toEqual({
      selection: { instanceId: "work", model: "big" },
      exact: true,
    });
  });

  it("uses the instance default for an unknown model, and nothing for a missing provider", () => {
    const providers = [provider("codex", "codex")];
    expect(
      resolvePromptLinkModelSelection(providers, { provider: "codex", model: "nope" }),
    ).toEqual({
      selection: { instanceId: "codex", model: "big" },
      exact: false,
    });
    expect(
      resolvePromptLinkModelSelection(providers, { provider: "cursor", model: null }),
    ).toBeNull();
  });
});
