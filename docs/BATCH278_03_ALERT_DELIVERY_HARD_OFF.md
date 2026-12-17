# Batch 278 — alert storage and delivery hard OFF

Status: GREEN — production Tunnel Compose overrides added.

The backend service in `cloudflare/tunnel/compose.yaml` now explicitly sets:
- `ALERT_DEVICE_STORE_ENABLED: "false"`
- `ALERT_DELIVERY_WORKER_ENABLED: "false"`

These explicit Compose environment values override matching values loaded through the backend `.env` file. This keeps device-token persistence and the delivery worker disabled in this deployment recipe.

This is a deployment-configuration safeguard. It does not establish account-wide billing status, and it does not prove that every external Firebase project setting is disabled.

No alert delivery service was activated.
