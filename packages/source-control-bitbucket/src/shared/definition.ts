import { TrimmedString } from "@t3tools/contracts/baseSchemas";
import { makeProviderSettingsSchema } from "@t3tools/contracts/settings";
import { SettingsSecretValue } from "@t3tools/contracts/settingsSecretValue";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  buildCommitUrl,
  changeRequestUrlBelow,
  defineSourceControl,
  isChangeRequestInProjectRepository,
  isChangeRequestOnProjectHost,
  parseChangeRequestPath,
  parseCommitPath,
  repositoryUrlFromPagePath,
  projectChangeRequestHost,
} from "@t3tools/source-control-core/shared/definition";
import { parseUrl } from "@t3tools/shared/url";
import {
  bitbucketDataCenterChangeRequestUrl,
  bitbucketDataCenterCommitUrl,
  bitbucketDataCenterRepositoryKey,
  parseBitbucketDataCenterChangeRequestUrl,
  parseBitbucketDataCenterCommitUrl,
} from "./dataCenter.ts";
import { icon } from "./icon.ts";

const safeShellArgument = /^[A-Za-z0-9._/@+=,-]+$/;
const repositoryName = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

const CHANGE_REQUEST_PATH = /^\/([^/]+\/[^/]+)\/pull-requests\/(\d+)(?:\/|$)/u;
const COMMIT_PATH = /^\/([^/]+\/[^/]+)\/(?:commits|pull-requests\/\d+\/commits)\/([0-9a-f]+)\/?$/iu;
const REPOSITORY_PAGE_PATH = /^\/([^/]+\/[^/]+)\/(?:src|pull-requests|commits)\/[^/]/u;
// Cloud has no context path, so a repository is two segments; a workspace lists its own pull requests.
const CLOUD_PAGE_PATH =
  /^\/(?![^/]+\/workspace\/pull-requests\/?$)([^/]+\/[^/]+)\/(?:src|pull-requests|commits|branch|branches|pipelines)(?:\/|$)/u;

const KIND = SourceControlProviderKind.make("bitbucket");

// Bitbucket Cloud clones over SSH from these hosts but names every repository on `bitbucket.org`.
const CLOUD_SSH_HOST_KEY = /^(?:alt)?ssh\.bitbucket\.org\/([^/]+\/[^/]+)$/u;

function isCloudHost(hostname: string): boolean {
  return hostname === "bitbucket.org" || hostname.endsWith(".bitbucket.org");
}

function isCloudKey(key: string): boolean {
  return isCloudHost(key.slice(0, key.indexOf("/")).replace(/:\d+$/u, ""));
}

function canonicalRepositoryKey(key: string): string | null {
  const repository = CLOUD_SSH_HOST_KEY.exec(key)?.[1];
  if (repository !== undefined) return `bitbucket.org/${repository}`;
  return isCloudKey(key) ? null : bitbucketDataCenterRepositoryKey(key);
}

function repositoryKeyFromRemote(key: string): string | null {
  return canonicalRepositoryKey(key)?.replace(/\.git$/u, "") ?? null;
}

// Saved identities reach the predicates as written, so a key from before this mapping still matches.
function withCanonicalKey<Identity extends { readonly canonicalKey: string }>(
  identity: Identity,
): Identity {
  const canonicalKey = canonicalRepositoryKey(identity.canonicalKey);
  return canonicalKey === null ? identity : { ...identity, canonicalKey };
}

function isBitbucketHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "bitbucket.org" ||
    host.endsWith(".bitbucket.org") ||
    host.split(".").includes("bitbucket")
  );
}

const apiTokenScopes = [
  "read:user:bitbucket",
  "read:workspace:bitbucket",
  "read:repository:bitbucket",
  "write:repository:bitbucket",
  "admin:repository:bitbucket",
  "read:pullrequest:bitbucket",
  "write:pullrequest:bitbucket",
  "read:pipeline:bitbucket",
  "write:pipeline:bitbucket",
];

const apiTokenCreationUrl = `https://id.atlassian.com/manage-profile/security/api-tokens?${new URLSearchParams(
  {
    autofillToken: "",
    appId: "bitbucket",
    selectedScopes: JSON.stringify(apiTokenScopes),
    expiryDays: "30",
  },
)}`;

const text = (annotations: Schema.Annotations.Key<string>) =>
  TrimmedString.pipe(
    Schema.withDecodingDefault(Effect.succeed("")),
    Schema.annotateKey(annotations),
  );

const secret = (annotations: Schema.Annotations.Key<SettingsSecretValue>) =>
  SettingsSecretValue.pipe(
    Schema.withDecodingDefault(Effect.succeed("")),
    Schema.annotateKey({
      ...annotations,
      providerSettingsForm: { ...annotations.providerSettingsForm, control: "password" },
    }),
  );

export const settings = makeProviderSettingsSchema(
  {
    bitbucketServerUrl: text({
      title: "Data Center server URL",
      description:
        "Your Bitbucket Data Center or Server address over https, with its context path if it has one. Remotes on this host use Data Center.",
      providerSettingsForm: { placeholder: "https://bitbucket.example.com" },
    }),
    bitbucketServerToken: secret({
      title: "Data Center HTTP access token",
      description:
        "Create it under Manage account → HTTP access tokens, with project and repository write permission.",
    }),
    accessToken: secret({
      title: "Access token",
      description:
        "Scoped to one repository, project, or workspace. Create it in that item's Bitbucket settings.",
    }),
    email: text({
      title: "Atlassian account email",
      description: "With an API token instead of an access token.",
      providerSettingsForm: { placeholder: "you@example.com" },
    }),
    apiToken: secret({
      title: "API token",
      description: "Reaches every repository your Atlassian account can.",
      providerSettingsForm: {
        descriptionLink: { label: "Create an API token", href: apiTokenCreationUrl },
      },
    }),
  },
  {
    order: ["bitbucketServerUrl", "bitbucketServerToken", "accessToken", "email", "apiToken"],
  },
);
export type BitbucketSettings = typeof settings.Type;

