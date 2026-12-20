# Amp and GitHub Copilot

Ohm ships two agents, Amp and GitHub Copilot. Both run over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). Ohm has no agent registry fetch and no "add any agent" flow. Each agent is pinned in the repository, so the version you run is the version the build was tested with.

Turn each agent on or off in **Settings → Providers**. New threads and text generation default to Amp. Text generation falls back to Copilot when Amp is not available.

## Amp

- **Install and sign in.** Install the CLI from [ampcode.com](https://ampcode.com), then run `amp login`. Or paste an access token in **Amp access token**. Ohm passes it to Amp as `AMP_API_KEY`.
- **ACP bridge.** Ohm runs a pinned `amp-acp` binary and checks its sha256 before it starts. Set **ACP bridge override** to run your own `amp-acp` executable instead.
- **Self-hosted Amp.** Set **Amp server URL** to your organisation's server. Ohm passes it to Amp as `AMP_URL`. Add the same host to `egress.ampUrl` so the [egress allowlist](./data-egress.md) lets the request through.

## GitHub Copilot

- **Install and sign in.** Install the [Copilot CLI](https://github.com/github/copilot-cli), run `copilot`, then `/login`.
- **Executable.** Ohm uses `copilot` on your PATH. If there is none, it runs the pinned `@github/copilot` npm package. Set **Copilot executable** to use a specific binary.
- **GitHub Enterprise.** Set **GitHub Enterprise host** for GitHub Enterprise Server or a data-residency host. Ohm passes it to Copilot as `GH_HOST`.

## Models and permissions

Each agent reports its own models, and the model picker shows them. Add unlisted model ids under **Custom models**. When an agent asks for approval, Ohm answers according to the thread's [permission mode](./permission-modes.md):

- **Supervised**: shows approval requests in chat.
- **Auto-accept edits**: approves edits inside the thread's folders and asks for everything else.
- **Auto** and **Full access**: approve automatically.

File reads and searches never wait for approval.

## Token usage

T3 Code records per-turn token usage from any ACP agent that returns standard `PromptResponse.usage` counters (leaving turns as unavailable when an agent omits `usage`). Older agents that report cumulative session totals instead of per-turn counters can inflate recorded turn totals until fixed upstream.

## Checkpoints

Checkpoint rollback restores workspace files as usual. ACP agents cannot rewind their own conversation, so the next turn starts a fresh session with the kept history.
