# FAQ

## Is Ohm a harness?

No. A harness turns an LLM into an agent (tools, execution loop, and results). Ohm drives Amp and GitHub Copilot through one interface and does not work without at least one of them installed. See [Amp](./providers-acp.md) and [GitHub Copilot](./providers-copilot.md).

## Is Ohm a fork?

Yes. Ohm is a private fork of [T3 Code](https://github.com/pingdotgg/t3code). The [MIT License](https://github.com/pingdotgg/t3code/blob/main/LICENSE) covers the source code only, not T3 Code's trademarks, name, wordmark, logos, or icons. Ohm uses its own branding and is unofficial and not affiliated with T3 Tools, Inc.

## How much does Ohm cost?

Nothing. You pay your own agent providers.

## Will I get banned for using my subscription?

Ohm drives the official Amp CLI over ACP and the official GitHub Copilot CLI through GitHub's Copilot SDK, so it stays within how those tools are meant to be used. Check each provider's terms for your plan.

## Can I add a bunch of accounts for one agent?

Ohm has no automatic multi-account switcher. For larger pools managed externally (for example via [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)), Ohm can display pooled limits under Usage ([Connect a hub](./usage.md#connect-a-cliproxyapi-hub)).

## Can I use an API key instead of a subscription?

Yes. Add another provider instance in **Settings → Providers** with its own environment variables and endpoint. Your existing setup stays untouched. See [Agents](./install.md#agents).

## Does Ohm support local models?

No. Ohm focuses on the agents it ships with.

## Does my code go to Ohm servers?

No. Code and prompts go directly from your machine to your chosen provider. Ohm sends no usage data, crash reports or traces, and the server only contacts hosts on its egress allowlist. See [Data egress](./data-egress.md).

## Worktrees are eating my disk. How do I clean them up?

Enable automatic cleanup in **Settings → Worktrees → Cleanup**, or run **Delete now** in **Settings → Maintenance → Cleanup**. See [Storage cleanup](./project-settings.md#storage-cleanup).

## Is there voice input?

Yes. See [Voice input](./voice-input.md).

## Does it work on Windows, Mac, and Linux?

The macOS desktop build is the supported release. The server code is cross-platform, but only macOS builds are published. See [Install](./install.md).

## Why is my agent not showing up?

Usually the agent CLI is not installed, not signed in, or not on the `PATH` of the **server machine** (especially with version managers). Sign in on the server machine first (`amp login`, or **Sign in** for GitHub Copilot in **Settings → Providers**) and set **Command** in **Settings → Providers** if needed.

## Open source licenses

Open **Settings → About → Legal → Open source licenses → View licenses** to read third-party license and attribution notices. Search by package name, version, license or component.
