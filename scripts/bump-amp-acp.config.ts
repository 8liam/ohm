export const AMP_ACP_BUMP = {
  repository: "tao12345666333/amp-acp",
  pinFile: "packages/provider-acp-registry/src/server/pinnedAgents.config.ts",
  archives: [
    "amp-acp-darwin-aarch64.tar.gz",
    "amp-acp-darwin-x86_64.tar.gz",
    "amp-acp-linux-aarch64.tar.gz",
    "amp-acp-linux-x86_64.tar.gz",
    "amp-acp-windows-x86_64.zip",
  ],
  versionPattern: /const AMP_ACP_VERSION = "([^"]+)";/,
  tagPrefix: "v",
  /** The tag lands in source that merges itself, so only a plain x.y.z version is accepted. */
  releaseVersionPattern: /^\d+\.\d+\.\d+$/,
  digestPrefix: "sha256:",
} as const;
