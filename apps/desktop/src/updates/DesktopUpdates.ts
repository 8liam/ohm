// oxlint-disable-next-line effecttsgo/node-builtin-import -- Hashes the installer as it streams to disk.
import * as NodeCrypto from "node:crypto";

import type { DesktopUpdateInstallMethod, DesktopUpdateState } from "@t3tools/contracts/ipc";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import { makeComponentLogger } from "../app/DesktopObservability.ts";
import * as ElectronApp from "../electron/ElectronApp.ts";
import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as IpcChannels from "../ipc/channels.ts";
import {
  UPDATE_CHECK_INTERVAL,
  UPDATE_DOWNLOAD_DIRECTORY_NAME,
  UPDATE_DOWNLOAD_TIMEOUT,
  MAC_STAGED_APP_DIRECTORY_NAME,
  UPDATE_LATEST_RELEASE_URL,
  UPDATE_PROGRESS_STEP,
  UPDATE_REQUEST_TIMEOUT,
  UPDATE_SHA256_DIGEST_PREFIX,
  UPDATE_STARTUP_DELAY,
  UPDATE_USER_AGENT,
} from "./desktopUpdates.config.ts";
import {
  macAppBundlePath,
  openReleasePage,
  startMacSwapOnQuit,
  startWindowsInstallerOnQuit,
  unpackMacUpdate,
} from "./installUpdate.ts";
import {
  GitHubRelease,
  isUpdatablePlatform,
  selectUpdate,
  type SelectedUpdate,
} from "./releaseSelection.ts";
import type { UpdatablePlatform } from "./desktopUpdates.config.ts";

const { logInfo, logWarning } = makeComponentLogger("desktop-updates");

class DesktopUpdateDigestMismatchError extends Schema.TaggedError<DesktopUpdateDigestMismatchError>()(
  "DesktopUpdateDigestMismatchError",
  { assetName: Schema.String },
) {
  override get message(): string {
    return `The downloaded ${this.assetName} does not match the release checksum.`;
  }
}

export class DesktopUpdates extends Context.Service<
  DesktopUpdates,
  {
    readonly getState: Effect.Effect<DesktopUpdateState>;
    readonly check: Effect.Effect<DesktopUpdateState>;
    readonly install: Effect.Effect<DesktopUpdateState>;
    /** Checks after a short delay, then on an interval, for the life of the scope. */
    readonly start: Effect.Effect<void, never, Scope.Scope>;
  }
>()("@t3tools/desktop/updates/DesktopUpdates") {}

