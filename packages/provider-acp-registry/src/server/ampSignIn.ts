import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import { vendorCliBinary } from "@t3tools/shared/vendorCliInstall";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { AMP_ENVIRONMENT, AMP_SIGN_IN_PROBE } from "./agents.config.ts";

export type AmpSignIn =
  | { readonly status: "authenticated"; readonly email: string | null }
  | { readonly status: "unauthenticated" };

/**
 * Whether the `amp` CLI on `environment`'s PATH is signed in: an access token counts, otherwise
 * `amp login` must print an email before the timeout. A timeout, a failed start, or no email is
 * signed out.
 */
export const probeAmpSignIn = Effect.fn("probeAmpSignIn")(function* (
  environment: NodeJS.ProcessEnv,
  timeout: Duration.Input = AMP_SIGN_IN_PROBE.timeout,
) {
  if (environment[AMP_ENVIRONMENT.accessToken]?.trim()) {
    return { status: "authenticated", email: null } satisfies AmpSignIn;
  }
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const output = yield* Effect.gen(function* () {
    const resolved = yield* resolveSpawnCommand(vendorCliBinary("amp"), AMP_SIGN_IN_PROBE.args, {
      env: environment,
    });
    const child = yield* spawner.spawn(
      ChildProcess.make(resolved.command, resolved.args, {
        env: environment,
        extendEnv: false,
        shell: resolved.shell,
        stdin: "ignore",
        forceKillAfter: AMP_SIGN_IN_PROBE.forceKillAfter,
      }),
    );
    yield* Effect.addFinalizer(() => child.kill().pipe(Effect.ignore));
    const collected = yield* collectUint8StreamText({
      stream: child.all.pipe(Stream.interruptWhen(Effect.sleep(timeout))),
      maxBytes: AMP_SIGN_IN_PROBE.maxOutputBytes,
    });
    return collected.text;
  }).pipe(
    Effect.scoped,
    Effect.orElseSucceed(() => ""),
  );
  const email = AMP_SIGN_IN_PROBE.emailPattern.exec(output)?.[0];
  return email === undefined
    ? ({ status: "unauthenticated" } satisfies AmpSignIn)
    : ({ status: "authenticated", email } satisfies AmpSignIn);
});
