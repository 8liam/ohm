<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/ohm-mark-white.svg" />
    <img src="./assets/brand/ohm-mark-black.svg" width="80" height="80" alt="Ohm logo" />
  </picture>
</p>

<h1 align="center">Ohm</h1>

<p align="center">A desktop workspace for coding agents, built to keep your code inside your organisation.</p>

Ohm runs Amp and GitHub Copilot on your machine and gives them one interface for threads, worktrees, diffs, terminals and pull requests. Nothing leaves the machine unless your organisation allows it.

## What you get

- **Two agents.** [Amp](./docs/user/providers-acp.md) runs over ACP through a pinned `amp-acp` adapter checked against its sha256, which Ohm downloads for you. [GitHub Copilot](./docs/user/providers-copilot.md) runs the `copilot` on your PATH through GitHub's Copilot SDK.
- **No telemetry.** No analytics, crash reporting, tracing or feedback reports.
- **An egress allowlist.** The server refuses outbound HTTP to any host that is not on the list, and the list holds only the hosts your source control and agents need. [Data egress](./docs/user/data-egress.md) names every host.
- **Local only.** Ohm serves the desktop app and the local web client. There is no relay, no guest links and no mobile app.
- **On-prem source control.** Bitbucket Data Center works as a full source control host, including pull requests and their checks. GitHub Enterprise hosts work too but are marked "coming soon" in the app. See [Source control](./docs/user/source-control.md).
- **Usage priced at API rates.** The Usage page counts the tokens each Amp turn reports and prices them at the model's API list price.

## Install

1. Get the macOS build from [Releases](https://github.com/8liam/ohm/releases). Builds are not signed yet, so the first time you open Ohm, right-click it in Applications and choose **Open**. Ohm checks Releases for newer versions and offers to install them.
2. Install and sign in to at least one agent:
   - Amp: install the CLI from [ampcode.com](https://ampcode.com), then run `amp login`.
   - GitHub Copilot: install the [Copilot CLI](https://github.com/github/copilot-cli), run `copilot`, then `/login`.
3. Open Ohm. The welcome page checks both agents and shows the command to run for anything that is missing.

Amp can run work in orbs. Self-hosted orb providers keep that compute on your own network. Amp's built-in orbs run on Amp's cloud, so check your organisation's policy before you turn them on.

## Build from source

You need Node.js 24 or later and [Vite+](https://viteplus.dev) (`vp`).

```bash
vp i
vp run dev
```

Build the macOS app:

```bash
node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64
```

The [development runbook](./docs/operations/00_development.md) covers ports, test data and the dev server. The [architecture overview](./docs/internals/01_architecture.md) explains how the server and agents fit together.

## Checks

```bash
vp run check        # format, lint and types
vp run i18n:check   # translation catalogs
vp test run <files> # tests for what you changed
```

CI runs the check and test jobs on self-hosted Linux runners. Desktop builds run only when started by hand from the Actions tab.

## License

MIT. See [LICENSE](./LICENSE). Ohm started as a fork of [T3 Code](https://github.com/pingdotgg/t3code), and the original copyright notice stays in LICENSE as the license requires.