const make = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const electronApp = yield* ElectronApp.ElectronApp;
  const electronWindow = yield* ElectronWindow.ElectronWindow;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const httpClient = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest(HttpClientRequest.setHeader("User-Agent", UPDATE_USER_AGENT)),
    HttpClient.followRedirects(),
    HttpClient.filterStatusOk,
  );

  const currentVersion = environment.appVersion;
  const platform =
    environment.isPackaged && isUpdatablePlatform(environment.platform)
      ? environment.platform
      : null;
  const downloadDirectory = path.join(environment.stateDir, UPDATE_DOWNLOAD_DIRECTORY_NAME);

  const stateRef = yield* Ref.make<DesktopUpdateState>({
    status: platform === null ? "disabled" : "idle",
    currentVersion,
  });
  // The Windows installer, or the unpacked macOS bundle; null for a release-page update.
  const preparedPathRef = yield* Ref.make<string | null>(null);
  const macBundle = platform === "darwin" ? macAppBundlePath(process.execPath) : null;
  const busy = yield* Semaphore.make(1);

  const setState = Effect.fnUntraced(function* (state: DesktopUpdateState) {
    yield* Ref.set(stateRef, state);
    yield* electronWindow.sendAll(IpcChannels.UPDATE_STATE_CHANNEL, state);
    return state;
  });

  const fetchLatestRelease = httpClient
    .get(UPDATE_LATEST_RELEASE_URL)
    .pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(GitHubRelease)),
      Effect.timeout(UPDATE_REQUEST_TIMEOUT),
    );

  // An app run from a disk image or a translocated copy cannot be replaced; it gets the release page.
  const canReplaceMacBundle = (bundle: string) =>
    Effect.forEach([bundle, path.dirname(bundle)], (target) =>
      fileSystem.access(target, { writable: true }),
    ).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );

  const installMethodFor = (updatablePlatform: UpdatablePlatform) =>
    updatablePlatform === "win32"
      ? Effect.succeed<DesktopUpdateInstallMethod>("restart")
      : macBundle === null
        ? Effect.succeed<DesktopUpdateInstallMethod>("open-release-page")
        : canReplaceMacBundle(macBundle).pipe(
            Effect.map((replaceable): DesktopUpdateInstallMethod =>
              replaceable ? "restart" : "open-release-page",
            ),
          );

  // Best effort: macOS can hold files in an unpacked bundle, and a stale copy must not block an update.
  const removeStaleDownloads = fileSystem.readDirectory(downloadDirectory).pipe(
    Effect.flatMap((entries) =>
      Effect.forEach(entries, (entry) =>
        fileSystem
          .remove(path.join(downloadDirectory, entry), { recursive: true, force: true })
          .pipe(Effect.ignore),
      ),
    ),
    Effect.ignore,
  );

  const download = Effect.fn("DesktopUpdates.download")(function* (
    update: SelectedUpdate,
    onProgress: (progress: number) => Effect.Effect<void>,
  ) {
    const { asset } = update;
    yield* fileSystem.makeDirectory(downloadDirectory, { recursive: true });
    yield* removeStaleDownloads;
    const workDirectory = yield* fileSystem.makeTempDirectory({ directory: downloadDirectory });
    const installerPath = path.join(workDirectory, path.basename(asset.name));
    const hash = NodeCrypto.createHash("sha256");
    yield* httpClient.get(asset.browser_download_url).pipe(
      Effect.flatMap((response) => {
        const total = Number(response.headers["content-length"]);
        let received = 0;
        let reported = 0;
        return response.stream.pipe(
          Stream.tap((chunk) => {
            hash.update(chunk);
            received += chunk.byteLength;
            const progress = total > 0 ? Math.min(received / total, 1) : 0;
            if (progress - reported < UPDATE_PROGRESS_STEP) return Effect.void;
            reported = progress;
            return onProgress(progress);
          }),
          Stream.run(fileSystem.sink(installerPath)),
        );
      }),
      Effect.timeout(UPDATE_DOWNLOAD_TIMEOUT),
    );
    const expectedDigest = asset.digest?.startsWith(UPDATE_SHA256_DIGEST_PREFIX)
      ? asset.digest.slice(UPDATE_SHA256_DIGEST_PREFIX.length)
      : null;
    // An asset without a GitHub sha256 digest can't be verified, so it is never installed.
    if (expectedDigest === null || hash.digest("hex") !== expectedDigest) {
      yield* fileSystem.remove(installerPath, { force: true });
      return yield* new DesktopUpdateDigestMismatchError({ assetName: asset.name });
    }
    if (macBundle === null) return installerPath;
    return yield* unpackMacUpdate({
      archivePath: installerPath,
      stagingDirectory: path.join(workDirectory, MAC_STAGED_APP_DIRECTORY_NAME),
      bundleName: path.basename(macBundle),
      expectedVersion: update.version,
    });
  });

  const runCheck = Effect.gen(function* () {
    const previous = yield* Ref.get(stateRef);
    if (platform === null || previous.status === "downloaded") return previous;
    yield* setState({ status: "checking", currentVersion });
    const release = yield* fetchLatestRelease;
    const update = selectUpdate({
      release,
      currentVersion,
      platform,
      arch: environment.processArch,
    });
    if (update === null) return yield* setState({ status: "up-to-date", currentVersion });
    const offer = { currentVersion, version: update.version, releaseUrl: update.releaseUrl };
    const installMethod = yield* installMethodFor(platform);
    if (installMethod === "open-release-page") {
      yield* Ref.set(preparedPathRef, null);
      return yield* setState({ status: "downloaded", ...offer, installMethod });
    }
    yield* logInfo("downloading update", { version: update.version, asset: update.asset.name });
    yield* setState({ status: "downloading", ...offer, progress: null });
    const prepared = yield* download(update, (progress) =>
      setState({ status: "downloading", ...offer, progress }).pipe(Effect.asVoid),
    );
    yield* Ref.set(preparedPathRef, prepared);
    return yield* setState({ status: "downloaded", ...offer, installMethod });
  }).pipe(
    Effect.catch((error) =>
      logWarning("update check failed", { error: error.message }).pipe(
        Effect.andThen(setState({ status: "error", currentVersion, message: error.message })),
      ),
    ),
  );

  const check = busy
    .withPermitsIfAvailable(1)(runCheck)
    .pipe(
      Effect.flatMap((result) =>
        result._tag === "Some" ? Effect.succeed(result.value) : Ref.get(stateRef),
      ),
      Effect.withSpan("DesktopUpdates.check"),
    );

  const install = Effect.gen(function* () {
    const state = yield* Ref.get(stateRef);
    if (state.status !== "downloaded") return state;
    yield* logInfo("installing update", { version: state.version, method: state.installMethod });
    if (state.installMethod === "open-release-page") {
      yield* openReleasePage(state.releaseUrl);
      return state;
    }
    const preparedPath = yield* Ref.get(preparedPathRef);
    if (preparedPath === null) return state;
    if (macBundle !== null) {
      yield* startMacSwapOnQuit({ stagedBundle: preparedPath, bundle: macBundle });
    } else {
      yield* startWindowsInstallerOnQuit(preparedPath);
    }
    yield* electronApp.quit;
    return state;
  }).pipe(
    Effect.catch((error) =>
      logWarning("update install failed", { error: error.message }).pipe(
        Effect.andThen(setState({ status: "error", currentVersion, message: error.message })),
      ),
    ),
    Effect.withSpan("DesktopUpdates.install"),
  );

  const start = Effect.gen(function* () {
    if (platform === null) return;
    yield* Effect.sleep(UPDATE_STARTUP_DELAY).pipe(
      Effect.andThen(check.pipe(Effect.repeat(Schedule.spaced(UPDATE_CHECK_INTERVAL)))),
      Effect.forkScoped,
    );
  });

  return DesktopUpdates.of({ getState: Ref.get(stateRef), check, install, start });
});

export const layer = Layer.effect(DesktopUpdates, make);
