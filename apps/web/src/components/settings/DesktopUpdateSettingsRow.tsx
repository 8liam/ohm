import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { msg, T, useMessages } from "gt-react";
import { useState } from "react";

import { useDesktopUpdateState } from "../../state/desktopUpdate";
import {
  desktopUpdateInstallLabel,
  desktopUpdateReadyDescription,
  installDesktopUpdate,
} from "../desktopUpdate.notice";
import { Button } from "../ui/button";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

function describeUpdate(
  state: DesktopUpdateState,
  resolve: ReturnType<typeof useMessages>,
): string {
  switch (state.status) {
    case "disabled":
      return resolve(msg("This build of Ohm does not update itself."));
    case "idle":
      return resolve(msg("Ohm checks GitHub for new releases every 30 minutes."));
    case "checking":
      return resolve(msg("Checking for updates."));
    case "up-to-date":
      return resolve(msg`Ohm ${{ version: state.currentVersion }} is the latest version.`);
    case "downloading":
      return state.progress === null
        ? resolve(msg`Downloading Ohm ${{ version: state.version }}.`)
        : resolve(
            msg`Downloading Ohm ${{ version: state.version }}: ${{ percent: Math.round(state.progress * 100) }}%.`,
          );
    case "downloaded":
      return desktopUpdateReadyDescription(state, resolve);
    case "error":
      return resolve(msg`Could not update Ohm: ${{ message: state.message }}`);
  }
}

export function DesktopUpdateSettingsRow() {
  const searchableSetting = useSearchableSetting();
  const resolve = useMessages();
  const state = useDesktopUpdateState();
  const [installing, setInstalling] = useState(false);
  if (state === null) return null;

  const control =
    state.status === "downloaded" ? (
      <Button
        size="sm"
        disabled={installing}
        onClick={() => {
          setInstalling(true);
          void installDesktopUpdate(resolve).finally(() => setInstalling(false));
        }}
      >
        {desktopUpdateInstallLabel(state, resolve)}
      </Button>
    ) : state.status === "disabled" ? null : (
      <Button
        size="sm"
        variant="outline"
        disabled={state.status === "checking" || state.status === "downloading"}
        onClick={() => void window.desktopBridge?.checkForUpdate()}
      >
        <T>Check for updates</T>
      </Button>
    );

  return (
    <SettingsRow
      {...searchableSetting("desktop-update")}
      description={describeUpdate(state, resolve)}
      control={control}
    />
  );
}
