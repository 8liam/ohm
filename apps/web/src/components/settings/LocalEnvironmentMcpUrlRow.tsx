import {
  localEnvironmentMcpUrl,
  type ConnectionCatalogEntry,
} from "@t3tools/client-runtime/connection";
import { msg, T, useGT } from "gt-react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { isLoopbackHostname } from "~/environments/primary/target";

function useCopyMcpUrl() {
  const gt = useGT();
  return useCopyToClipboard<{ url: string }>({
    target: {
      target: "MCP URL",
      unavailableMessage: msg("Clipboard API is unavailable while copying MCP URL."),
      failureMessage: msg("Failed to copy MCP URL to the clipboard."),
    },
    onCopy: ({ url }) => {
      toastManager.add({
        type: "success",
        title: gt`MCP URL copied`,
        description: gt`Add it to an agent, e.g. claude mcp add --transport http ohm ${{ url }}`,
      });
    },
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not copy MCP URL`,
          description: error.message,
        }),
      );
    },
  });
}

/** Copying the host's own MCP address, for agents on this machine. */
export function LocalEnvironmentMcpUrlRow({ entry }: { readonly entry: ConnectionCatalogEntry }) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const { copyToClipboard: copyMcpUrl } = useCopyMcpUrl();
  const mcpUrl = localEnvironmentMcpUrl({ entry });
  if (mcpUrl === null) return null;
  const loopback = isLoopbackHostname(new URL(mcpUrl).hostname);
  return (
    <SettingsRow
      {...setting("mcp-url")}
      description={
        loopback
          ? gt`Give this URL to an agent running on this machine: ${{ url: mcpUrl }}`
          : gt`Give this URL to an agent that can reach this environment: ${{ url: mcpUrl }}`
      }
      control={
        <Button size="sm" variant="outline" onClick={() => copyMcpUrl(mcpUrl, { url: mcpUrl })}>
          <T>Copy</T>
        </Button>
      }
    />
  );
}
