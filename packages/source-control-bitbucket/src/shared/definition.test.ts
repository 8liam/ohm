import {
  makeSourceControlDefinitionRegistry,
  recognizeRemoteWith,
} from "@t3tools/source-control-core/shared/definition";
import { describe, expect, it } from "vite-plus/test";

import {
  bitbucketDataCenterServerFromSettings,
  parseBitbucketDataCenterServerUrl,
} from "./dataCenter.ts";
import { definition } from "./definition.ts";

const parse = (url: string) => definition.parseChangeRequestUrl(new URL(url));

describe("Bitbucket change request URLs", () => {
  it("reads a pull request on Bitbucket hosts", () => {
    expect(
      definition.isChangeRequestReference(
        "https://bitbucket.org/workspace/repo/pull-requests/5/diff",
      ),
    ).toBe(true);
    expect(parse("https://bitbucket.org/workspace/repo/pull-requests/5/diff")).toEqual({
      host: "bitbucket.org",
      repository: "workspace/repo",
      number: 5,
      repositoryUrl: "https://bitbucket.org/workspace/repo",
    });
    expect(parse("https://code.bitbucket.example.test/team/repo/pull-requests/6")).toMatchObject({
      host: "code.bitbucket.example.test",
      number: 6,
    });
  });
});

describe("Bitbucket commit URLs", () => {
  const sha = "a".repeat(40);
  const parseCommit = (url: string) => definition.parseCommitUrl(new URL(url));

  it("reads pull request commit URLs and rejects ranges or non-Bitbucket hosts", () => {
    expect(
      parseCommit(`https://bitbucket.org/Workspace/Repo/pull-requests/5/commits/${sha}`),
    ).toEqual({
      host: "bitbucket.org",
      repository: "workspace/repo",
      sha,
    });
    for (const url of [
      `https://bitbucket.org/workspace/repo/pull-requests/5/commits/${sha}..${sha}`,
      `https://bitbucket.org/workspace/repo/pull-requests/5/commits`,
      `https://example.test/workspace/repo/pull-requests/5/commits/${sha}`,
    ]) {
      expect(parseCommit(url), url).toBeNull();
    }
  });
});

describe("Bitbucket remotes", () => {
  const recognize = (url: string) => recognizeRemoteWith(definition, url);

  it("recognises bitbucket.org and hosts with a bitbucket label", () => {
    expect(recognize("git@bitbucket.org:workspace/repo.git")).toEqual({
      kind: "bitbucket",
      name: "Bitbucket",
      baseUrl: "https://bitbucket.org",
    });
    expect(recognize("https://bitbucket.example.com/workspace/repo.git")?.name).toBe(
      "Bitbucket Data Center",
    );
    expect(recognize("https://notbitbucket.example.com/workspace/repo.git")).toBeNull();
  });

  it.each(["git@ssh.bitbucket.org:workspace/repo.git"])(
    "recognises Bitbucket Cloud's SSH host in %s",
    (url) => {
      expect(recognize(url)).toEqual({
        kind: "bitbucket",
        name: "Bitbucket",
        baseUrl: "https://bitbucket.org",
      });
    },
  );
});

describe("Bitbucket repository keys", () => {
  const registry = makeSourceControlDefinitionRegistry([definition]);

  it.each(["git@bitbucket.org:Workspace/Repo.git", "git@ssh.bitbucket.org:Workspace/Repo.git"])(
    "names %s on bitbucket.org, where its pull requests live",
    (remoteUrl) => {
      const canonicalKey = registry.repositoryKeyFromRemote(remoteUrl);
      expect(canonicalKey).toBe("bitbucket.org/workspace/repo");
      const link = parse("https://bitbucket.org/workspace/repo/pull-requests/5")!;
      expect(
        definition.isChangeRequestInRepository(
          {
            canonicalKey,
            displayName: "workspace/repo",
            locator: { source: "git-remote", remoteName: "origin", remoteUrl },
          },
          link,
        ),
      ).toBe(true);
    },
  );
});

