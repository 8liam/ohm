import { threadRuntimeCanArchive } from "./models.ts";
import type { EnvironmentThreadShell } from "./shell.ts";

export type ThreadSelectionState =
  | { readonly active: false }
  | {
      readonly active: true;
      readonly phase: "selecting" | "deleting";
      readonly selectedKeys: ReadonlySet<string>;
    };

/** The selected keys that are available, in selection order. The same set when all of them are. */
export function availableSelectedKeys(
  selectedKeys: ReadonlySet<string>,
  availableKeys: ReadonlySet<string>,
): ReadonlySet<string> {
  const next = new Set<string>();
  for (const key of selectedKeys) {
    if (availableKeys.has(key)) next.add(key);
  }
  return next.size === selectedKeys.size ? selectedKeys : next;
}

export type BulkPrimaryThreadAction = "settle" | "unsettle" | "archive" | null;
export type BulkSecondaryThreadAction = "snooze" | "unsnooze";

export interface BulkThreadActionsPlan {
  readonly selectedThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly settle: ReadonlyArray<EnvironmentThreadShell>;
  readonly unsettle: ReadonlyArray<EnvironmentThreadShell>;
  readonly snooze: ReadonlyArray<EnvironmentThreadShell>;
  readonly unsnooze: ReadonlyArray<EnvironmentThreadShell>;
  readonly pin: ReadonlyArray<EnvironmentThreadShell>;
  readonly unpin: ReadonlyArray<EnvironmentThreadShell>;
  readonly regenerateTitle: ReadonlyArray<EnvironmentThreadShell>;
  readonly markUnread: ReadonlyArray<EnvironmentThreadShell>;
  readonly archive: ReadonlyArray<EnvironmentThreadShell>;
  readonly delete: ReadonlyArray<EnvironmentThreadShell>;
  readonly primaryAction: BulkPrimaryThreadAction;
  readonly secondaryAction: BulkSecondaryThreadAction;
}

/**
 * A stopped or cancelled run and a scheduled check that said nothing have no result of their own
 * to mark unread, so the menus leave the action out after one.
 */
export function canMarkThreadUnread(
  thread: Pick<EnvironmentThreadShell, "latestRun" | "runtime" | "source">,
): boolean {
  const run = thread.latestRun;
  return (
    run?.completedAt != null &&
    run.status !== "interrupted" &&
    run.status !== "cancelled" &&
    thread.source.latestRunQuiet !== true &&
    threadRuntimeCanArchive(thread.runtime)
  );
}
