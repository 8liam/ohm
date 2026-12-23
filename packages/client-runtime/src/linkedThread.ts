import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

export type LinkedThreadOpen = "direct" | "unavailable";

/**
 * How a client opens a thread on `environmentId` that a thread in `viaEnvironmentId` points at. A
 * saved environment opens directly, even offline, where the client says it is offline.
 */
export function resolveLinkedThreadOpen(input: {
  readonly environmentId: EnvironmentId;
  readonly viaEnvironmentId: EnvironmentId;
  /** Whether this client has `environmentId` saved. */
  readonly saved: boolean;
}): LinkedThreadOpen {
  return input.environmentId === input.viaEnvironmentId || input.saved ? "direct" : "unavailable";
}
