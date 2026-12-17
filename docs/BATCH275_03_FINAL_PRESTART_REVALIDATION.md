# Batch 275-03 — Final pre-start revalidation

Source: `backend/app/main.py`, nested `refresh_production_start_permission()` inside `reconcile_provider_lifecycle`.

Behavior:
1. In non-production, retain the existing process-local behavior.
2. In production, read the shared Server Master state only while the desired state is ON.
3. Require `enabled is True` and `scope == "shared"`.
4. If the read raises, the state is malformed, or the scope is not shared, set the local decision to OFF.
5. Recheck after provider ownership acquisition and immediately before each provider.start() path, including the retry-after-unconfirmed-stop path.

The extra read is on provider-start reconciliation, not on each market tick or each client WebSocket frame. It adds no dependency, endpoint, table, Cloudflare resource, or external service.
