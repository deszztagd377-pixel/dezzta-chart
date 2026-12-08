# 268.07 — Production Ingress Exposure Flags

**GREEN — repository configuration verified; no deployment.**

File: `cloudflare/production-ingress/wrangler.jsonc`.

- `workers_dev: false`
- `preview_urls: false`
- `observability.enabled: false`

These settings prevent the configuration from intentionally exposing a workers.dev route or preview URL and keep Worker observability disabled. They do not prove dashboard state or any existing deployment state. A later deployment must re-check the live resource settings.
