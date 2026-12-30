# Install Ohm

Ohm runs coding agents on your computer and lets you control them from the desktop app or the local web app. Install it on the machine where your agents will run.

## Requirements

You need at least one installed, signed-in agent before starting a thread: Amp or GitHub Copilot. You can launch Ohm first and set up agents from the Welcome page or **Settings → Providers**.

## Desktop app

Download the macOS build from [Releases](https://github.com/8liam/ohm/releases). Builds are not signed yet, so the first time you open Ohm, right-click it in Applications and choose **Open**.

### The `ohm` command

The desktop app bundles `ohm`. Use **Add to PATH** in **Settings → About** if needed, then open a new terminal. Run `ohm app` (or `ohm app ../my-project`) to open a folder in the running desktop app, or drag folders from your file manager onto the desktop sidebar.

| Task                          | Command                                                                  |
| ----------------------------- | ------------------------------------------------------------------------ |
| Start server and open web app | `ohm` (or `ohm ./my-project`)                                            |
| Start server without browser  | `ohm serve`                                                              |
| Run in the background         | `ohm service install` ([Background service](./background-service.md))    |
| Update                        | `ohm update`                                                             |
| Reclaim database space        | `ohm doctor` ([Details](./background-service.md#reclaim-database-space)) |
| Uninstall                     | `ohm uninstall`                                                          |

If `ohm` reports a server is already running, pass a separate `--base-dir`. Run `ohm --help` for all commands. See the [CLI reference](./cli.md).

## Agents

Open **Settings → Providers**, select the environment, and enable the agents you use. Installation and sign-in always happen on the **environment's machine**.

| Agent              | Install and authenticate                                                                                          | Guide                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| **Amp**            | Install the CLI from [ampcode.com](https://ampcode.com) and run `amp login`.                                      | [Amp](./providers-acp.md#amp)     |
| **GitHub Copilot** | Install the [Copilot CLI](https://github.com/github/copilot-cli), then sign in from the Welcome page or Settings. | [Copilot](./providers-copilot.md) |

- **Command**: If a CLI isn't on the server's `PATH` (common with version managers), set **Command** in the agent's settings.
- **Multiple instances**: Add extra instances for separate accounts, API keys, or custom endpoints (mark secret env vars as sensitive).

## Welcome page

On a fresh install, the Welcome page checks Amp and GitHub Copilot. Choose **Set up** to install an agent's CLI and sign in, then **Start**, or **Start without an agent**. Reopen it from **Settings → About → Welcome page → Open**. When an agent is not installed or not signed in, its banner in a chat offers **Set up** too. Click **Add to PATH** if the `ohm` command isn't on your shell `PATH` yet.

## Import projects and conversations

Open **Settings → Projects → Import projects and their threads** on the right environment, or use the Welcome page. Choose **Review all** to pick from sessions active in the last 30 days. For your home, Downloads or temp directory, add the folder as a project first (for example `ohm project add ~`).

Repeat for more than 100 conversations or 4 GiB per project. Import skips duplicates and inactive sessions older than 30 days. It also skips sessions over 4 GiB, 100,000 records or 32 MiB of retained history. Imported threads keep the first prompt and recent messages (200 total), omitting attachments and tool activity. For an old Ohm database, see [V1 recovery](./updating.md#recover-v1-threads).

## Next steps

- [User guide index](./README.md): overview of how Ohm works.
- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): control when agents ask before acting.
- [Updating Ohm](./updating.md): keep apps and servers up to date.
