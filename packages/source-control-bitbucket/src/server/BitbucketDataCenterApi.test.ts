import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import { assert, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import * as TestSourceControlHost from "@t3tools/source-control-testing/TestSourceControlHost";
import * as ConfigProvider from "effect/ConfigProvider";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as BitbucketDataCenterApi from "./BitbucketDataCenterApi.ts";

// Response bodies shaped after the Bitbucket Data Center REST 1.0 reference; no live server.
const SERVER = "https://git.example.com/bitbucket";
const API = `${SERVER}/rest/api/1.0`;
const REPO = `${API}/projects/PLAT/repos/web`;

const repositoryRef = (slug: string, key: string) => ({ slug, project: { key } });

const pullRequestFixture = {
  id: 7,
  version: 3,
  title: "Add checkout page",
  description: "Adds the page.",
  state: "OPEN",
  open: true,
  closed: false,
  createdDate: 1_767_225_600_000,
  updatedDate: 1_767_312_000_000,
  fromRef: {
    id: "refs/heads/feature/checkout",
    displayId: "feature/checkout",
    latestCommit: "a".repeat(40),
    repository: repositoryRef("web", "PLAT"),
  },
  toRef: {
    id: "refs/heads/main",
    displayId: "main",
    latestCommit: "b".repeat(40),
    repository: repositoryRef("web", "PLAT"),
  },
  author: { user: { name: "ada", slug: "ada", displayName: "Ada Lovelace" }, approved: false },
  reviewers: [
    {
      user: { name: "grace", slug: "grace", displayName: "Grace Hopper" },
      approved: true,
      status: "APPROVED",
    },
  ],
  links: { self: [{ href: `${SERVER}/projects/PLAT/repos/web/pull-requests/7` }] },
};

const activitiesFixture = {
  size: 3,
  limit: 50,
  isLastPage: true,
  start: 0,
  values: [
    {
      id: 101,
      createdDate: 1_767_300_000_000,
      user: { name: "grace", displayName: "Grace Hopper" },
      action: "APPROVED",
    },
    {
      id: 102,
      createdDate: 1_767_290_000_000,
      user: { name: "grace", displayName: "Grace Hopper" },
      action: "COMMENTED",
      commentAction: "ADDED",
      comment: {
        id: 11,
        version: 0,
        text: "Rename this?",
        author: { name: "grace", displayName: "Grace Hopper" },
        createdDate: 1_767_290_000_000,
        updatedDate: 1_767_290_000_000,
        state: "RESOLVED",
        comments: [
          {
            id: 12,
            version: 0,
            text: "Done.",
            author: { name: "ada", displayName: "Ada Lovelace" },
            createdDate: 1_767_295_000_000,
            updatedDate: 1_767_295_000_000,
            comments: [],
          },
        ],
      },
      commentAnchor: {
        path: "src/checkout.ts",
        line: 12,
        lineType: "ADDED",
        fileType: "TO",
      },
    },
    {
      id: 103,
      createdDate: 1_767_280_000_000,
      user: { name: "ada", displayName: "Ada Lovelace" },
      action: "COMMENTED",
      commentAction: "ADDED",
      comment: {
        id: 10,
        version: 0,
        text: "Ready for review.",
        author: { name: "ada", displayName: "Ada Lovelace" },
        createdDate: 1_767_280_000_000,
        comments: [],
      },
    },
  ],
};

interface Recorded {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
  readonly body: unknown;
}

function makeLayer(input: {
  readonly respond: (request: {
    readonly method: string;
    readonly url: URL;
    readonly accept: string | undefined;
  }) => Response;
  readonly settings?: Partial<Record<string, string>>;
  readonly remoteUrl?: string;
}) {
  const recorded: Recorded[] = [];
  const execute = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.sync(() => {
      const url = new URL(request.url);
      for (const [key, value] of request.urlParams.params) {
        if (typeof value === "string") url.searchParams.append(key, value);
      }
      const body =
        request.body._tag === "Uint8Array"
          ? JSON.parse(new TextDecoder().decode(request.body.body))
          : undefined;
      recorded.push({
        method: request.method,
        url: url.toString(),
        authorization: request.headers.authorization,
        body,
      });
      return HttpClientResponse.fromWeb(
        request,
        input.respond({ method: request.method, url, accept: request.headers.accept }),
      );
    });
  const settings: ServerSettings = {
    ...DEFAULT_SERVER_SETTINGS,
    sourceControlHosts: {
      bitbucket: {
        bitbucketServerUrl: SERVER,
        bitbucketServerToken: "dc-token",
        ...input.settings,
      },
    },
  };
  const remotes = Effect.succeed(
    Effect.succeed({
      remotes: [
        {
          name: "origin",
          url: input.remoteUrl ?? `${SERVER}/scm/plat/web.git`,
          pushUrl: Option.none(),
          isPrimary: true,
        },
      ],
      freshness: {
        source: "live-local" as const,
        observedAt: DateTime.makeUnsafe("1970-01-01T00:00:00.000Z"),
        expiresAt: Option.none(),
      },
    }),
  );
  const layer = BitbucketDataCenterApi.layer.pipe(
    Layer.provide(SourceControlRateLimit.layer),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, HttpClient.make(execute))),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
    Layer.provideMerge(TestSourceControlHost.layer({ settings, git: { remotes: () => remotes } })),
    Layer.provideMerge(NodeServices.layer),
  );
  return { recorded, layer };
}

