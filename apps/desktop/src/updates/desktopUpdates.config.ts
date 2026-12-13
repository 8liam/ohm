import * as Duration from "effect/Duration";

const UPDATE_RELEASE_REPOSITORY = { owner: "8liam", repo: "ohm" } as const;

export const UPDATE_LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_RELEASE_REPOSITORY.owner}/${UPDATE_RELEASE_REPOSITORY.repo}/releases/latest`;

// api.github.com rejects requests without a User-Agent.
export const UPDATE_USER_AGENT = "Ohm-Desktop-Updater";

export const UPDATE_STARTUP_DELAY = Duration.seconds(15);
export const UPDATE_CHECK_INTERVAL = Duration.minutes(30);
export const UPDATE_REQUEST_TIMEOUT = Duration.seconds(30);
export const UPDATE_DOWNLOAD_TIMEOUT = Duration.minutes(30);
export const UPDATE_DOWNLOAD_DIRECTORY_NAME = "ohm-updates";

/**
 * Matches the build's `artifactName`: `Ohm-${version}-${arch}.${ext}`. macOS takes the zip, which
 * Ohm unpacks and swaps in for the running app; the DMG stays for first installs.
 */
export const UPDATE_ASSET_EXTENSION_BY_PLATFORM = {
  darwin: "zip",
  win32: "exe",
} as const satisfies Partial<Record<NodeJS.Platform, string>>;

export type UpdatablePlatform = keyof typeof UPDATE_ASSET_EXTENSION_BY_PLATFORM;

// Progress reaches the window only when it moves by this share, to keep IPC traffic low.
export const UPDATE_PROGRESS_STEP = 0.01;

export const MAC_APP_BUNDLE_EXTENSION = ".app";
export const MAC_STAGED_APP_DIRECTORY_NAME = "staged";

/**
 * Runs detached after Ohm quits: waits for the old process, copies the new bundle beside the old
 * one, swaps them with renames so a failure leaves the old app in place, then relaunches.
 * Arguments: the quitting PID, the staged bundle, the installed bundle.
 */
export const MAC_SWAP_SCRIPT = `pid="$1"; staged="$2"; target="$3"
while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
incoming="$target.incoming"; previous="$target.previous"
rm -rf "$incoming" "$previous"
if ditto "$staged" "$incoming" && mv "$target" "$previous"; then
  if mv "$incoming" "$target"; then rm -rf "$previous"; else mv "$previous" "$target"; fi
fi
rm -rf "$incoming"
xattr -dr com.apple.quarantine "$target" 2>/dev/null
open "$target"
`;

// electron-builder's NSIS installer: silent, update mode, relaunch the app when done.
export const WINDOWS_INSTALLER_ARGS = ["--updated", "/S", "--force-run"] as const;

export const UPDATE_SHA256_DIGEST_PREFIX = "sha256:";
