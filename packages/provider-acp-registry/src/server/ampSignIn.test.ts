import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { probeAmpSignIn } from "./ampSignIn.ts";

// A fake `amp` on its own PATH, so the probe never reaches the real CLI or its browser flow.
const withFakeAmp = (script: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const bin = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-fake-amp-" });
    yield* fileSystem.writeFileString(`${bin}/amp`, `#!/bin/sh\n${script}\n`);
    yield* fileSystem.chmod(`${bin}/amp`, 0o755);
    return { PATH: `${bin}:/usr/bin:/bin` };
  });

describe.skipIf(HostProcess.Platform.defaultValue() === "win32")("probeAmpSignIn", () => {
  it.live("is signed in when `amp login` prints an email", () =>
    Effect.gen(function* () {
      const environment = yield* withFakeAmp(
        '[ "$1" = login ] && echo "Logged in as dev@example.com"',
      );
      expect(yield* probeAmpSignIn(environment)).toEqual({
        status: "authenticated",
        email: "dev@example.com",
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  // The CLI sleeps far past the test timeout, so only the kill lets this pass.
  it.live("is signed out, and kills the CLI, when the login waits on a browser", () =>
    Effect.gen(function* () {
      const environment = yield* withFakeAmp(
        'read answer; echo "Open https://ampcode.com/auth to sign in"; exec sleep 30',
      );
      expect(yield* probeAmpSignIn(environment, "300 millis")).toEqual({
        status: "unauthenticated",
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("runs without a terminal on stdin", () =>
    Effect.gen(function* () {
      const environment = yield* withFakeAmp("[ -t 0 ] && echo tty@example.com; exit 0");
      expect(yield* probeAmpSignIn(environment)).toEqual({ status: "unauthenticated" });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("is signed out when the CLI is missing, and signed in by an access token", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const empty = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-no-amp-" });
      expect(yield* probeAmpSignIn({ PATH: empty })).toEqual({ status: "unauthenticated" });
      expect(yield* probeAmpSignIn({ PATH: empty, AMP_API_KEY: "sgamp_token" })).toEqual({
        status: "authenticated",
        email: null,
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
