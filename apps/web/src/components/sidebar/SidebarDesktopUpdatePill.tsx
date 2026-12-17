import { DownloadIcon } from "lucide-react";
import { msg, useMessages } from "gt-react";
import { useState } from "react";

import { useDesktopUpdateState } from "../../state/desktopUpdate";
import { desktopUpdateReadyDescription, installDesktopUpdate } from "../desktopUpdate.notice";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** Shows a desktop update from the moment it starts downloading until it is installed. */
export function SidebarDesktopUpdatePill() {
  const resolve = useMessages();
  const state = useDesktopUpdateState();
  const [installing, setInstalling] = useState(false);
  if (state === null || (state.status !== "downloading" && state.status !== "downloaded")) {
    return null;
  }

  const downloading = state.status === "downloading";
  const percent = downloading && state.progress !== null ? Math.round(state.progress * 100) : null;
  const title = downloading
    ? percent === null
      ? resolve(msg`Downloading Ohm ${{ version: state.version }}`)
      : resolve(msg`Downloading Ohm ${{ version: state.version }}: ${{ percent }}%`)
    : resolve(msg`Update to Ohm ${{ version: state.version }}`);
  const description = downloading ? title : desktopUpdateReadyDescription(state, resolve);

  return (
    <div className="relative mx-(--sidebar-row-content-inset) flex min-h-7 shrink-0 items-center overflow-hidden rounded-lg bg-sidebar-control-surface text-2xs leading-4 font-medium text-sidebar-foreground">
      {percent !== null ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 bg-foreground/8"
          style={{ width: `${percent}%` }}
        />
      ) : null}
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-label={description}
            disabled={downloading || installing}
            className="relative z-[1] flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left enabled:hover:bg-sidebar-row-hover"
            onClick={() => {
              setInstalling(true);
              void installDesktopUpdate(resolve).finally(() => setInstalling(false));
            }}
          >
            <DownloadIcon className="size-3.5 shrink-0" />
            <span className="min-w-0 wrap-break-word">{title}</span>
          </button>
        }
        label={description}
      />
    </div>
  );
}
