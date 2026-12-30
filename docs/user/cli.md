# CLI reference (`ohm`)

The `ohm` command runs and manages Ohm servers, background services, threads, workflows, and diagnostics. Run `ohm --help` or `ohm <command> --help` for full flags.

See [Install Ohm](./install.md) for installation.

## Running

| Command                    | Description                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ohm [path]` / `ohm start` | Start a foreground server and open the web app (optionally in a project directory).                          |
| `ohm serve`                | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`). |
| `ohm app [path]`           | Open a directory as a project/thread in the running desktop app.                                             |

## Background service and updates

| Command         | Description                                                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ohm service`   | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `ohm install`   | Install this version as the `ohm` command. To install the background service, run `ohm service install`.                                            |
| `ohm uninstall` | Remove the launcher, background service, and downloaded versions (keeps `~/.ohm/userdata` and `service.env`).                                       |

## Threads, projects, and workflows

| Command        | Description                                                                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ohm thread`   | Script threads on the host (`start`, `send`, `show`, `configure`, `settle`, `unsettle`, `list`; supports `--wait`, `--json`, `--worktree`, `--local`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-ohm-thread). |
| `ohm project`  | Manage projects on the host (e.g. `ohm project add <path> --track <folder>`).                                                                                                                                                                                |
| `ohm workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                                                                       |

## Auth, themes, and policy

| Command      | Description                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ohm auth`   | Manage pairing codes and sessions (`pairing create/list/revoke`, `session list/revoke/issue`).                                                          |
| `ohm theme`  | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                     |
| `ohm policy` | Validate, inspect, sign, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`, `sign`). |

## Diagnostics and maintenance

| Command             | Description                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| `ohm doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`); names a settings file it cannot read. |
| `ohm browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `ohm browser open`  | Open a URL in the thread's built-in browser or the default browser; Linux terminals use it as `BROWSER`.   |
| `ohm trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
