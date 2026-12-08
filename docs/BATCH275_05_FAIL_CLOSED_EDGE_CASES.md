# Batch 275-05 — Fail-closed edge cases

| Condition | Required behavior |
|---|---|
| Shared state says OFF | Do not start upstream |
| Shared state is malformed | Treat as OFF |
| Shared state read times out or raises | Treat as OFF |
| State scope is process-local in production | Treat as OFF |
| Redis owner claim is held elsewhere | Do not start a second provider |
| Redis owner operation cannot be confirmed | Stop/fence local provider and retain fail-closed behavior |
| Provider stop is unconfirmed | Keep ownership claim; do not report global stop as confirmed |
| Owner turns ON after a prior OFF snapshot | Start may wait until the next control reconciliation; this is a safe delay, not authorization from stale ON |

The targeted new regression covers ON → OFF after the early recheck and after the ownership claim. Existing lifecycle tests cover OFF startup, shutdown retry, remote OFF socket drain, unconfirmed stop, and shared-control outage.
