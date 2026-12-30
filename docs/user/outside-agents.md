# Outside agents

Connect external agents (a coding agent in your terminal, a chat app, or any OAuth-capable MCP client) to your Ohm environment over MCP to read projects/threads, launch and message threads, and monitor events. For the reverse direction see [MCP servers and skills](./tools.md).

**Access covers the environment.** A project ID selects a target without restricting access to it. Don't authorize a client that should only see one project.

## Quick setup

Open the command palette (`Cmd/Ctrl+K`) and run **Use Ohm in another app (MCP)** (or open **Settings → Sharing & access**), pick your app, and follow the prompts.

- To copy the raw MCP endpoint (`https://<environment-address>/mcp`) of the machine you are on, use **MCP URL** in **Settings → Sharing & access**: it is a `localhost` or `https://` address. OAuth requires `https://` or `localhost` (plain `http://` LAN addresses cannot complete OAuth).

### Other clients

Add a custom remote MCP server to any OAuth-capable MCP client, pointing to `https://<environment-address>/mcp` with **OAuth** authentication (no client ID or secret needed).

## Approve access and permissions

The first time an outside agent connects, approve its sign-in page (via an already-authorized browser, or a one-time pairing code from **Settings → Sharing & access** / `ohm auth pairing create`).

- **Read only**: Inspect projects, threads, providers, and models.
- **Supervised → Full access**: Also launch, message, and stop threads up to the granted permission mode. Managing [workflow runs](./workflows.md) or using approval-skipping agent modes requires **Full access** (or your policy's maximum mode).
- Sign-ins last **30 days**; revoke anytime in **Settings → Sharing & access**.

## Available tools and limits

Tools that act as a running Ohm thread (`delegate_task`, `create_threads`, `request_secret`, `html_render`, `preview_*`, `device_*`, `t3_worktree_handoff`) only work for agents running **inside** Ohm.

- Use `t3_thread_launch` + `t3_thread_wait` / `t3_thread_read` to run and follow work.
- If a launch reply is lost, call `t3_thread_list` from the same session with the original `clientRequestId`, project and environment. Use `allProjects: true` for Scratch. An empty list can mean the launch is still in flight. Retrying `t3_thread_launch` can start work if the first request never arrived.
- Pass `projectId` or `threadId` explicitly (or `allProjects: true` on `t3_thread_list`).
- **MCP Events (`io.modelcontextprotocol/events`)**: Bots can poll, stream, or subscribe via HTTPS webhooks (up to 1-hour leases; latest 1,000 milestones buffered in memory) for turn, approval, guest, PR watch, and workflow events. For local webhook testing, set `T3CODE_MCP_WEBHOOK_ALLOWED_HOSTS=localhost,127.0.0.1` on the server.

## Host scripts (`ohm thread`)

On the server machine itself, drive threads directly without OAuth:

```sh
id=$(ohm thread start . "Find why the tests are slow")
ohm thread send "$id" "Now fix it" --wait
ohm thread send "$id" "Start over: review the diff" --fresh
ohm thread show "$id"
ohm thread configure "$id" --provider <id> --model <slug>
ohm thread settle "$id"
ohm thread list
```

- Pass `--worktree <base-branch>`, `--title` / `--generate-title`, `--provider <id> --model <slug>`, `--option id=value`, or `-` to read the prompt from stdin.
- Without `--worktree`, a thread starts where the project's new threads do by default. Pass `--local` to start it in the project folder even when that default is a new worktree.
- `--wait` prints the reply and exits `1` on failure/stop or `2` when waiting for user input. Add `--json` for structured output including the thread ID.
- `ohm thread configure` prints a thread's provider and model. With `--provider` and `--model` (and `--option`), it saves them right away, as the `t3_thread_configure` tool does. A running turn keeps its model, and the next turn uses the new one. A running turn blocks a provider change.
- To start a fresh provider session in the same thread, pass `--fresh` to `ohm thread send`. The composer's `/clear` does not work here: `ohm thread send` passes it to the provider as ordinary message text.
- `ohm thread list` shows a thread that asked a question as `needs input`. `ohm thread send` answers that question instead of queuing a new turn. With `--fresh` it exits with an error until the question is answered.
- `ohm thread settle` moves a finished thread out of the active list, as Settle does in the app. A new message brings it back, or run `ohm thread unsettle`.
- `ohm thread show --json` gives each message `createdBy` (`user`, `agent`, or `system`), `creationSource`, and `senderThreadId`. `creationSource` records how the message reached the thread (`web`, `mcp`, `provider`, or `server`). Messages sent from the composer in the web and desktop apps use `web`. `mcp` covers sends from another thread, an outside agent, or an `ohm thread` command. A person's answer to an agent's question can have `creationSource` set to `server`. A `null` `createdBy` or `creationSource` means that detail is unknown. A `null` `senderThreadId` means no thread on this machine is recorded as the sender.
