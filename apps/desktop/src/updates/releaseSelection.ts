import { compareSemverVersions, parseSemver } from "@t3tools/shared/semver";
import * as Schema from "effect/Schema";

import {
  UPDATE_ASSET_EXTENSION_BY_PLATFORM,
  type UpdatablePlatform,
} from "./desktopUpdates.config.ts";

export const GitHubReleaseAsset = Schema.Struct({
  name: Schema.String,
  browser_download_url: Schema.String,
  size: Schema.Number,
  digest: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type GitHubReleaseAsset = typeof GitHubReleaseAsset.Type;

export const GitHubRelease = Schema.Struct({
  tag_name: Schema.String,
  html_url: Schema.String,
  draft: Schema.Boolean,
  prerelease: Schema.Boolean,
  assets: Schema.Array(GitHubReleaseAsset),
});
export type GitHubRelease = typeof GitHubRelease.Type;

export interface SelectedUpdate {
  readonly version: string;
  readonly releaseUrl: string;
  readonly asset: GitHubReleaseAsset;
}

export function isUpdatablePlatform(platform: NodeJS.Platform): platform is UpdatablePlatform {
  return Object.hasOwn(UPDATE_ASSET_EXTENSION_BY_PLATFORM, platform);
}

/** The release's installer for this platform and arch, when its tag is newer than the running app. */
export function selectUpdate(input: {
  readonly release: GitHubRelease;
  readonly currentVersion: string;
  readonly platform: UpdatablePlatform;
  readonly arch: string;
}): SelectedUpdate | null {
  const { release } = input;
  if (release.draft || release.prerelease) return null;
  const version = release.tag_name.replace(/^v/, "");
  if (parseSemver(version) === null || parseSemver(input.currentVersion) === null) return null;
  if (compareSemverVersions(version, input.currentVersion) <= 0) return null;
  const assetName = `Ohm-${version}-${input.arch}.${UPDATE_ASSET_EXTENSION_BY_PLATFORM[input.platform]}`;
  const asset = release.assets.find((candidate) => candidate.name === assetName);
  return asset === undefined ? null : { version, releaseUrl: release.html_url, asset };
}
