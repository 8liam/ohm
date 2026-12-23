import {
  type LinkedThreadOpen,
  resolveLinkedThreadOpen,
} from "@t3tools/client-runtime/linked-thread";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { useEnvironment } from "../../state/environments";

/**
 * How this client opens an agent's thread on `environmentId` from a run on `viaEnvironmentId`:
 * through its own saved connection, else not at all.
 */
export function useWorkflowThreadOpen(
  viaEnvironmentId: EnvironmentId,
  environmentId: EnvironmentId,
): { readonly open: LinkedThreadOpen; readonly label: string | null } {
  const own = useEnvironment(environmentId);
  const open = resolveLinkedThreadOpen({
    environmentId,
    viaEnvironmentId,
    saved: own !== null,
  });
  return { open, label: own?.label ?? null };
}
