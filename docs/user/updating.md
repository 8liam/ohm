# Updating Ohm

Ohm clients and servers can run on different machines and must share a compatible orchestration protocol. When a server or provider is behind, **Settings → Environments** handles updates.

## Update the desktop app

Ohm does not update itself. Your organisation ships new desktop builds.

## Continue threads after restarts

**Settings → Maintenance → Continue threads after restarts** is enabled by default. After an update, crash, or reboot (once Ohm starts again), supported active threads automatically resume—and threads waiting on subagents or monitors are woken and notified that background work stopped.

- Threads waiting for your approval/answer/secret—or archived, snoozed, or settled—are not auto-resumed.
- After 3 consecutive crash recoveries of an unfinished turn, the thread waits for your next message.
- Updating from V1? See [Recover V1 threads](#recover-v1-threads).

## Update a connected server manually

| Situation                           | Action                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Background service / desktop server | Click **Update server** in **Settings → Environments** (desktop hosts relaunch automatically).          |
| Installed `ohm` CLI                 | Run `ohm update <version>` on the host (then `ohm service restart` if you declined the restart prompt). |
| `npx` server                        | Stop the server and relaunch with `npx ohm@<version>` and your usual flags.                             |
| Package manager (Nix, AUR)          | Update via your package manager.                                                                        |

Each server checks npm/Homebrew/pnpm using its own local registry and proxy settings.

## Update providers

Open **Settings → Providers** and click **Update** on a provider or **Update all** across connected environments. Running chats keep using their current CLI until they end; new sessions and model catalogs refresh automatically. (Provider update checks in **Settings → Maintenance** must be enabled to fetch model catalog updates.)

Turn on **Automatically update provider CLIs** in **Settings → Providers → Advanced** to install compatible updates per environment when no agent is working or waiting for your approval. A new release is installed once it has been out for a day, and a failed update is retried once a day later (requires provider update checks).

## Troubleshooting

- **Version mismatch**: Update whichever side (app or server) the connection notice names.
- **Company-managed devices**: Ohm trusts root certificates in your operating system's store as well as Node's own, so networks that inspect TLS with a company root work without extra setup. Set `NODE_USE_SYSTEM_CA=0` to trust only Node's roots.
- **Failed update**: Retry once; confirm you updated the host machine (not just the client) and that only one server owns the Ohm home directory.
- **macOS Alpha → Beta**: Open `/Applications/Ohm (Beta).app` manually and re-pin it to the Dock.
- **Desktop won't start**: If the recovery window reports an incompatible migration history, install the version that last wrote to the database or a compatible update. Otherwise install the last version that worked, or use **Copy details** in the recovery window for a bug report.

### Update refused: old service launcher

An app update replaces the server process, but an older background service launcher keeps running until the service restarts. Older launchers (or launchers whose version cannot be verified) can damage the database if an update rolls back, so Ohm refuses the remote update and leaves everything running unchanged.

#### If the error gives an `ohm service restart` command

Your service definition already points to a safe launcher, and only the old launcher process is still running. Run the `ohm service restart` command from the error on the server machine (keeping its `--base-dir` flag if shown), wait for the server to reconnect, and update from the app again. You do not need the manual steps below.

#### Manual update on the server

Use these steps when a restart is not enough or the running launcher could not be verified.

> **Warning:** This manual update path makes **no automatic database backup**. Do not skip the backup step below.

First, identify the Ohm home directory (`<Ohm home>`) and database path for the service:

- The default Ohm home is `~/.ohm` on Linux/macOS and `%USERPROFILE%\.ohm` on Windows (`$HOME\.ohm` in PowerShell).
- If the service uses a custom home, run `ohm service status` or inspect the installed service definition:
  - **Linux**: Check `OHM_HOME` in `systemctl --user cat ohm.service` (`~/.config/systemd/user/ohm.service`).
  - **macOS**: Check `OHM_HOME` in `~/Library/LaunchAgents/dev.ohm.app.service.plist`.
  - **Windows**: Check the `--base-dir` argument in the `ohm-<domain>-<user>` task's action in Task Scheduler.
- The database is `<Ohm home>/userdata/statev2.sqlite`.

Then follow these steps in order:

1. **Stop the running service** while keeping its service definition installed:
   - If you started `__service-launcher` in the foreground, press `Ctrl-C` in its terminal.
   - **Linux**: Run `systemctl --user stop ohm.service`. Keep the unit installed.
   - **macOS**: Run `launchctl bootout gui/$(id -u)/dev.ohm.app.service`. Keep the plist (`~/Library/LaunchAgents/dev.ohm.app.service.plist`).
   - **Windows**: Open Task Scheduler, find the `ohm-<domain>-<user>` task (for `%USERDOMAIN%` and `%USERNAME%`), **disable** it, and then **End** it. Keep the task.
2. **Wait for both the launcher and server processes to exit completely** before touching the database:
   - **Linux**: Confirm `systemctl --user status ohm.service` shows the service is inactive with no running processes.
   - **macOS**: Confirm `launchctl print gui/$(id -u)/dev.ohm.app.service` reports that the service could not be found (plain `bootout` can return before shutdown finishes).
   - **Windows**: Confirm the task shows Ready/Disabled in Task Scheduler and no `ohm.exe` process for this home is still running.
3. **Copy the database with its `-wal` and `-shm` files** (this path makes no automatic backup):
   - **Linux / macOS** (replace `~/.ohm` with your `<Ohm home>`):
     ```sh
     mkdir -m 700 ~/ohm-backup && cp ~/.ohm/userdata/statev2.sqlite* ~/ohm-backup/
     ```
   - **Windows (PowerShell)** (replace `$HOME\.ohm` with your `<Ohm home>`):
     ```powershell
     New-Item -ItemType Directory "$HOME\ohm-backup" -ErrorAction Stop | Out-Null
     Copy-Item "$HOME\.ohm\userdata\statev2.sqlite*" "$HOME\ohm-backup\" -ErrorAction Stop
     ```
   Use a new backup directory name if `ohm-backup` already exists so you never overwrite an earlier backup or mix `-wal` files from different runs. Verify that the main database file and any `-wal` and `-shm` files beside it were copied.
4. **Run the update in a fresh terminal outside Ohm** (a fresh PowerShell window on Windows):
   - **Linux / macOS**:
     ```sh
     ohm update --yes --base-dir ~/.ohm
     ```
   - **Windows (PowerShell)**:
     ```powershell
     ohm update --yes --base-dir "$HOME\.ohm"
     ```
   Replace `~/.ohm` / `$HOME\.ohm` with your `<Ohm home>` so an outside shell's `OHM_HOME` cannot redirect the update. To install an exact release, run `ohm update <version> --yes --base-dir <Ohm home>`.
5. **Check and repair the service**: With the updated `ohm` CLI and the same `--base-dir`, check `ohm service status --base-dir <Ohm home>`. If the service is stopped, disabled, or missing (including on Windows after disabling the Task Scheduler task), run `ohm service install --base-dir <Ohm home>`.

## Recover V1 threads

First launch copies `state.sqlite` to `statev2.sqlite`. Later changes don't sync. Messages carry over, live sessions and checkpoints don't. Repeat key constraints on the next turn.

Ohm does not have a whole-thread export command. Before a major server update, stop the server and back up your `userdata` directory (`~/.ohm/userdata` by default, or `<base-dir>/userdata`).

If a migrated transcript is missing, inspect your backup read-only without pointing a server at it:

```sh
sqlite3 -readonly /path/to/recovery-copy/state.sqlite
```

```sql
-- List legacy threads
.headers on
.mode tabs
SELECT thread_id, title, updated_at
FROM projection_threads
ORDER BY updated_at DESC;

-- Print one transcript
SELECT role, text, created_at
FROM projection_thread_messages
WHERE thread_id = '<thread-id>'
  AND role IN ('user', 'assistant')
ORDER BY created_at, message_id;
```
