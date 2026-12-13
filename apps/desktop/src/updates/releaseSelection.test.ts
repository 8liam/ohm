import { describe, expect, it } from "vite-plus/test";

import { selectUpdate, type GitHubRelease } from "./releaseSelection.ts";

const asset = (name: string) => ({
  name,
  browser_download_url: `https://github.com/8liam/ohm/releases/download/v0.2.0/${name}`,
  size: 1,
});

const release = (overrides: Partial<GitHubRelease> = {}): GitHubRelease => ({
  tag_name: "v0.2.0",
  html_url: "https://github.com/8liam/ohm/releases/tag/v0.2.0",
  draft: false,
  prerelease: false,
  assets: [asset("Ohm-0.2.0-arm64.dmg"), asset("Ohm-0.2.0-arm64.zip"), asset("Ohm-0.2.0-x64.exe")],
  ...overrides,
});

describe("selectUpdate", () => {
  it("offers a newer tag only when it has this platform and arch's installer", () => {
    const pick = (
      input: Partial<Parameters<typeof selectUpdate>[0]> & { readonly release?: GitHubRelease },
    ) =>
      selectUpdate({
        release: release(),
        currentVersion: "0.1.0",
        platform: "darwin",
        arch: "arm64",
        ...input,
      })?.asset.name ?? null;

    expect(pick({})).toBe("Ohm-0.2.0-arm64.zip");
    expect(pick({ platform: "win32", arch: "x64" })).toBe("Ohm-0.2.0-x64.exe");
    expect(pick({ currentVersion: "0.2.0" })).toBeNull();
    expect(pick({ currentVersion: "0.3.0" })).toBeNull();
    expect(pick({ arch: "x64" })).toBeNull();
    expect(pick({ platform: "win32", arch: "arm64" })).toBeNull();
    expect(pick({ release: release({ prerelease: true }) })).toBeNull();
    expect(pick({ release: release({ tag_name: "nightly" }) })).toBeNull();
  });
});
