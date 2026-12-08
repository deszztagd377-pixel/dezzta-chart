## Superseding checkpoint — 29 November 2026, PR #15 head `7985e4d7ac0013073e2f56839c220365d8309431`

This entry supersedes earlier head/CI and Cloudflare inventory summaries below.

### Exact-head CI: 4/4 terminal SUCCESS
- [Automated Tests #46273966579](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46273966579) — SUCCESS.
- [CodeQL #46273966549](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46273966549) — SUCCESS.
- [OCI ARM64 #46273966498](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46273966498) — SUCCESS.
- [Full Git History Secret Audit #46273966540](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46273966540) — SUCCESS.
- Backend suite: 1,522 passed, 1 skipped, 6 warnings in 65.39s. The skipped general-suite invocation is the Redis TLS integration test because the isolated TLS fixture variables are scoped to a separate step. That separate step ran `python -m pytest -q tests/test_shared_guard_tls_integration.py` and reported **1 passed in 0.08s** using ephemeral Redis TLS+ACL, trusted and wrong CA material. It then verified TLS-only Redis AOF/ACL persistence over a container restart. This is CI fixture evidence, not owner-host acceptance.
- Container smoke checks also verified backend health, persistent Redis ACL/AOF across restart, fail-closed outage behavior, reconnection, non-root runtime, mounted-volume ownership, SQLite integrity/restart persistence, and HTTP rate limiting.

### Cloudflare read-only audit — clarify relay versus application WSS
- Account inventory: 0 DNS zones; 0 named Cloudflare Tunnels; one deployed Worker script named `dezzta-chart-runner-relay`.
- Worker is on Workers.dev subdomain `deszztagd377`; script subdomain enabled, previews disabled; version 4 deployed at 100%; compatibility date `2026-11-26`.
- Worker behavior is runner-only: `GET /health` returns standby; `POST /trigger` checks configured secret material and dispatches runner repository `.github/workflows/preflight.yml` using its GitHub token binding. It is **not** the market-data WebSocket service, does not proxy FastAPI, and does not provide public WSS for the chart.
- Cloudflare Worker schedule inventory is empty. The script has no scheduled handler. All five runner-repository workflows were inspected; none declares a GitHub Actions `schedule:` trigger. This confirms the cancelled 10-minute interval is absent from the inspected Worker and runner workflow configuration. Do not reactivate it.
- Relay observability: enabled, 100% head sampling, invocation logs enabled but persistence disabled, traces disabled, query-string redaction disabled. Never place credentials in URL query strings; keep credentials in headers/bindings and avoid logging sensitive request material.
- No Cloudflare resources were created or modified. The only existing Worker is the runner relay, not an application deployment.

### Governance and remaining acceptance
- PR #15 remains OPEN/unmerged; base remains PR #13 head `ab91f08d3a2c35bf6bafa909ad0a4aaa2c9ac388`. No merge/rebase/force-push/retarget.
- Canonical OHLCV ticket binding is implemented and CI-validated.
- Owner-side production acceptance still requires public WSS through an owner-configured Cloudflare DNS/Tunnel/origin, real Firebase signed-token + entitlement E2E, owner-host Redis TLS/ACL/secret lifecycle, SQLite backup/restore on target persistent storage, browser/Android WebView lifecycle, and owner-environment load/retention/quota/alert/incident evidence.
- Stage 1 remains 30/40 provisional (75%); Gate 10 remains 0/10 and closed; Stage 2 unauthorized. `WEBSOCKET_CONSUMER_ACK_ENABLED=false`. Indicator feature development remains out of scope. ZERO COST. No production deployment claimed. Target 24 December 2026.

---

## Current exact-head validation — 29 November 2026 (supersedes earlier Batch 129 SHA entries)

- Reviewed PR #15 head: `aa6b06aa08ab3317d6193316c486b13aebc1467d`; PR remains OPEN/unmerged and mergeable. Base remains PR #13 head `ab91f08d3a2c35bf6bafa909ad0a4aaa2c9ac388`.
- Exact-head CI: **4/4 terminal SUCCESS** — Automated Tests [#46272771656](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46272771656), CodeQL [#46272771639](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46272771639), OCI ARM64 [#46272771714](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46272771714), Full Git History Secret Audit [#46272771721](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46272771721).
- Automated backend suite: **1,522 passed, 1 skipped, 6 warnings in 54.68s**. The one skip is `tests/test_shared_guard_tls_integration.py::test_real_redis_tls_ca_hostname_acl_and_shared_guard_operations` in the general backend-suite invocation because that invocation does not receive the dedicated TLS fixture variables. The workflow separately starts an ephemeral Redis TLS+ACL fixture, runs that exact integration test with `REDIS_TLS_TEST_URL`, CA and wrong-CA paths, then verifies TLS-only Redis AOF persistence across container restart. Do not misstate this as the test never running; do not treat the ephemeral CI fixture as owner-host production acceptance.
- Canonical ticket binding implementation remains as described below and is CI-validated on this exact head.
- Owner-side production acceptance remains open: public WSS through the owner's Cloudflare DNS/Tunnel, real Firebase signed-ticket/entitlement E2E, owner-host Redis TLS/ACL/secret lifecycle, SQLite backup/restore on target persistent storage, browser/Android WebView lifecycle, and owner-environment load/retention/quota/alert/incident evidence.
- Synthetic Cloudflare Worker/DO and Tunnel Compose checks are CI evidence only. No Cloudflare zone, named Tunnel, DNS record, public WSS hostname or production deployment is claimed or created.
- Stage 1 remains 30/40 provisional (75%); Gate 10 remains 0/10 and closed; Stage 2 remains unauthorized. `WEBSOCKET_CONSUMER_ACK_ENABLED=false`. Indicator feature development remains out of scope. ZERO COST. No merge/rebase/force-push/retarget; PR #13 and #15 remain open/unmerged. The 10-minute interval automation remains cancelled.

# Batch 129 — Canonical OHLCV WebSocket Ticket Binding

Date: 29 November 2026  
Application source/test SHA (latest reviewed): `aa6b06aa08ab3317d6193316c486b13aebc1467d`  
Branch: `work/batch129-canonical-series-ticket-binding`  
Stacked PR: [#15](https://github.com/deszztagd377-pixel/dezzta-chart/pull/15)  
Base: PR #13 head `work/batch95-websocket-ack-protocol` at `ab91f08d3a2c35bf6bafa909ad0a4aaa2c9ac388`

## 1. Scope

Close the source-level gap where a short-lived WebSocket ticket was bound to account subject, purpose, and exact Origin, but not to the canonical OHLCV series for which it was requested.

The ticket identity now covers:
- provider and dataset;
- publisher ID and provider instrument ID;
- series type;
- raw symbol;
- timeframe;
- bucket policy;
- calendar ID and calendar version;
- canonical instrument UUID.

## 2. Implemented changes

### Backend identity contract
Added `backend/app/ohlcv_ticket_identity.py` with strict shape and value validation. The canonical identity is normalized before it enters a ticket store or is compared with a WebSocket message.

### Redis and in-memory stores
- Redis ticket payloads retain the normalized canonical identity.
- In-memory ticket records retain the same identity.
- Both stores compare the expected identity on consume, in addition to single-use semantics, expiry, subject, purpose, and exact Origin.
- A mismatch consumes/rejects the single-use ticket; it cannot subsequently be replayed for a different series.

### Ticket issuance and authorization
- Production ticket issuance requires a canonical series payload and canonical instrument UUID.
- Before a bound ticket is issued, backend verifies provider mapping, raw-symbol/canonical-ID correspondence, active canonical instrument, calendar identity, and account entitlement.
- Unentitled or mismapped series are denied before ticket creation.
- Legacy identity-less ticket requests remain available only outside production for existing development/test fixtures. Production does not accept identity-less tickets.

### Browser and WebSocket protocol
- Frontend ticket request carries the exact series identity and canonical instrument UUID.
- Initial WebSocket authentication carries the same identity.
- Backend compares the ticket binding with the subsequent subscription identity.
- Renewal carries the same identity; backend rejects a changed identity before accepting renewal.
- Malformed identity messages receive a client-policy close rather than a retryable service-unavailable close.

## 3. Test coverage

Added/updated coverage for:
- Redis ticket cannot be consumed against another canonical series.
- In-memory ticket cannot be consumed against another canonical series.
- Unentitled canonical series cannot obtain a bound ticket.
- A ticket for series A cannot authenticate series B.
- A renewal ticket for series B cannot renew a connection bound to series A.
- Frontend ticket request includes canonical identity.
- Initial auth and renewal frames include the same canonical identity.
- Supervisor passes identity through initial ticket issuance and renewal.

## 4. Exact-head CI evidence

All four required workflows reached terminal SUCCESS on the earlier source/test SHA `4eb6b240f315e98b95e3c4b8a77295b3da892122`. The latest exact-head validation is recorded in the addendum at the top of this dossier:

| Workflow | Run | Result |
|---|---:|---|
| Automated Tests | [46271431008](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46271431008) | SUCCESS |
| CodeQL Security Analysis | [46271430992](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46271430992) | SUCCESS |
| OCI ARM64 Image Readiness | [46271430989](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46271430989) | SUCCESS |
| Full Git History Secret Audit | [46271430996](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46271430996) | SUCCESS |

Automated Tests details:
- Backend: **1,522 passed, 1 skipped, 6 warnings** in 68.63 seconds.
- The skip is the isolated Redis TLS integration test because `REDIS_TEST_URL` is not configured for that specific integration test. The CI workflow separately validates a Redis TLS fixture and its CA/hostname enforcement.
- Frontend unit tests and build completed successfully.
- Synthetic Cloudflare Worker/DO tests and Tunnel Compose validation completed successfully.
- Backend container build, smoke test, image scan, persistent-volume checks, Redis ACL/AOF checks, SQLite integrity/restart checks, and fail-closed outage checks completed successfully.
- These are repository/CI proofs. They are not proof of owner-host production deployment or a public WSS endpoint.

## 5. Scope and security controls

- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` remains unchanged.
- No indicator feature implementation was started.
- No production Cloudflare zone, Tunnel, DNS, or public WSS resource was created.
- No Vercel preview/test deployment was requested or used as validation.
- No paid service was used.
- PR #13 remains OPEN/unmerged. PR #15 is a separate stacked PR based on PR #13's head branch.
- No change was made to `main` or `phase-2/market-data-foundation`; no merge, rebase, force-push, or retarget was performed.

## 6. Stage acceptance boundary

Canonical-series ticket binding is now implemented and exact-head CI validated. It does **not** by itself mean all WebSocket production acceptance is complete.

Stage 1 remains **30/40 provisional (75%)**. Gate 10 remains **0/10 and closed**. Stage 2 is not authorized.

Remaining owner-side evidence includes public Cloudflare WSS, real Firebase signed-ticket/entitlement E2E, owner-host Redis TLS/ACL and SQLite backup/restore, browser/Android WebView lifecycle, and owner-environment load/retention/quota/alert/incident evidence.

Target remains 24 December 2026; 25 calendar days remained on 29 November 2026.