const json = (body: unknown, init?: ResponseInit) => Response.json(body, init);

it.effect("tests the connection below the server's context path with the bearer token", () => {
  const { recorded, layer } = makeLayer({
    respond: () =>
      json(
        { version: "8.19.1", buildNumber: "8019001", displayName: "Bitbucket" },
        { headers: { "x-ausername": "ada" } },
      ),
  });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;
    const connection = yield* api.testConnection;

    assert.deepStrictEqual(connection, {
      serverUrl: SERVER,
      version: "8.19.1",
      serverName: "Bitbucket",
      account: "ada",
    });
    assert.deepStrictEqual(recorded[0], {
      method: "GET",
      url: `${API}/application-properties`,
      authorization: "Bearer dc-token",
      body: undefined,
    });
  }).pipe(Effect.provide(layer));
});

it.effect("reports the server's own words when it refuses the token", () => {
  const { layer } = makeLayer({
    respond: () =>
      json(
        {
          errors: [
            {
              context: null,
              message: "Authentication failed. Please check your credentials and try again.",
              exceptionName:
                "com.atlassian.bitbucket.auth.IncorrectPasswordAuthenticationException",
            },
          ],
        },
        { status: 401 },
      ),
  });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;
    const error = yield* Effect.flip(api.testConnection);

    assert.strictEqual(error._tag, "BitbucketResponseError");
    assert.strictEqual(
      error._tag === "BitbucketResponseError" ? error.userFacingDetail : undefined,
      "Authentication failed. Please check your credentials and try again.",
    );
  }).pipe(Effect.provide(layer));
});

it.effect("fails as not configured, sending nothing, when no https server URL is saved", () => {
  const { recorded, layer } = makeLayer({
    respond: () => json({}),
    settings: { bitbucketServerUrl: "http://git.example.com" },
  });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;
    const error = yield* Effect.flip(api.testConnection);

    assert.strictEqual(error._tag, "BitbucketDataCenterNotConfiguredError");
    assert.strictEqual(
      error._tag === "BitbucketDataCenterNotConfiguredError" ? error.detail : undefined,
      "The server URL must start with https://.",
    );
    assert.isNull(yield* api.server);
    assert.lengthOf(recorded, 0);
  }).pipe(Effect.provide(layer));
});

