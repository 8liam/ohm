# Ohm user guide

Ohm is a desktop workspace for coding agents, built to keep your code inside your organisation. This guide explains how Ohm works, what you need before starting, and where to find each feature.

## How Ohm works

Ohm gives the coding agents installed on your computer one interface for threads, worktrees, diffs, terminals and pull requests. It ships two agents, Amp and GitHub Copilot, both over [ACP](./providers-acp.md). You can switch agents or models mid-thread and let one agent delegate tasks to another.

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
2. **Set up an agent** on the [Welcome page](./welcome-page.md) or in **Settings → Providers**: `amp login` for Amp, or `copilot` then `/login` for GitHub Copilot.
3. **Open or clone a project** and start a thread ([Working with threads](./thread-sidebar.md)).

---

## Documentation index

### Getting started

- [Install Ohm](./install.md) — Desktop app, `ohm` CLI, and agent setup.
- [Welcome page](./welcome-page.md) — First-run agent setup.
- [FAQ](./faq.md) — Common questions on pricing, subscriptions, privacy, limits, and troubleshooting.
- [Threads from older T3 Code versions](./thread-migration.md) — V1 → V2 database migration and recovery backups.

### Everyday workflow

- [Working with threads](./thread-sidebar.md) — Starting threads, scratch threads, pinning, settling, snoozing, archiving, and side chats.
- [Messages and context](./composer.md) — Composer formatting, attachments, queueing/steering, `@` threads/models, `#` PRs, `/goal`, stash, and rewind.
- [Permission modes](./permission-modes.md) — Supervised, Auto-accept edits, Auto, Full access, push-hook prompts, and provider differences.
- [Diffs and workspace files](./diffs.md) — Turn diffs, branch comparisons, commits view, file editor, and inline review comments.
- [Source control](./source-control.md) — GitHub, GitHub Enterprise, Bitbucket Cloud and Data Center, PR review guides, stacks, and PR watching.
- [Activity log](./activity-log.md) — Inspecting tool calls, hiding work logs / Zen mode, and screen reader announcements.
- [Subagents and delegation](./subagents.md) — Parallel Ohm-delegated and agent-native subagents.
- [Context in portable handoffs](./portable-handoffs.md) — How conversation context transfers across provider switches and forks.
- [Files in question answers](./question-attachments.md) — Attaching files and images when answering agent questions.
- [Terminal](./terminal.md) — Integrated host terminals, scrollback limits, custom shells, and fish config.

### Workspace tools & media

- [Built-in browser](./browser.md) — Preview tabs, profiles, viewports, element picker, annotations, recordings, and agent browser access.
- [Import browser sessions](./browser-import.md) — Copying cookies from Chrome, Safari, Firefox, Zen, or Helium into the desktop preview browser.
- [Use Ohm as your default browser](./default-browser.md) — Opening links and HTML files in Ohm on macOS.
- [Devices](./devices.md) — Live iOS Simulators, Android Emulators, physical Android devices, SSH device hosts, and Simlock pools.
- [Visual replies and MCP apps](./html-renders.md) — Inline HTML charts/diagrams/mockups and interactive MCP Apps.
- [SnapShots](./snap-shot.md) — Desktop window capture with accessibility text attached to drafts.
- [Voice input](./voice-input.md) — On-device, environment, and cloud speech-to-text dictation and transcript cleanup.
- [Prompt links](./prompt-links.md) — Shareable prefilled draft links and thread links.

### Projects, automation & customization

- [Settings and project overrides](./project-settings.md) — Scope inheritance, pinning/archiving projects, worktree cleanup, scheduled tasks, and webhooks.
- [Project configuration (`t3.json`) and actions](./t3-json.md) — Checked-in repo config, setup/dev/settle scripts, and schema reference.
- [Projects with several repositories](./multi-repo-projects.md) — Multi-repo folders, external folders, submodules, and custom worktree layouts.
- [Workflows](./workflows.md) — Durable multi-stage TypeScript workflows (Labs) with schedules, webhooks, and approvals.
- [Text generation models](./text-generation.md) — Fast/cheap API models for titles, commits, PR descriptions, and voice cleanup.
- [MCP servers and skills](./tools.md) — Adding MCP servers to agent sessions and hiding skills, in `settings.json`.
- [Appearance and themes](./appearance.md) — Built-in themes, custom palettes/CSS, background images, LaTeX math, and environment themes.
- [Custom frontends on desktop](./custom-frontends.md) — Hot reload a worktree or use your own build with your existing environments.
- [Keybindings](./keybindings.md) — Shortcuts, `keybindings.json` syntax, `when` conditions, and hardware keyboards.
- [Keyboard focus](./keyboard-focus.md) — Full keyboard workspace navigation (`F6`, sidebar, and settings).

### Agents

- [Amp and GitHub Copilot](./providers-acp.md) — Sign-in, pinned ACP bridge, Amp server URL, Copilot GitHub Enterprise host, and permissions.

### Integrations

- [Outside agents](./outside-agents.md) — Connecting other agents or bots to Ohm over MCP, plus `ohm thread` host scripting.
- [Secrets](./secrets.md) — 1Password CLI references and private in-thread agent secret cards.
- [1Password service account](./secrets-1password-service-account.md) — Headless 1Password setup with a service account token.
- [1Password Connect](./secrets-1password-connect.md) — Headless 1Password setup with a Connect server.

### Operations, monitoring & admin

- [Running Ohm in the background](./background-service.md) — Background user service, `service.env`, Linux OOM protection, and `ohm doctor`.
- [Updating Ohm](./updating.md) — Updating desktop, servers, providers, Stable/Nightly tracks, and restart continuation.
- [Usage and limits](./usage.md) — Token/cost tracking, custom model pricing, pooled subscription quotas, CLIProxyAPI hubs, and HTTP quota sources.
- [Maintenance, power, and diagnostics](./diagnostics.md) — Background activity profiles, keep awake, Diagnostics UI, and `ohm trace`.
- [CLI reference (`ohm`)](./cli.md) — Complete overview of `ohm` subcommands.
- [Data egress](./data-egress.md) — Every host Ohm can contact, and the allowlist settings.
- [Triage an issue](./triage.md) — Letting an agent investigate an Ohm bug and draft an issue.
- [Managed policy](./managed-policy.md) — Machine-wide enterprise configuration via JSON, macOS profiles, and Windows GPO/registry.
- [Open source licenses](./open-source-licenses.md) — Viewing third-party license notices in the app.
