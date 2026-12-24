import { AMP_DRIVER_KIND, COPILOT_DRIVER_KIND } from "@t3tools/contracts/acpRegistry";
import { LEGACY_ACP_COPILOT_DRIVER } from "@t3tools/contracts/providerInstance";
import { TurnTokenUsage } from "@t3tools/contracts/providerRuntime";
import { UsageReadError, type UsageProviderKind } from "@t3tools/contracts/usage";
import type {
  ProviderUsageReader,
  ProviderUsageScan,
  UsageRecord,
} from "@t3tools/provider-core/server/usage";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

export interface TurnUsageRow {
  readonly thread_id: string;
  readonly completed_at: string;
  readonly usage_json: string | null;
  readonly model: string | null;
}

type TurnUsageReader = Extract<
  ProviderUsageReader<unknown, SqlClient.SqlClient>,
  { readonly kind: "scan" }
>;

const UNKNOWN_MODEL = "unknown";

const PROVIDER_NAMES: Record<"amp" | "copilot", string> = {
  amp: "Amp",
  copilot: "GitHub Copilot",
};

const decodeTurnUsage = Schema.decodeUnknownOption(Schema.fromJsonString(TurnTokenUsage));

/** Turns without counters are reported on the source, never counted as zero-token records. */
function turnUsageRecords(
  provider: UsageProviderKind,
  rows: readonly TurnUsageRow[],
  rateModel: (model: string) => string,
): { readonly records: readonly UsageRecord[]; readonly unavailableTurns: number } {
  const records: UsageRecord[] = [];
  let unavailableTurns = 0;
  for (const row of rows) {
    const usage = row.usage_json === null ? Option.none() : decodeTurnUsage(row.usage_json);
    const timestampMs = Date.parse(row.completed_at);
    if (
      Option.isNone(usage) ||
      usage.value.inputTokens === undefined ||
      usage.value.outputTokens === undefined ||
      !Number.isFinite(timestampMs)
    ) {
      unavailableTurns += 1;
      continue;
    }
    const { inputTokens, outputTokens } = usage.value;
    const cachedInputTokens = usage.value.cachedInputTokens ?? 0;
    const cacheCreationTokens = usage.value.cacheCreationTokens ?? 0;
    const model = row.model ?? UNKNOWN_MODEL;
    records.push({
      provider,
      timestampMs,
      model,
      rateModel: rateModel(model),
      sessionId: row.thread_id,
      totals: {
        uncachedInputTokens: Math.max(0, inputTokens - cachedInputTokens - cacheCreationTokens),
        cachedInputTokens,
        cacheCreationTokens,
        outputTokens,
        reasoningTokens: usage.value.reasoningTokens ?? 0,
      },
      reportedCostUsd: null,
      speed: "standard",
      dedupeKey: null,
    });
  }
  return { records, unavailableTurns };
}

/** Amp ids carry the vendor (`anthropic/claude-opus-5-5`); the rate table lists the bare name. */
const ampRateModel = (model: string): string => model.slice(model.lastIndexOf("/") + 1);

/** Copilot names Claude versions with dots (`claude-sonnet-5.5`); first-party rates use hyphens. */
const copilotRateModel = (model: string): string =>
  model.startsWith("claude-") ? model.replaceAll(".", "-") : model;

const makeTurnUsageReader = (
  provider: "amp" | "copilot",
  drivers: ReadonlyArray<string>,
  rateModel: (model: string) => string,
): TurnUsageReader => ({
  kind: "scan",
  provider,
  readsOwnHistory: true,
  rateModel,
  scan: Effect.fn("TurnUsageReader.scan")(function* ({ windowStartMs, stateDir }) {
    if (stateDir === undefined) return [];
    const sql = yield* SqlClient.SqlClient;
    const since = DateTime.formatIso(DateTime.makeUnsafe(windowStartMs));
    const rows = yield* sql<TurnUsageRow>`
      SELECT turn.thread_id AS thread_id,
        turn.completed_at AS completed_at,
        json_extract(turn.payload_json, '$.turnTokenUsage') AS usage_json,
        COALESCE(
          json_extract(turn.payload_json, '$.model'),
          json_extract(turn.payload_json, '$.turnTokenUsage.models[0]'),
          json_extract(run.payload_json, '$.modelSelection.model'),
          json_extract(thread.payload_json, '$.modelSelection.model')
        ) AS model
      FROM orchestration_v2_projection_provider_turns AS turn
      JOIN orchestration_v2_projection_provider_threads AS provider_thread
        ON provider_thread.provider_thread_id = turn.provider_thread_id
      LEFT JOIN orchestration_v2_projection_run_attempts AS attempt
        ON attempt.attempt_id = turn.run_attempt_id
      LEFT JOIN orchestration_v2_projection_runs AS run
        ON run.run_id = attempt.run_id
      LEFT JOIN orchestration_v2_projection_threads AS thread
        ON thread.thread_id = turn.thread_id
      WHERE provider_thread.driver IN ${sql.in(drivers)}
        AND turn.status IN ('completed', 'interrupted', 'failed')
        AND turn.completed_at >= ${since}
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        (cause) =>
          new UsageReadError({
            reason: "scanFailed",
            detail: `${PROVIDER_NAMES[provider]} turn usage could not be read.`,
            cause,
          }),
      ),
    );
    const { records, unavailableTurns } = turnUsageRecords(provider, rows, rateModel);
    const scan: ProviderUsageScan = {
      dir: stateDir,
      files: [{ path: stateDir, records }],
      ...(unavailableTurns === 0
        ? {}
        : {
            status: "partial",
            message: `${PROVIDER_NAMES[provider]} reported no token usage for ${unavailableTurns} ${
              unavailableTurns === 1 ? "turn" : "turns"
            }; those turns are not counted.`,
          }),
    };
    return [scan];
  }),
});

export const ampTurnUsageReader = makeTurnUsageReader("amp", [AMP_DRIVER_KIND], ampRateModel);

export const copilotTurnUsageReader = makeTurnUsageReader(
  "copilot",
  // Turns from before Copilot moved to its SDK driver were recorded under the ACP driver.
  [COPILOT_DRIVER_KIND, LEGACY_ACP_COPILOT_DRIVER],
  copilotRateModel,
);
