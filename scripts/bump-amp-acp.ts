#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-fetch -- A one-shot CI job; plain Node APIs keep it small.
// Moves the amp-acp pin to the latest GitHub release. Each archive is downloaded and hashed here,
// and the hash must match the digest GitHub reports, so the pin never trusts one source alone.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as Schema from "effect/Schema";

import { AMP_ACP_BUMP } from "./bump-amp-acp.config.ts";

const Release = Schema.Struct({
  tag_name: Schema.String,
  assets: Schema.Array(
    Schema.Struct({ name: Schema.String, digest: Schema.NullOr(Schema.String) }),
  ),
});
type Release = typeof Release.Type;
const decodeRelease = Schema.decodeUnknownSync(Release);

function githubHeaders(): Record<string, string> {
  const token = process.env.GITHUB_TOKEN;
  return {
    accept: "application/vnd.github+json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

async function latestRelease(): Promise<Release> {
  const response = await fetch(
    `https://api.github.com/repos/${AMP_ACP_BUMP.repository}/releases/latest`,
    { headers: githubHeaders() },
  );
  if (!response.ok) throw new Error(`Latest release lookup failed: HTTP ${response.status}`);
  return decodeRelease(await response.json());
}

async function sha256Of(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} for ${url}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return NodeCrypto.createHash("sha256").update(bytes).digest("hex");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function writeOutput(name: string, value: string): void {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) NodeFS.appendFileSync(outputFile, `${name}=${value}\n`);
}

const root = NodePath.resolve(import.meta.dirname, "..");
const pinPath = NodePath.join(root, AMP_ACP_BUMP.pinFile);
let source = NodeFS.readFileSync(pinPath, "utf8");

const current = AMP_ACP_BUMP.versionPattern.exec(source)?.[1];
if (current === undefined) throw new Error(`No AMP_ACP_VERSION found in ${AMP_ACP_BUMP.pinFile}`);

const release = await latestRelease();
if (!release.tag_name.startsWith(AMP_ACP_BUMP.tagPrefix)) {
  throw new Error(`Unexpected release tag ${release.tag_name}`);
}
const latest = release.tag_name.slice(AMP_ACP_BUMP.tagPrefix.length);
if (!AMP_ACP_BUMP.releaseVersionPattern.test(latest)) {
  throw new Error(`Release tag ${release.tag_name} is not a plain x.y.z version`);
}

const isNewer = (candidate: string, installed: string): boolean => {
  const next = candidate.split(".").map(Number);
  const pinned = installed.split(".").map(Number);
  for (const [index, part] of next.entries()) {
    const other = pinned[index] ?? 0;
    if (part !== other) return part > other;
  }
  return false;
};

if (!isNewer(latest, current)) {
  console.log(`amp-acp ${current} is already at or ahead of the latest release ${latest}.`);
  writeOutput("changed", "false");
} else {
  source = source.replace(AMP_ACP_BUMP.versionPattern, `const AMP_ACP_VERSION = "${latest}";`);
  for (const archive of AMP_ACP_BUMP.archives) {
    const asset = release.assets.find((candidate) => candidate.name === archive);
    if (asset === undefined) throw new Error(`Release ${latest} has no ${archive}`);
    const url = `https://github.com/${AMP_ACP_BUMP.repository}/releases/download/${release.tag_name}/${archive}`;
    const sha256 = await sha256Of(url);
    if (asset.digest !== `${AMP_ACP_BUMP.digestPrefix}${sha256}`) {
      throw new Error(`${archive}: downloaded sha256 ${sha256} does not match ${asset.digest}`);
    }
    const entry = new RegExp(
      `(\\$\\{AMP_ACP_RELEASE\\}/${escapeRegExp(archive)}\`,\\s*cmd: "[^"]+",\\s*sha256: ")[0-9a-f]{64}"`,
    );
    if (!entry.test(source)) throw new Error(`${AMP_ACP_BUMP.pinFile} has no entry for ${archive}`);
    source = source.replace(entry, `$1${sha256}"`);
  }
  NodeFS.writeFileSync(pinPath, source);
  console.log(`amp-acp pin moved from ${current} to ${latest}.`);
  writeOutput("changed", "true");
  writeOutput("version", latest);
}
