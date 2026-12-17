# Updating Ohm

Ohm clients and servers can run on different machines and must share a compatible orchestration protocol. When a server or provider is behind, **Settings → Environments** handles updates.

## Update the desktop app

Ohm does not update itself. Your organisation ships new desktop builds.

## Continue threads after restarts

**Settings → Maintenance → Continue threads after restarts** is enabled by default. After an update, crash, or reboot (once Ohm starts again), supported active threads automatically resume—and threads waiting on subagents or monitors are woken and notified that background work stopped.

- Threads waiting for your approval/answer/secret—or archived, snoozed, or settled—are not auto-resumed.
- After 3 consecutive crash recoveries of an unfinished turn, the thread waits for your next message.
- Updating from V1? Read [Threads from older Ohm versions](./thread-migration.md).

## Update a connected server manually

| Situation                           | Action                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Background service / desktop server | Click **Update server** in **Settings → Environments** (desktop hosts relaunch automatically).          |
| Installed `ohm` CLI                 | Run `ohm update <version>` on the host (then `ohm service restart` if you declined the restart prompt). |
| `npx` server                        | Stop the server and relaunch with `npx ohm@<version>` and your usual flags.                             |
| Package manager (Nix, AUR)          | Update via your package manager.                                                                        |

Each server checks npm/Homebrew/pnpm using its own local registry and proxy settings.

## Update providers

Open **Settings → Providers** and click **Update now** on individual providers or **Update all** across connected environments. Running chats keep using their current CLI until they end; new sessions and model catalogs refresh automatically. (Provider update checks in **Settings → Maintenance** must be enabled to fetch model catalog updates.)

Turn on **Automatically update provider CLIs** in **Settings → Providers → Advanced** to install compatible updates per environment when no agent is working or waiting for your approval. A new release is installed once it has been out for a day, and a failed update is retried once a day later (requires provider update checks).

## Troubleshooting

- **Version mismatch**: Update whichever side (app or server) the connection notice names.
- **Company-managed devices**: Ohm trusts root certificates in your operating system's store as well as Node's own, so networks that inspect TLS with a company root work without extra setup. Set `NODE_USE_SYSTEM_CA=0` to trust only Node's roots.
- **Failed update**: Retry once; confirm you updated the host machine (not just the client) and that only one server owns the Ohm home directory.
- **macOS Alpha → Beta**: Open `/Applications/Ohm (Beta).app` manually and re-pin it to the Dock.
- **Desktop won't start**: If the recovery window reports an incompatible migration history, install the version that last wrote to the database or a compatible update. Otherwise install the last version that worked, or use **Copy details** in the recovery window for a bug report.
