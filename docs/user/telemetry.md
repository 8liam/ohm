# Product usage data and diagnostics

Enclave collects no product usage data. It sends no crash reports, no agent feedback and no traces off your machine. See [Data egress](./data-egress.md) for every host Enclave can contact and the setting that controls it.

## Local diagnostics

Logs and trace spans stay on the machine that runs the server. Read them in **Settings → Maintenance → Diagnostics** or with `t3 trace`. See [Diagnostics](./diagnostics.md).

## Agent activity for mobile notifications

**Settings → Sharing & access → Publish agent activity** sends project and thread titles, model names and turn status to the T3 Connect relay for [mobile notifications and live activities](./mobile-notifications.md). Turn it off on the host if you don't want it.
