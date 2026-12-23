import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { type M, mSource, msg } from "gt-react";
import { DownloadIcon } from "lucide-react";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { desktopUpdateStateAtom } from "../state/desktopUpdate";
import { toastManager } from "./ui/toast";

type DownloadedUpdate = Extract<DesktopUpdateState, { status: "downloaded" }>;

// "Later" hides the notice for that version until the app restarts; Settings still offers it.
const postponedVersions = new Set<string>();
let activeToastId: string | null = null;

export function desktopUpdateInstallLabel(state: DownloadedUpdate, m: M = mSource): string {
  return state.installMethod === "restart"
    ? m(msg("Restart to update"))
    : m(msg({ context: "button, opens the Ohm release page" })`Open download page`);
}

export function desktopUpdateReadyDescription(state: DownloadedUpdate, m: M = mSource): string {
  return state.installMethod === "restart"
    ? m(msg`Ohm ${{ version: state.version }} is ready. Restart Ohm to finish updating.`)
    : m(
        msg`Ohm ${{ version: state.version }} is out. Ohm can't replace itself from where it runs, so download it and drag it into Applications.`,
      );
}

export async function installDesktopUpdate(m: M = mSource): Promise<void> {
  const bridge = window.desktopBridge;
  if (!bridge) return;
  const failure = await bridge.installUpdate().then(
    (state) => (state.status === "error" ? state.message : null),
    (error: unknown) => (error instanceof Error ? error.message : m(msg("Install failed."))),
  );
  if (failure === null) return;
  toastManager.add({
    type: "error",
    title: m(msg("Could not install the update")),
    description: failure,
  });
}

function showReadyNotice(state: DownloadedUpdate, m: M): void {
  if (activeToastId !== null || postponedVersions.has(state.version)) return;
  const close = () => {
    if (activeToastId !== null) toastManager.close(activeToastId);
  };
  activeToastId = toastManager.add({
    title: m(msg("Update ready")),
    description: desktopUpdateReadyDescription(state, m),
    timeout: 0,
    onClose: () => {
      postponedVersions.add(state.version);
      activeToastId = null;
    },
    actionProps: {
      children: desktopUpdateInstallLabel(state, m),
      onClick: () => void installDesktopUpdate(m),
    },
    data: {
      actionLayout: "stacked-end",
      leadingIcon: <DownloadIcon aria-hidden className="size-4" />,
      secondaryActionProps: {
        children: m(msg({ context: "button, postpones an update" })`Later`),
        onClick: close,
      },
      secondaryActionVariant: "ghost",
    },
  });
}

export function startDesktopUpdateNotice(m: M = mSource): () => void {
  return appAtomRegistry.subscribe(
    desktopUpdateStateAtom,
    (result) => {
      if (result._tag === "Success" && result.value?.status === "downloaded") {
        showReadyNotice(result.value, m);
      }
    },
    { immediate: true },
  );
}
