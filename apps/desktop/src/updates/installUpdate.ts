// oxlint-disable-next-line effecttsgo/node-builtin-import -- The installer must outlive this process, which effect/process does not offer.
import * as NodeChildProcess from "node:child_process";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Electron from "electron";

import { WINDOWS_INSTALLER_ARGS } from "./desktopUpdates.config.ts";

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

export const openDiskImage = (installerPath: string) =>
  Effect.tryPromise({
    try: () => Electron.shell.openPath(installerPath),
    catch: (cause) => new DesktopUpdateInstallError({ installerPath, cause }),
  }).pipe(
    Effect.flatMap((failure) =>
      failure === ""
        ? Effect.void
        : Effect.fail(new DesktopUpdateInstallError({ installerPath, cause: failure })),
    ),
  );
