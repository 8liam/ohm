/** Defaults for the `egress` server setting. An empty URL turns that destination off. */
export const DEFAULT_EGRESS_URLS = {
  githubUrl: "https://github.com",
  bitbucketUrl: "",
  jiraUrl: "",
  ampUrl: "https://ampcode.com",
  npmRegistryUrl: "https://registry.npmjs.org",
} as const;
