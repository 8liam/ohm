import type {
  ChangeRequestUrlInput,
  CommitLink,
  CommitUrlInput,
  ParsedChangeRequestUrl,
} from "@t3tools/source-control-core/shared/definition";

/** A Bitbucket Data Center (or Server) the settings point at, with any context path kept. */
export interface BitbucketDataCenterServer {
  /** `origin` plus `basePath`, never with a trailing slash. Every API path is joined onto it. */
  readonly url: string;
  readonly origin: string;
  /** Empty, or a context path such as `/bitbucket`. */
  readonly basePath: string;
  /** Lower-case hostname, without the port. */
  readonly hostname: string;
  /** Lower-case `hostname[:port]`. */
  readonly host: string;
}

export const BITBUCKET_DATA_CENTER_SERVER_URL_ERRORS = {
  invalid: "Enter the server's address as a full URL, such as https://git.example.com.",
  "not-https": "The server URL must start with https://.",
  credentials: "Leave the user name and password out of the server URL.",
  query: "Leave the query and fragment out of the server URL.",
} as const;
export type BitbucketDataCenterServerUrlError =
  keyof typeof BITBUCKET_DATA_CENTER_SERVER_URL_ERRORS;

export type BitbucketDataCenterServerUrlResult =
  | { readonly ok: true; readonly server: BitbucketDataCenterServer }
  | { readonly ok: false; readonly reason: BitbucketDataCenterServerUrlError };

/** Null for a blank value, which means no Data Center is configured. */
export function parseBitbucketDataCenterServerUrl(
  value: string,
): BitbucketDataCenterServerUrlResult | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const url = URL.parse(trimmed);
  if (url === null || url.hostname.length === 0) return { ok: false, reason: "invalid" };
  if (url.protocol !== "https:") return { ok: false, reason: "not-https" };
  if (url.username !== "" || url.password !== "") return { ok: false, reason: "credentials" };
  if (url.search !== "" || url.hash !== "") return { ok: false, reason: "query" };
  const basePath = url.pathname.replace(/\/+$/u, "");
  return {
    ok: true,
    server: {
      url: `${url.origin}${basePath}`,
      origin: url.origin,
      basePath,
      hostname: url.hostname.toLowerCase(),
      host: url.host.toLowerCase(),
    },
  };
}

/**
 * The Data Center configured in a server's settings, or null when none is (or its URL is
 * invalid). The settings form shows why a URL is invalid; readers only need to know whether
 * one is usable.
 */
export function bitbucketDataCenterServerFromSettings(settings: {
  readonly sourceControlHosts: Readonly<Record<string, unknown>>;
}): BitbucketDataCenterServer | null {
  const host = settings.sourceControlHosts["bitbucket"];
  if (host === null || typeof host !== "object" || !("bitbucketServerUrl" in host)) return null;
  const value = host.bitbucketServerUrl;
  if (typeof value !== "string") return null;
  const parsed = parseBitbucketDataCenterServerUrl(value);
  return parsed?.ok === true ? parsed.server : null;
}

/** The project key and repository slug of a Data Center repository. */
export interface BitbucketDataCenterRepository {
  /** Upper case, or `~user` for a personal repository. */
  readonly projectKey: string;
  readonly slug: string;
}

/** `PROJ/slug` or `~user/slug`, lower-cased into the project's `owner/name` path. */
export function bitbucketDataCenterRepositoryFromPath(
  path: string,
): BitbucketDataCenterRepository | null {
  const parts = path
    .replace(/\.git$/u, "")
    .split("/")
    .filter((part) => part.length > 0);
  const project = parts.at(-2);
  const slug = parts.at(-1);
  if (project === undefined || slug === undefined) return null;
  return {
    projectKey: project.startsWith("~") ? project.toLowerCase() : project.toUpperCase(),
    slug: slug.toLowerCase(),
  };
}

function repositoryWebPath(repository: BitbucketDataCenterRepository): string {
  const slug = encodeURIComponent(repository.slug);
  return repository.projectKey.startsWith("~")
    ? `/users/${encodeURIComponent(repository.projectKey.slice(1))}/repos/${slug}`
    : `/projects/${encodeURIComponent(repository.projectKey)}/repos/${slug}`;
}

/** The repository's browser URL below `serverUrl`. */
function bitbucketDataCenterRepositoryUrl(
  serverUrl: string,
  repository: BitbucketDataCenterRepository,
): string {
  return `${serverUrl.replace(/\/+$/u, "")}${repositoryWebPath(repository)}`;
}

// `/projects/KEY/repos/slug` or `/users/name/repos/slug`, below any context path.
const REPOSITORY_ROUTE = /^(\/(?:[^/]+\/)*?)(projects|users)\/([^/]+)\/repos\/([^/]+)(\/.*)?$/u;

interface RepositoryRoute {
  readonly basePath: string;
  readonly repository: BitbucketDataCenterRepository;
  readonly rest: string;
}

