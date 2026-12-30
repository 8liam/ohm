---
slug: index
---

# Ohm user guide

Ohm is a desktop workspace for coding agents, built to keep your code inside your organisation. This guide explains how Ohm works, what you need before starting, and where to find each feature.

## How Ohm works

Ohm gives the coding agents installed on your computer one interface for threads, worktrees, diffs, terminals and pull requests. It ships two agents, [Amp](./providers-acp.md) and [GitHub Copilot](./providers-copilot.md). You can switch agents or models mid-thread and let one agent delegate tasks to another.

### Core concepts

- **Server and clients**: An Ohm server runs on the machine that holds your code and agent CLIs. The desktop app bundles one. The desktop app and the local web client talk to it.
- **Projects**: A project points to a folder (a single Git repo, a [multi-repo folder](./multi-repo-projects.md), or a plain folder). You can also start scratch threads [without a project](./thread-sidebar.md#start-without-a-project).
- **Threads and worktrees**: Each task gets its own **thread**. Run a thread in the project's main checkout, or choose **New worktree** to give it an isolated Git branch and working directory so several agents can work in parallel.
- **Permission modes**: Choose per thread whether an agent asks before acting (**Supervised**), auto-approves file edits (**Auto-accept edits**), uses provider auto-review (**Auto**), or runs without prompts (**Full access**).

## Prerequisites and expectations

- **Bring your own subscription**: Ohm does not resell tokens. Install and sign in to at least one agent before starting a thread.
- **No telemetry**: Ohm sends no usage data, crash reports or traces. The server refuses outbound HTTP to hosts that are not on an allowlist. See [Data egress](./data-egress.md).
- **Git is optional but unlocks the best features**: Branching, isolated worktrees, turn diffs and pull requests need a Git repository.
- **Your machine must stay awake**: Agents pause if the machine sleeps. Use the [background service](./background-service.md) for always-on hosts.

## Quickstart

1. **Install Ohm** ([Install Ohm](./install.md)).
2. **Set up an agent** on the Welcome page or in [Settings → Providers](./install.md#agents): `amp login` for Amp, or `copilot` then `/login` for GitHub Copilot.
3. **Open or clone a project** and start a thread ([Working with threads](./thread-sidebar.md)).
4. Check the [permission mode](./permission-modes.md) before sending your request.

## Documentation index

### Getting started

- [Install, sign in and import conversations](./install.md)
- [FAQ and licenses](./faq.md)

### Everyday workflow

- [Start, move, group or snooze threads](./thread-sidebar.md)
- [Messages, attachments, activity log and rewind](./composer.md)
- [Permission modes](./permission-modes.md)
- [Git, diffs, pull requests and issues](./source-control.md)
- [Subagents and delegation](./subagents.md)
- [Terminal](./terminal.md)

### Workspace tools & media

- [Browser, profiles and recordings](./browser.md)
- [Devices](./devices.md)
- [Visual replies and MCP apps](./html-renders.md)
- [SnapShots](./snap-shot.md)
- [Voice input](./voice-input.md)
- [Prompt links](./prompt-links.md)

### Projects, automation & customization

- [Project settings, cleanup and scheduled tasks](./project-settings.md)
- [Project configuration (`t3.json`) and actions](./t3-json.md)
- [Projects with several repositories](./multi-repo-projects.md)
- [Workflows](./workflows.md)
- [Text generation models](./text-generation.md)
- [MCP servers and skills](./tools.md)
- [Appearance and themes](./appearance.md)
- [Custom frontends on desktop](./custom-frontends.md)
- [Shortcuts and keyboard focus](./keybindings.md)

### Agents

- [Amp](./providers-acp.md)
- [GitHub Copilot](./providers-copilot.md)

### Integrations

- [Connect outside agents over MCP](./outside-agents.md)
- [Secrets and headless 1Password](./secrets.md)

### Operations, monitoring & admin

- [Running Ohm in the background](./background-service.md)
- [Updates and V1 recovery](./updating.md)
- [Usage, pricing and limits](./usage.md)
- [Diagnostics, power and issue triage](./diagnostics.md)
- [CLI reference (`ohm`)](./cli.md)
- [Data egress](./data-egress.md)
- [Managed policy](./managed-policy.md)