it.effect("claims remotes on the configured host, over https and over ssh on port 7999", () => {
  const { layer } = makeLayer({ respond: () => json({}) });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;

    for (const remote of [
      `${SERVER}/scm/plat/web.git`,
      "ssh://git@git.example.com:7999/plat/web.git",
    ]) {
      assert.deepStrictEqual(yield* api.claimsRemote(remote), {
        kind: "bitbucket",
        name: "Bitbucket Data Center",
        baseUrl: SERVER,
      });
    }
    assert.isNull(yield* api.claimsRemote("git@bitbucket.org:acme/web.git"));
    assert.isTrue(yield* api.servesHost("git.example.com"));
    assert.isFalse(yield* api.servesHost("bitbucket.org"));
  }).pipe(Effect.provide(layer));
});

it.effect("reads a pull request into the shape Cloud's take", () => {
  const { layer } = makeLayer({ respond: () => json(pullRequestFixture) });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterPullRequestApi;
    const pullRequest = yield* api.getPullRequest({ repository: "plat/web", number: 7 });

    assert.deepInclude(pullRequest, {
      number: 7,
      title: "Add checkout page",
      url: `${SERVER}/projects/PLAT/repos/web/pull-requests/7`,
      headBranch: "feature/checkout",
      headSha: "a".repeat(40),
      headRepositoryNameWithOwner: "PLAT/web",
      baseBranch: "main",
      state: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      closedAt: null,
      body: "Adds the page.",
      reviewRequestLogins: ["grace"],
      reviewerIds: ["grace"],
    });
  }).pipe(Effect.provide(layer));
});

it.effect("reads comments, threads, and verdicts from the activity stream", () => {
  const { recorded, layer } = makeLayer({ respond: () => json(activitiesFixture) });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterPullRequestApi;
    const conversation = yield* api.listComments({ repository: "plat/web", number: 7 });

    assert.strictEqual(
      new URL(recorded[0]?.url ?? "").pathname,
      "/bitbucket/rest/api/1.0/projects/PLAT/repos/web/pull-requests/7/activities",
    );
    assert.deepStrictEqual(
      conversation.comments.map((comment) => [comment.kind, comment.id, comment.reviewState]),
      [
        ["issue-comment", "10", null],
        ["review-comment", "11", null],
        ["review-comment", "12", null],
        ["review", "activity-101", "approved"],
      ],
    );
    assert.deepStrictEqual(conversation.threads, [
      {
        id: "11",
        path: "src/checkout.ts",
        line: 12,
        side: "right",
        isResolved: true,
        isOutdated: false,
        comments: [
          {
            id: "11",
            author: { login: "grace", name: "Grace Hopper", avatarUrl: null },
            body: "Rename this?",
            createdAt: "2026-01-01T17:53:20.000Z",
            url: null,
          },
          {
            id: "12",
            author: { login: "ada", name: "Ada Lovelace", avatarUrl: null },
            body: "Done.",
            createdAt: "2026-01-01T19:16:40.000Z",
            url: null,
          },
        ],
      },
    ]);
    assert.isFalse(conversation.truncated);
  }).pipe(Effect.provide(layer));
});

it.effect("merges at the read version with the chosen strategy", () => {
  const { recorded, layer } = makeLayer({
    respond: ({ method }) =>
      json(
        method === "POST"
          ? { ...pullRequestFixture, state: "MERGED", version: 4 }
          : pullRequestFixture,
      ),
  });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterPullRequestApi;
    const merged = yield* api.runAction({
      repository: "plat/web",
      number: 7,
      action: "merge",
      mergeMethod: "squash",
    });

    assert.strictEqual(merged?.state, "merged");
    assert.deepStrictEqual(recorded[1], {
      method: "POST",
      url: `${REPO}/pull-requests/7/merge?version=3`,
      authorization: "Bearer dc-token",
      body: { strategyId: "squash" },
    });
  }).pipe(Effect.provide(layer));
});