export const definition = defineSourceControl({
  kind: KIND,
  label: "Bitbucket",
  pickerLabel: "Bitbucket",
  icon,
  changeRequest: {
    shortLabel: "PR",
    shortLabelWithArticle: "a PR",
    singular: "pull request",
    plural: "pull requests",
  },
  repositoryPathHint: "workspace/repository",
  publicHost: "bitbucket.org",
  publishDescription: "bitbucket.org",
  publishHost: () => "bitbucket.org",
  // The signed-in account does not identify a workspace.
  newRepositoryOwner: () => null,
  defaultCloneTransport: "ssh",
  changeRequestUrl: (input) =>
    isCloudHost(input.host)
      ? input.webUrl
        ? changeRequestUrlBelow(input.webUrl, `pull-requests/${input.number}`)
        : `https://${input.host}/${input.repository}/pull-requests/${input.number}`
      : bitbucketDataCenterChangeRequestUrl(input),
  parseChangeRequestUrl: (url) =>
    parseBitbucketDataCenterChangeRequestUrl(url) ??
    (isBitbucketHost(url.hostname) ? parseChangeRequestPath(url, CHANGE_REQUEST_PATH) : null),
  commitUrl: (input) =>
    isCloudHost(input.host)
      ? buildCommitUrl(input, "commits")
      : bitbucketDataCenterCommitUrl(input),
  parseCommitUrl: (url) =>
    parseBitbucketDataCenterCommitUrl(url) ??
    (isBitbucketHost(url.hostname) ? parseCommitPath(url, COMMIT_PATH) : null),
  repositoryUrlFromPage: (url) => {
    const route = url.hostname === "bitbucket.org" ? CLOUD_PAGE_PATH : REPOSITORY_PAGE_PATH;
    return isBitbucketHost(url.hostname) ? repositoryUrlFromPagePath(url, route) : null;
  },
  changeRequestUrlFromReferenceAutolink: () => null,
  // No endpoint reopens a declined pull request, and nothing documented moves one in or out of
  // draft, so neither is offered rather than failing when pressed.
  changeRequestActions: new Set(["merge", "close"] as const),
  // Bitbucket has no checkout CLI. Data Center clones below `/scm/` on the server's origin.
  checkoutCommand: ({ number, headBranch, headRepositoryNameWithOwner, repositoryUrl }) => {
    if (
      !headRepositoryNameWithOwner ||
      !repositoryName.test(headRepositoryNameWithOwner) ||
      !safeShellArgument.test(headBranch)
    )
      return null;
    const page = repositoryUrl ? parseUrl(repositoryUrl) : null;
    const dataCenterBase =
      page && !isCloudHost(page.hostname)
        ? /^(.*?)\/(?:projects|users)\/[^/]+\/repos\//u.exec(page.pathname)
        : null;
    const cloneUrl = dataCenterBase
      ? `${page?.origin}${dataCenterBase[1]}/scm/${headRepositoryNameWithOwner}.git`
      : `https://bitbucket.org/${headRepositoryNameWithOwner}.git`;
    return safeShellArgument.test(cloneUrl.replace(/^https:\/\//u, ""))
      ? `git clone --single-branch --branch ${headBranch} ${cloneUrl} t3code-pr-${number}`
      : null;
  },
  authorProfileUrl: () => null,
  reviewSummaryRequired: () => false,
  checkoutCommandArgument: () => null,
  isChangeRequestReference: (reference) => {
    const url = parseUrl(reference);
    return (
      url !== null &&
      (parseBitbucketDataCenterChangeRequestUrl(url) !== null ||
        (isBitbucketHost(url.hostname) &&
          parseChangeRequestPath(url, CHANGE_REQUEST_PATH) !== null))
    );
  },
  checkoutChangeRequestHost: () => null,
  // Cloud also clones from `ssh.bitbucket.org` and `altssh.bitbucket.org`.
  // A Data Center whose hostname does not say "bitbucket" is claimed on the server, from settings.
  recognizeRemote: ({ host, hostname }) =>
    isCloudHost(hostname)
      ? { kind: KIND, name: "Bitbucket", baseUrl: "https://bitbucket.org" }
      : hostname.split(".").includes("bitbucket")
        ? { kind: KIND, name: "Bitbucket Data Center", baseUrl: `https://${host}` }
        : null,
  repositoryKeyFromRemote,
  canonicalRepositoryKey,
  isChangeRequestInRepository: (saved, link) => {
    const identity = withCanonicalKey(saved);
    return isChangeRequestInProjectRepository(
      projectChangeRequestHost(identity, KIND),
      identity,
      link,
    );
  },
  canReadChangeRequestOnHost: (saved, link) => {
    const identity = withCanonicalKey(saved);
    return isChangeRequestOnProjectHost(projectChangeRequestHost(identity, KIND), identity, link);
  },
  settings,
  testsConnection: true,
});
