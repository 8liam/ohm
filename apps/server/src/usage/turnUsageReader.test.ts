import { describe, expect, it } from "@effect/vitest";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as Sqlite from "../persistence/Sqlite.ts";
import { ampTurnUsageReader } from "./turnUsageReader.ts";
import { UsageAggregator } from "./usageAggregation.ts";
import type { RateTable } from "./usagePricing.ts";

const rates: RateTable = new Map([
  [
    "claude-opus-5-5",
    {
      inputCostPerToken: 5e-6,
      outputCostPerToken: 2.5e-5,
      cacheReadCostPerToken: 5e-7,
      cacheCreationCostPerToken: 6.25e-6,
      cacheCreation1hCostPerToken: 1e-5,
      fast: null,
      ultrafast: null,
      contextTiers: [],
    },
  ],
]);

const completedAt = "2026-12-10T03:00:00.000Z";

describe("ampTurnUsageReader", () => {
  it.effect("prices recorded Amp turns per model and reports turns without usage", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO orchestration_v2_projection_provider_threads
          (provider_thread_id, thread_id, provider, driver, status, updated_at, payload_json)
        VALUES ('pt-1', 'thread-1', 'amp', 'amp', 'idle', ${completedAt}, '{}')
      `;
      yield* sql`
        INSERT INTO orchestration_v2_projection_runs
          (run_id, thread_id, ordinal, provider, status, requested_at, payload_json)
        VALUES ('run-1', 'thread-1', 1, 'amp', 'completed', ${completedAt},
          '{"modelSelection":{"instanceId":"amp","model":"anthropic/claude-opus-5-5"}}')
      `;
      yield* sql`
        INSERT INTO orchestration_v2_projection_run_attempts
          (attempt_id, thread_id, run_id, attempt_ordinal, root_node_id, provider, provider_thread_id, status, payload_json)
        VALUES ('attempt-1', 'thread-1', 'run-1', 1, 'node-1', 'amp', 'pt-1', 'completed', '{}')
      `;
      const turn = (id: string, ordinal: number, usage: object) => sql`
        INSERT INTO orchestration_v2_projection_provider_turns
          (provider_turn_id, thread_id, provider_thread_id, node_id, run_attempt_id, ordinal, status, completed_at, payload_json)
        VALUES (${id}, 'thread-1', 'pt-1', 'node-1', 'attempt-1', ${ordinal}, 'completed', ${completedAt},
          ${JSON.stringify({ turnTokenUsage: usage })})
      `;
      yield* turn("turn-1", 1, {
        usageScope: "main_agent",
        usageStatus: "complete",
        hasSubagents: false,
        inputTokens: 10_000,
        cachedInputTokens: 6_000,
        cacheCreationTokens: 1_000,
        outputTokens: 2_000,
      });
      yield* turn("turn-2", 2, {
        usageScope: "main_agent",
        usageStatus: "unavailable",
        hasSubagents: false,
      });

      const [scan] = yield* ampTurnUsageReader.scan({
        instances: [],
        settings: DEFAULT_SERVER_SETTINGS,
        windowStartMs: Date.parse("2026-12-01T00:00:00.000Z"),
        retentionCutoffMs: 0,
        awaitRefresh: false,
        stateDir: "/state",
      });
      expect(scan?.status).toBe("partial");
      expect(scan?.message).toBe(
        "Amp reported no token usage for 1 turn; those turns are not counted.",
      );

      const aggregator = new UsageAggregator({
        timeZone: "UTC",
        sinceDay: "2026-12-01",
        untilDay: "2026-12-31",
        resolution: "day",
        rates,
      });
      for (const record of scan?.files?.[0]?.records ?? []) aggregator.add(record);
      expect(aggregator.finish().buckets).toMatchObject([
        {
          day: "2026-12-10",
          provider: "amp",
          model: "anthropic/claude-opus-5-5",
          totals: {
            uncachedInputTokens: 3_000,
            cachedInputTokens: 6_000,
            cacheCreationTokens: 1_000,
            outputTokens: 2_000,
          },
          costSource: "modelPriced",
          costUsd: expect.closeTo(3_000 * 5e-6 + 6_000 * 5e-7 + 1_000 * 6.25e-6 + 2_000 * 2.5e-5),
          records: 1,
        },
      ]);
    }).pipe(Effect.provide(Sqlite.layerMemory)),
  );
});