it.effect("posts inline review comments with anchors, then records the verdict", () => {
  const { recorded, layer } = makeLayer({
    respond: ({ url }) =>
      url.pathname.endsWith("/application-properties")
        ? json({ version: "8.19.1" }, { headers: { "x-ausername": "ada" } })
        : url.pathname.endsWith("/users/ada")
          ? json({ name: "ada", slug: "ada" })
          : json({}),
  });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterPullRequestApi;
    yield* api.submitReview({
      repository: "plat/web",
      number: 7,
      verdict: "request-changes",
      body: "",
      comments: [
        { path: "src/checkout.ts", position: { kind: "deleted", oldLine: 4 }, body: "Keep this." },
      ],
    });

    assert.deepStrictEqual(
      recorded.map((request) => [request.method, new URL(request.url).pathname, request.body]),
      [
        [
          "POST",
          "/bitbucket/rest/api/1.0/projects/PLAT/repos/web/pull-requests/7/comments",
          {
            text: "Keep this.",
            anchor: {
              path: "src/checkout.ts",
              diffType: "EFFECTIVE",
              line: 4,
              lineType: "REMOVED",
              fileType: "FROM",
            },
          },
        ],
        ["GET", "/bitbucket/rest/api/1.0/application-properties", undefined],
        ["GET", "/bitbucket/rest/api/1.0/users/ada", undefined],
        [
          "PUT",
          "/bitbucket/rest/api/1.0/projects/PLAT/repos/web/pull-requests/7/participants/ada",
          { status: "NEEDS_WORK" },
        ],
      ],
    );
  }).pipe(Effect.provide(layer));
});

it.effect("reads a pull request's diff as plain text, which the server refuses as JSON", () => {
  const patch = "diff --git a/a.ts b/a.ts\n";
  const { layer } = makeLayer({
    respond: ({ accept }) =>
      accept === "text/plain" ? new Response(patch) : new Response("", { status: 406 }),
  });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterPullRequestApi;
    const diff = yield* api.getPullRequestDiff({ repository: "plat/web", number: 7 });

    assert.deepStrictEqual(diff, { patch, truncated: false });
  }).pipe(Effect.provide(layer));
});

it.effect("refuses one commit's diff as unsupported rather than returning the whole patch", () => {
  const { recorded, layer } = makeLayer({ respond: () => json({}) });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterPullRequestApi;
    const error = yield* Effect.flip(
      api.getPullRequestDiff({ repository: "plat/web", number: 7, commit: "c".repeat(40) }),
    );

    assert.strictEqual(error._tag, "BitbucketDataCenterUnsupportedError");
    assert.lengthOf(recorded, 0);
  }).pipe(Effect.provide(layer));
});

it.effect("lists a branch's pull requests in the repository its http remote names", () => {
  const { recorded, layer } = makeLayer({
    respond: () =>
      json({ size: 1, limit: 50, isLastPage: true, start: 0, values: [pullRequestFixture] }),
  });
  return Effect.gen(function* () {
    const api = yield* BitbucketDataCenterApi.BitbucketDataCenterApi;
    const records = yield* api.listBranchPullRequests({
      cwd: "/repo",
      headSelector: "feature/checkout",
      state: "open",
    });

    assert.deepStrictEqual(
      records.map((record) => [record.number, record.headRefName, record.isCrossRepository]),
      [[7, "feature/checkout", false]],
    );
    const url = new URL(recorded[0]?.url ?? "");
    assert.strictEqual(
      url.pathname,
      "/bitbucket/rest/api/1.0/projects/PLAT/repos/web/pull-requests",
    );
    assert.strictEqual(url.searchParams.get("at"), "refs/heads/feature/checkout");
    assert.strictEqual(url.searchParams.get("direction"), "OUTGOING");
    assert.strictEqual(url.searchParams.get("state"), "OPEN");
  }).pipe(Effect.provide(layer));
});
