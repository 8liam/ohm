import type { SourceControlConnectionTestResult } from "@t3tools/contracts/sourceControl";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SourceControlDefinition } from "@t3tools/client-runtime/source-control-clients";
import { useAtomValue } from "@effect/atom-react";
import * as Equal from "effect/Equal";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { sourceControlEnvironment } from "../../state/sourceControl";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { ProviderSettingsForm } from "./ProviderSettingsForm";

export function SourceControlHostSettings({
  environmentId,
  definition,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly definition: SourceControlDefinition & {
    readonly settings: NonNullable<SourceControlDefinition["settings"]>;
  };
  readonly onSaved: () => void;
}) {
  const saved = useEnvironmentSettings(
    environmentId,
    (settings) => settings.sourceControlHosts[definition.kind],
  );
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: `save ${definition.label} settings`,
  });
  const [saving, setSaving] = useState(false);
  const formDefinition = { settingsSchema: definition.settings };
  const hasSaved = Object.values(saved ?? {}).some((value) => value !== "");

  const save = async (fields: Record<string, unknown>) => {
    setSaving(true);
    const result = await updateSettings({
      environmentId,
      input: { patch: { sourceControlHosts: { [definition.kind]: fields } } },
    });
    setSaving(false);
    if (result._tag === "Success") onSaved();
  };

  return (
    // Locked while saving, so an edit made mid-request is not overwritten by the saved value.
    <fieldset disabled={saving} className="contents">
      <ProviderSettingsForm
        definition={formDefinition}
        value={saved ?? {}}
        idPrefix={`source-control-${definition.kind}-${environmentId}`}
        environmentId={environmentId}
        onChange={(next) => {
          const fields = next ?? {};
          const changed = Object.fromEntries(
            Object.entries(fields).filter(([key, value]) => !Equal.equals(saved?.[key], value)),
          );
          const cleared = Object.keys(saved ?? {}).filter((key) => !(key in fields));
          void save({ ...changed, ...Object.fromEntries(cleared.map((key) => [key, ""])) });
        }}
      />
      {hasSaved ? (
        <div className="flex items-start justify-end gap-2 pt-2">
          {definition.testsConnection === true ? (
            <ConnectionTest environmentId={environmentId} definition={definition} />
          ) : null}
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              void save(Object.fromEntries(Object.keys(saved ?? {}).map((key) => [key, ""])))
            }
          >
            <T>Remove</T>
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}

type ConnectionTestState =
  | { readonly status: "idle" }
  | { readonly status: "testing" }
  | { readonly status: "done"; readonly result: SourceControlConnectionTestResult };

/** Calls the host with the saved settings and shows its version or its exact error. */
function ConnectionTest({
  environmentId,
  definition,
}: {
  readonly environmentId: EnvironmentId;
  readonly definition: SourceControlDefinition;
}) {
  const gt = useGT();
  const canTest = useAtomValue(
    sourceControlEnvironment.testConnection.permissionAtom(environmentId),
  );
  const testConnection = useAtomCommand(sourceControlEnvironment.testConnection, {
    reportFailure: false,
  });
  const [state, setState] = useState<ConnectionTestState>({ status: "idle" });

  const run = async () => {
    setState({ status: "testing" });
    const response = await testConnection({
      environmentId,
      input: { provider: definition.kind },
    });
    setState({
      status: "done",
      result:
        response._tag === "Success"
          ? response.value
          : { _tag: "failed", detail: gt`Could not reach the server.` },
    });
  };

  const result = state.status === "done" ? state.result : null;
  return (
    <div className="flex min-w-0 flex-1 items-start justify-end gap-2">
      {result === null ? null : result._tag === "connected" ? (
        <p className="min-w-0 text-xs text-success-foreground" role="status">
          {gt`Connected to ${{ server: result.serverName ?? result.serverUrl }} ${{
            version: result.version,
          }} as ${{ account: result.account }}.`}
        </p>
      ) : (
        <p className="min-w-0 text-xs break-words text-destructive" role="alert">
          {result.detail}
        </p>
      )}
      <Button
        size="xs"
        variant="outline"
        disabled={!canTest || state.status === "testing"}
        onClick={() => void run()}
      >
        {state.status === "testing" ? <Spinner /> : null}
        <T>Test connection</T>
      </Button>
    </div>
  );
}