function repositoryRoute(url: URL): RepositoryRoute | null {
  const match = REPOSITORY_ROUTE.exec(url.pathname);
  if (!match) return null;
  const [, prefix = "/", scope, owner = "", slug = "", rest = ""] = match;
  let decodedOwner: string;
  let decodedSlug: string;
  try {
    decodedOwner = decodeURIComponent(owner);
    decodedSlug = decodeURIComponent(slug);
  } catch {
    return null;
  }
  const repository = bitbucketDataCenterRepositoryFromPath(
    `${scope === "users" ? `~${decodedOwner}` : decodedOwner}/${decodedSlug}`,
  );
  return repository === null ? null : { basePath: prefix.replace(/\/+$/u, ""), repository, rest };
}

function repositoryKeyPath(repository: BitbucketDataCenterRepository): string {
  return `${repository.projectKey}/${repository.slug}`.toLowerCase();
}

const PULL_REQUEST_REST = /^\/pull-requests\/(\d+)(?:\/|$)/u;
const COMMIT_REST = /^\/commits\/([0-9a-f]{7,64})\/?$/iu;

export function parseBitbucketDataCenterChangeRequestUrl(url: URL): ParsedChangeRequestUrl | null {
  const route = repositoryRoute(url);
  const number = route === null ? undefined : PULL_REQUEST_REST.exec(route.rest)?.[1];
  if (route === null || number === undefined) return null;
  const parsed = Number(number);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
  return {
    host: url.hostname.toLowerCase(),
    repository: repositoryKeyPath(route.repository),
    number: parsed,
    repositoryUrl: bitbucketDataCenterRepositoryUrl(
      `${url.origin}${route.basePath}`,
      route.repository,
    ),
    ...(url.port === "" ? {} : { authority: url.host.toLowerCase() }),
  };
}

export function parseBitbucketDataCenterCommitUrl(url: URL): CommitLink | null {
  const route = repositoryRoute(url);
  const sha = route === null ? undefined : COMMIT_REST.exec(route.rest)?.[1];
  if (route === null || sha === undefined) return null;
  return {
    host: url.hostname.toLowerCase(),
    repository: repositoryKeyPath(route.repository),
    sha: sha.toLowerCase(),
    ...(url.port === "" ? {} : { authority: url.host.toLowerCase() }),
  };
}

// An HTTP clone URL is `<server>/scm/<project>/<repo>.git`; the server may sit below a path.
const HTTP_CLONE_PATH = /^(.*?)\/scm\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/u;

/** The server web URL an HTTP clone URL names, context path included. Null for SSH remotes. */
function serverUrlFromRemote(host: string, remoteUrl: string | undefined): string {
  const remote = remoteUrl === undefined ? null : URL.parse(remoteUrl);
  if (
    remote !== null &&
    (remote.protocol === "https:" || remote.protocol === "http:") &&
    remote.hostname.toLowerCase() === host.toLowerCase()
  ) {
    const basePath = HTTP_CLONE_PATH.exec(remote.pathname)?.[1] ?? "";
    return `${remote.origin}${basePath}`;
  }
  return `https://${host}`;
}

export function bitbucketDataCenterChangeRequestUrl(input: ChangeRequestUrlInput): string | null {
  const repository = bitbucketDataCenterRepositoryFromPath(input.repository);
  if (repository === null) return null;
  const repositoryUrl = input.webUrl?.includes("/repos/")
    ? input.webUrl.replace(/\/+$/u, "")
    : bitbucketDataCenterRepositoryUrl(
        serverUrlFromRemote(input.host, input.remoteUrl),
        repository,
      );
  return `${repositoryUrl}/pull-requests/${input.number}`;
}

export function bitbucketDataCenterCommitUrl(input: CommitUrlInput): string | null {
  const repository = bitbucketDataCenterRepositoryFromPath(input.repository);
  if (repository === null) return null;
  const repositoryUrl = input.webUrl?.includes("/repos/")
    ? input.webUrl.replace(/\/+$/u, "")
    : bitbucketDataCenterRepositoryUrl(
        serverUrlFromRemote(input.host, input.remoteUrl),
        repository,
      );
  return `${repositoryUrl}/commits/${input.sha}`;
}

/**
 * `host/project/repo` for an HTTP clone path, `host/[ctx/]scm/project/repo[.git]`, so it keys
 * the same as the server's SSH remote `ssh://git@host:7999/project/repo.git`.
 */
export function bitbucketDataCenterRepositoryKey(key: string): string | null {
  const slash = key.indexOf("/");
  if (slash < 0) return null;
  const match = HTTP_CLONE_PATH.exec(key.slice(slash));
  if (!match) return null;
  const [, , project = "", repo = ""] = match;
  return `${key.slice(0, slash)}/${project}/${repo}`.toLowerCase();
}
