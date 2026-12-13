// oxlint-disable-next-line effecttsgo/node-builtin-import -- The installer must outlive this process, which effect/process does not offer.
import * as NodeChildProcess from "node:child_process";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Bundle paths come from process.execPath, a plain string.
import * as NodePath from "node:path";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Electron from "electron";

import {
  MAC_APP_BUNDLE_EXTENSION,
  MAC_SWAP_SCRIPT,
  WINDOWS_INSTALLER_ARGS,
} from "./desktopUpdates.config.ts";

export class DesktopUpdateInstallError extends Schema.TaggedError<DesktopUpdateInstallError>()(
  "DesktopUpdateInstallError",
  { installerPath: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Could not start the Ohm installer at ${this.installerPath}.`;
  }
}

/**
 * Starts the installer on Electron's final "quit", after shutdown has stopped the backends, since
 * in update mode it kills a still-running Ohm. Unscoped: shutdown closes scopes before that event.
 */
export const startWindowsInstallerOnQuit = (installerPath: string) =>
  Effect.sync(() => {
    Electron.app.once("quit", () => {
      try {
        NodeChildProcess.spawn(installerPath, [...WINDOWS_INSTALLER_ARGS], {
          detached: true,
          stdio: "ignore",
        }).unref();
      } catch {
        // Nothing is left to report to; the next launch downloads and offers the update again.
      }
    });
  });

export class DesktopUpdateUnpackError extends Schema.TaggedError<DesktopUpdateUnpackError>()(
  "DesktopUpdateUnpackError",
  { detail: Schema.String },
) {
  override get message(): string {
    return `Could not unpack the update: ${this.detail}`;
  }
}

/** The running `.app` bundle, from `<bundle>/Contents/MacOS/<executable>`; null outside one. */
export function macAppBundlePath(executablePath: string): string | null {
  const bundle = NodePath.resolve(executablePath, "..", "..", "..");
  return bundle.endsWith(MAC_APP_BUNDLE_EXTENSION) ? bundle : null;
}

const runTool = (command: string, args: ReadonlyArray<string>) =>
  Effect.callback<string, DesktopUpdateUnpackError>((resume) => {
    NodeChildProcess.execFile(command, [...args], (error, stdout, stderr) => {
      resume(
        error === null
          ? Effect.succeed(stdout.trim())
          : Effect.fail(
              new DesktopUpdateUnpackError({
                detail: `${command}: ${stderr.trim() || error.message}`,
              }),
            ),
      );
    });
  });

/**
 * Unpacks the update zip with `ditto`, which keeps the framework symlinks a bundle needs, and
 * returns the bundle when its version is the one offered.
 */
export const unpackMacUpdate = Effect.fn("unpackMacUpdate")(function* (input: {
  readonly archivePath: string;
  readonly stagingDirectory: string;
  readonly bundleName: string;
  readonly expectedVersion: string;
}) {
  yield* runTool("ditto", ["-x", "-k", input.archivePath, input.stagingDirectory]);
  const bundle = NodePath.join(input.stagingDirectory, input.bundleName);
  const version = yield* runTool("plutil", [
    "-extract",
    "CFBundleShortVersionString",
    "raw",
    NodePath.join(bundle, "Contents", "Info.plist"),
  ]);
  if (version !== input.expectedVersion) {
    return yield* new DesktopUpdateUnpackError({
      detail: `the archive holds version ${version}, not ${input.expectedVersion}`,
    });
  }
  return bundle;
});

/** Swaps the staged bundle in once Ohm has quit, then relaunches it. Unscoped, as on Windows. */
export const startMacSwapOnQuit = (input: {
  readonly stagedBundle: string;
  readonly bundle: string;
}) =>
  Effect.sync(() => {
    Electron.app.once("quit", () => {
      try {
        NodeChildProcess.spawn(
          "/bin/sh",
          [
            "-c",
            MAC_SWAP_SCRIPT,
            "ohm-update",
            String(process.pid),
            input.stagedBundle,
            input.bundle,
          ],
          { detached: true, stdio: "ignore" },
        ).unref();
      } catch {
        // Nothing is left to report to; the next launch downloads and offers the update again.
      }
    });
  });

export const openReleasePage = (releaseUrl: string) =>
  Effect.tryPromise({
    try: () => Electron.shell.openExternal(releaseUrl),
    catch: (cause) => new DesktopUpdateInstallError({ installerPath: releaseUrl, cause }),
  });
