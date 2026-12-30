# Running Ohm in the background

## Manage the service

Install the `ohm` CLI first ([Install Ohm](./install.md)), then run these commands on the host machine:

| Task                                    | Command                                                     |
| --------------------------------------- | ----------------------------------------------------------- |
| Install and start (or repair)           | `ohm service install`                                       |
| Check status and log path               | `ohm service status`                                        |
| Update to a newer release               | `ohm update`                                                |
| Restart                                 | `ohm service restart`                                       |
| Stop and remove from startup            | `ohm service uninstall`                                     |
| Remove service, launcher, and downloads | `ohm uninstall` (keeps `~/.ohm/userdata` and `service.env`) |

- Pairing codes are never written to logs. Create one on the host with `ohm auth pairing create`.
- `ohm update` asks before restarting (pass `--yes` in scripts). Pin a version with `ohm update 0.0.42`, switch tracks with `--channel nightly`, or downgrade with `--allow-downgrade`.

## Use the desktop app on the same computer

Only one server can use an Ohm home at a time. If the service is already running when you open the desktop app, choose **Turn off and open**. This turns off **Settings → Environments → Local environment** and leaves the service running.

If your projects don't appear, run `ohm pair` and add the link in **Settings → Environments**. To go back to the app's own server, run `ohm service uninstall`, then turn **Local environment** back on.

## Local network access

New services bind to localhost only. Set `T3CODE_LAN=true` in `service.env` to listen on LAN addresses, then run `ohm service restart`. Anyone on that network can reach the port (gated by pairing). `T3CODE_HOST` overrides `T3CODE_LAN`.

## Configure the service environment

Add `KEY=VALUE` entries to `service.env` in your Ohm home directory (`~/.ohm/service.env` by default). Values are literal (quote spaces or `#`; no shell expansion) and survive installs and updates.

```dotenv
OHM_PORT=3773
T3CODE_HOST=127.0.0.1
```

- `PATH`, `OHM_HOME`, `T3_BOOT_SERVICE_UNIT`, and `T3_SERVICE_LAUNCHER_CONTEXT` cannot be overridden here.
- Run `ohm service restart` after editing (and `chmod 600 ~/.ohm/service.env` if it holds secrets).

If an agent is missing, set **Settings → Providers → Command** to its absolute path on the host. After restarting, check `ohm service status` and refresh the provider.

## Keep running after logout

- Linux needs systemd user services and lingering. For memory pressure run `ohm service protect` as your user, review the changes before granting sudo, then restart the service. Reverse with `ohm service protect --undo`.
- On macOS and Windows stay logged in and lock the screen. On macOS, if protected folders fail, grant Full Disk Access to the `ohm` path in `~/Library/LaunchAgents/dev.ohm.app.service.plist`.

## Troubleshooting

Run `ohm service status` on the host to see the log path and health checks:

| Status                                 | Fix                                                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `linger-disabled`                      | Run `sudo loginctl enable-linger "$(id -un)"` (or `ssh -t your-server '...'`), then retry setup as your normal user. Never run Ohm as root. |
| `linger-unavailable`                   | Check `loginctl show-user "$(id -un)" --property=Linger` and verify `systemd-logind`.                                                       |
| `user-manager-unavailable`             | Run `systemctl --user status` in a login session to verify systemd user support.                                                            |
| `service-disabled` / `service-stopped` | Check the log and `systemctl --user status t3code.service`, then run `ohm service install`.                                                 |
| `restart-pending`                      | Run `ohm service restart` to switch to the newly installed version.                                                                         |

## Reclaim database space

**Settings → Labs → Delete old tool calls** permanently removes older tool details and reasoning above 1 GiB, including inactive subagent output after two days and ordinary thread output after 30. Compaction can shorten older calls after two days. Messages remain. Turn this off on each host to stop deletion. Lost details stay lost and long outputs can still be truncated.

Space returns gradually. **Settings → Maintenance → Reclaim** forces compaction and **stops running agents**. Older databases need this once before they shrink automatically.

For manually started servers (or CLI use), stop any hand-started server or desktop app and run:

```sh
ohm doctor          # Interactive repair (auto-stops/restarts a background service)
ohm doctor --dry-run
ohm doctor --fix    # Non-interactive recommended repairs
```

- Needs free disk space of ~2× active data size (in `TMPDIR`/`/var/tmp` and beside the database). Large databases can take over an hour.
- `ohm doctor` optionally offers to remove the legacy pre-0.1.0 `state.sqlite` backup only when all active projects and threads exist in the current database (`--fix` never deletes it automatically).
