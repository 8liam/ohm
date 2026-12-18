import { vendorCliBinary } from "@t3tools/shared/vendorCliInstall";

import type { AcpRegistryAgent, AcpRegistryIndex } from "./AcpRegistrySupport.ts";

/**
 * The only ACP agents this build can launch, copied from the ACP Registry
 * (registry.json version 1.0.0). Nothing is fetched at runtime: update this file to move a pin.
 */
export const AMP_ACP_AGENT_ID = "amp-acp";
/** Amp runs MCP tools from a script in this tool rather than calling them itself. */
export const AMP_CODE_MODE_TOOL_NAMES = ["code_exec"] as const;
/**
 * amp-acp can leave `session/prompt` open with no updates after Amp stalls. A turn this quiet,
 * with no tool, subagent or agent request open, fails so the user can send again. Keep it longer
 * than amp-acp's own 10-minute watchdog, which stops the CLI cleanly with a clearer error.
 */
export const AMP_PROMPT_INACTIVITY_TIMEOUT = "12 minutes";
/**
 * amp-acp closes a tool only on Amp's `tool_result`, so a stream that dies mid-tool (such as
 * across host sleep) leaves it open. After this long with no update, open tools stop holding
 * the timeout above. Amp sends nothing between `tool_use` and `tool_result`, so a long silent
 * build must fit inside this. amp-acp reconciles dead streams itself; this is the last resort.
 */
export const AMP_OPEN_TOOL_INACTIVITY_HOLD = "2 hours";
export const COPILOT_ACP_AGENT_ID = "github-copilot-cli";

/** A command on PATH the agent may launch with instead of its pinned distribution. */
export const PREFERRED_PATH_COMMANDS: Readonly<Record<string, string>> = {
  [COPILOT_ACP_AGENT_ID]: vendorCliBinary("copilot"),
};

/** The vendor CLI each pinned agent drives. The agent counts as installed only when it is on PATH. */
export const REQUIRED_PATH_COMMANDS: Readonly<Record<string, string>> = {
  [AMP_ACP_AGENT_ID]: vendorCliBinary("amp"),
  [COPILOT_ACP_AGENT_ID]: vendorCliBinary("copilot"),
};

/**
 * amp-acp 0.13.0 passes `--model` when it resumes a thread, and Amp now rejects `--model` on
 * `threads continue`. The shim, set as amp-acp's `AMP_CLI_PATH`, sends the same model as `--mode`,
 * which Amp accepts there. Fixed upstream in tao12345666333/amp-acp#113; drop it with the next pin.
 */
export const AMP_CLI_RESUME_SHIM = {
  agentId: AMP_ACP_AGENT_ID,
  environmentVariable: "AMP_CLI_PATH",
  fileName: "amp-resume-shim.sh",
  script: `#!/bin/sh
resuming=0
[ "$1" = threads ] && [ "$2" = continue ] && resuming=1
first=1
for argument do
  [ "$first" = 1 ] && set -- && first=0
  [ "$resuming" = 1 ] && [ "$argument" = --model ] && argument=--mode
  set -- "$@" "$argument"
done
exec ${vendorCliBinary("amp")} "$@"
`,
} as const;

const AMP_ACP_VERSION = "0.13.0";
const AMP_ACP_RELEASE = `https://github.com/tao12345666333/amp-acp/releases/download/v${AMP_ACP_VERSION}`;
const COPILOT_VERSION = "1.0.125";

const ampAcp = {
  id: AMP_ACP_AGENT_ID,
  name: "Amp",
  version: AMP_ACP_VERSION,
  description: "ACP wrapper for Amp",
  license: "Apache-2.0",
  repository: "https://github.com/tao12345666333/amp-acp",
  distribution: {
    binary: {
      "darwin-aarch64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-darwin-aarch64.tar.gz`,
        cmd: "./amp-acp",
        sha256: "ca3315e3e54ea85c7e5db09d19a1908cd2ea149c8e83a728cefb814c7a490edf",
      },
      "darwin-x86_64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-darwin-x86_64.tar.gz`,
        cmd: "./amp-acp",
        sha256: "75aeeb10a346276151fb38812a8aafd95d108765e794da0e1ff30b0aebfc6752",
      },
      "linux-aarch64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-linux-aarch64.tar.gz`,
        cmd: "./amp-acp",
        sha256: "ad7e1c23ec29bf47f757d656fc4c9a957dd60533da034213a6bc7d33d1813d32",
      },
      "linux-x86_64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-linux-x86_64.tar.gz`,
        cmd: "./amp-acp",
        sha256: "205c819383b6fd389b408120ebea9cdde5c2957530b5ce4ebc912998d4118f8b",
      },
      "windows-x86_64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-windows-x86_64.zip`,
        cmd: "amp-acp.exe",
        sha256: "5bb7aad1f40f6a1c41a81dbb566bf550a00a627da41508b035cca8765a1422dd",
      },
    },
  },
} as const satisfies AcpRegistryAgent;

const githubCopilot = {
  id: COPILOT_ACP_AGENT_ID,
  name: "GitHub Copilot",
  version: COPILOT_VERSION,
  description: "GitHub's AI pair programmer",
  license: "proprietary",
  repository: "https://github.com/github/copilot-cli",
  website: "https://github.com/features/copilot/cli/",
  distribution: {
    npx: { package: `@github/copilot@${COPILOT_VERSION}`, args: ["--acp"] },
  },
} as const satisfies AcpRegistryAgent;

export const PINNED_ACP_INDEX = {
  version: "1.0.0",
  agents: [ampAcp, githubCopilot],
} as const satisfies AcpRegistryIndex;
