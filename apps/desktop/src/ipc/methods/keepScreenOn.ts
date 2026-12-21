import * as Electron from "electron";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as DesktopIpc from "../DesktopIpc.ts";
import { SET_KEEP_SCREEN_ON_CHANNEL } from "../channels.ts";

// Bridges gaps between back-to-back runs, like the server's keep-awake grace.
const RELEASE_GRACE = Duration.seconds(60);

/**
 * Holds `prevent-display-sleep` while the renderer reports running work. Electron calls the OS
 * power API in-process (IOKit, PowerSetRequest), so no `caffeinate` process is spawned.
 */
export const installKeepScreenOn = Effect.fn("desktop.ipc.installKeepScreenOn")(function* () {
  const ipc = yield* DesktopIpc.DesktopIpc;
  const scope = yield* Effect.scope;
  let blockerId: number | null = null;
  let releasePending = false;
  // Bumped on every change, so a stale grace timer does not release a newer hold.
  let generation = 0;
  const watchedSenders = new Set<number>();

  const release = () => {
    generation += 1;
    releasePending = false;
    if (blockerId === null) return;
    Electron.powerSaveBlocker.stop(blockerId);
    blockerId = null;
  };
  // A renderer that crashes or closes cannot report that work stopped.
  const releaseWhenSenderGone = (senderId: number) => {
    if (watchedSenders.has(senderId)) return;
    const contents = Electron.webContents.fromId(senderId);
    if (contents === undefined) return;
    watchedSenders.add(senderId);
    contents.once("destroyed", () => {
      watchedSenders.delete(senderId);
      release();
    });
    contents.on("render-process-gone", release);
  };
  const hold = () => {
    generation += 1;
    releasePending = false;
    if (blockerId === null || !Electron.powerSaveBlocker.isStarted(blockerId)) {
      blockerId = Electron.powerSaveBlocker.start("prevent-display-sleep");
    }
  };
  const releaseAfterGrace = Effect.gen(function* () {
    if (blockerId === null || releasePending) return;
    releasePending = true;
    generation += 1;
    const scheduled = generation;
    yield* Effect.forkIn(
      Effect.sleep(RELEASE_GRACE).pipe(
        Effect.andThen(
          Effect.sync(() => {
            if (scheduled === generation) release();
          }),
        ),
      ),
      scope,
    );
  });

  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: SET_KEEP_SCREEN_ON_CHANNEL,
      payload: Schema.Boolean,
      result: Schema.Void,
      handler: (on, event) => {
        if (!on) return releaseAfterGrace;
        return Effect.sync(() => {
          if (event !== undefined) releaseWhenSenderGone(event.sender.id);
          hold();
        });
      },
    }),
  );
  yield* Effect.addFinalizer(() => Effect.sync(release));
});
