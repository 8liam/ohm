# Maintenance, power, and diagnostics

Control how aggressively Ohm runs background checks, keep your computer awake while agents work, inspect server health, and analyze local trace files.

## Background activity and power

Configure under **Settings → Maintenance** (per environment):

- **Background activity**: Choose **Balanced**, **Performance**, or **Battery saver**—or expand **Advanced** to customize pausing on host lock / low-power / battery, **Git fetch interval**, and provider health check intervals.
- **Keep awake while agents work**: Prevents the host OS from sleeping while an agent turn or background agent is running, or while a pull request watch waits on running checks to resume its thread.
- **Keep the screen on too** (desktop app): Enable **Settings → Labs → Keep screen on while agents work** to stop the display sleeping or locking from inactivity while agents on this computer work. It doesn't use `caffeinate`, so it also works on Macs that block it.
- **Continue threads after restarts**: Automatically resumes supported active threads after an update, crash, or reboot ([details](./updating.md#continue-threads-after-restarts)).
- **Provider update checks**: Enables checking for newer provider CLIs and updated model catalogs.
- **Artifacts and logs / Delete now**: Manage disk cleanup ([Storage cleanup](./project-settings.md#storage-cleanup)) and database compaction ([Reclaim database space](./background-service.md#reclaim-database-space)).

## Diagnostics view

Open **Settings → Maintenance → Diagnostics** (select an environment) to inspect:

- Live server logs and recent failures
- Trace spans and CPU/memory resource history
- Running child processes (with controls to signal or stop them)

## Inspect local trace files (`ohm trace`)

Summarize latency, rates, interrupts, and failures from the server's rotated trace files directly from the host terminal:

```sh
ohm trace summary                    # Top 25 busiest spans
ohm trace summary --since 30m        # Spans ended in the last 30 minutes
ohm trace summary --since 2h --limit 50
```

Pass `--base-dir <path>` (or set `OHM_HOME`) for a non-default data directory.
