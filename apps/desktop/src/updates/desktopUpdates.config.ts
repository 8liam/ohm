import * as Duration from "effect/Duration";

export const UPDATE_RELEASE_REPOSITORY = { owner: "8liam", repo: "ohm" } as const;

export const UPDATE_LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_RELEASE_REPOSITORY.owner}/${UPDATE_RELEASE_REPOSITORY.repo}/releases/latest`;

// api.github.com rejects requests without a User-Agent.
export const UPDATE_USER_AGENT = "Ohm-Desktop-Updater";

export const UPDATE_STARTUP_DELAY = Duration.seconds(15);
export const UPDATE_CHECK_INTERVAL = Duration.hours(4);
export const UPDATE_REQUEST_TIMEOUT = Duration.seconds(30);
export const UPDATE_DOWNLOAD_TIMEOUT = Duration.minutes(30);
export const UPDATE_DOWNLOAD_DIRECTORY_NAME = "ohm-updates";

/** Matches the build's `artifactName`: `Ohm-${version}-${arch}.${ext}`. */
export const UPDATE_ASSET_EXTENSION_BY_PLATFORM = {
  darwin: "dmg",
  win32: "exe",
} as const satisfies Partial<Record<NodeJS.Platform, string>>;

export type UpdatablePlatform = keyof typeof UPDATE_ASSET_EXTENSION_BY_PLATFORM;

export const UPDATE_INSTALL_METHOD_BY_PLATFORM = {
  darwin: "open-installer",
  win32: "restart",
} as const satisfies Record<UpdatablePlatform, "restart" | "open-installer">;

// electron-builder's NSIS installer: silent, update mode, relaunch the app when done.
export const WINDOWS_INSTALLER_ARGS = ["--updated", "/S", "--force-run"] as const;

export const UPDATE_SHA256_DIGEST_PREFIX = "sha256:";