describe("Bitbucket Data Center", () => {
  const registry = makeSourceControlDefinitionRegistry([definition]);

  it("accepts an https server URL with a context path and nothing else", () => {
    expect(parseBitbucketDataCenterServerUrl(" https://Git.Example.com:8443/bitbucket/ ")).toEqual({
      ok: true,
      server: {
        url: "https://git.example.com:8443/bitbucket",
        origin: "https://git.example.com:8443",
        basePath: "/bitbucket",
        hostname: "git.example.com",
        host: "git.example.com:8443",
      },
    });
    expect(parseBitbucketDataCenterServerUrl("")).toBeNull();
    expect(parseBitbucketDataCenterServerUrl("http://git.example.com")).toEqual({
      ok: false,
      reason: "not-https",
    });
    expect(parseBitbucketDataCenterServerUrl("https://me:pw@git.example.com")).toEqual({
      ok: false,
      reason: "credentials",
    });
    expect(parseBitbucketDataCenterServerUrl("git.example.com")).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("reads the configured server from settings, ignoring an invalid URL", () => {
    const read = (bitbucketServerUrl: string) =>
      bitbucketDataCenterServerFromSettings({
        sourceControlHosts: { bitbucket: { bitbucketServerUrl } },
      })?.url ?? null;
    expect(read("https://git.example.com/")).toBe("https://git.example.com");
    expect(read("http://git.example.com")).toBeNull();
    expect(bitbucketDataCenterServerFromSettings({ sourceControlHosts: {} })).toBeNull();
  });

  it.each([
    "https://git.example.com/bitbucket/scm/PLAT/web.git",
    "ssh://git@git.example.com:7999/plat/web.git",
  ])("keys %s by project and repository", (remote) => {
    expect(registry.repositoryKeyFromRemote(remote)).toBe("git.example.com/plat/web");
  });

  it("reads pull requests and commits under project and personal repositories", () => {
    expect(
      parse("https://git.example.com/bitbucket/projects/PLAT/repos/web/pull-requests/7/overview"),
    ).toEqual({
      host: "git.example.com",
      repository: "plat/web",
      number: 7,
      repositoryUrl: "https://git.example.com/bitbucket/projects/PLAT/repos/web",
    });
    expect(parse("https://git.example.com/users/ada/repos/notes/pull-requests/2")).toMatchObject({
      repository: "~ada/notes",
      repositoryUrl: "https://git.example.com/users/ada/repos/notes",
    });
    const sha = "a".repeat(40);
    expect(
      definition.parseCommitUrl?.(
        new URL(`https://git.example.com/projects/PLAT/repos/web/commits/${sha}`),
      ),
    ).toEqual({ host: "git.example.com", repository: "plat/web", sha });
  });

  it("builds pull request URLs below the context path an http remote names", () => {
    expect(
      definition.changeRequestUrl({
        host: "git.example.com",
        repository: "plat/web",
        number: 7,
        remoteUrl: "https://git.example.com/bitbucket/scm/plat/web.git",
      }),
    ).toBe("https://git.example.com/bitbucket/projects/PLAT/repos/web/pull-requests/7");
    expect(
      definition.changeRequestUrl({
        host: "git.example.com",
        repository: "plat/web",
        number: 7,
        remoteUrl: "ssh://git@git.example.com:7999/plat/web.git",
      }),
    ).toBe("https://git.example.com/projects/PLAT/repos/web/pull-requests/7");
  });

  it("clones a Data Center head from the server's /scm path", () => {
    expect(
      definition.checkoutCommand({
        number: 7,
        headBranch: "feature/checkout",
        headRepositoryNameWithOwner: "PLAT/web",
        repositoryUrl: "https://git.example.com/bitbucket/projects/PLAT/repos/web",
      }),
    ).toBe(
      "git clone --single-branch --branch feature/checkout https://git.example.com/bitbucket/scm/PLAT/web.git t3code-pr-7",
    );
  });
});
