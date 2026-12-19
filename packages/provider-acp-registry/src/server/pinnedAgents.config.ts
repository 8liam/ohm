import { vendorCliBinary } from "@t3tools/shared/vendorCliInstall";

import type { AcpRegistryAgent, AcpRegistryIndex } from "./AcpRegistrySupport.ts";

/**
 * The only ACP agents this build can launch, copied from the ACP Registry
 * (registry.json version 1.0.0). Nothing is fetched at runtime: update this file to move a pin.
 */
export const AMP_ACP_AGENT_ID = "amp-acp";
/** Amp runs MCP tools from a script in this tool rather than calling them itself. */
export const AMP_CODE_MODE_TOOL_NAMES = ["code_exec"] as const;
/** `ohm` is the MCP server name T3 sends over ACP; Amp exposes each server as a module. */
export const AMP_T3_TOOL_INSTRUCTIONS = `## T3 tools in Amp

T3's tools are functions in the \`ohm\` module, called from \`code_exec\`. Every script starts fresh, so begin each one with its import, such as \`import { schedule_task } from "ohm"\`. Don't guess arguments: before the first use of a tool, give your \`tool_search\` its qualified name, such as \`ohm.schedule_task\`, to get its full signature.

Your own \`create_thread\`, \`amp\` schedules and \`artifact\` do not show up in the user's T3 Code app. For a new thread use \`t3_thread_launch\`, for a schedule \`schedule_task\`, and for a visual \`html_preview\`, then \`html_render\`.

\`Task\` is your native subagent tool. Use \`delegate_task\` for a separate worktree or another provider or model.`;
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

const AMP_ACP_VERSION = "0.15.0";
const AMP_ACP_RELEASE = `https://github.com/8liam/amp-acp/releases/download/v${AMP_ACP_VERSION}`;
const COPILOT_VERSION = "1.0.125";

const ampAcp = {
  id: AMP_ACP_AGENT_ID,
  name: "Amp",
  version: AMP_ACP_VERSION,
  description: "ACP wrapper for Amp",
  license: "Apache-2.0",
  repository: "https://github.com/8liam/amp-acp",
  distribution: {
    binary: {
      "darwin-aarch64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-darwin-aarch64.tar.gz`,
        cmd: "./amp-acp",
        sha256: "5c7363b404522e7aaef81fb0d6010bacd325b94cd0ff8d995281724b74d24bf2",
      },
      "darwin-x86_64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-darwin-x86_64.tar.gz`,
        cmd: "./amp-acp",
        sha256: "72284f6b0f933064896778eeec3f7f2bef4613e537b5b97892b9abbfc0a308c2",
      },
      "linux-aarch64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-linux-aarch64.tar.gz`,
        cmd: "./amp-acp",
        sha256: "db6c793bfefbc6e3de8d09c536a1976f348ba6e693addbdb656d5162ecc71f9b",
      },
      "linux-x86_64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-linux-x86_64.tar.gz`,
        cmd: "./amp-acp",
        sha256: "c20804d3fb585bdf9a789a23dc4da45a0a70bc45ef4440d2e64df326bab79c7b",
      },
      "windows-x86_64": {
        archive: `${AMP_ACP_RELEASE}/amp-acp-windows-x86_64.zip`,
        cmd: "amp-acp.exe",
        sha256: "580215a6398d051c5bd7ed63a8a58341f46cb136cd687267dbd45d1092d03117",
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
