# Batch 199 — CI identity reconciliation, Trivy report inspection, and WebSocket lifecycle review

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR: #19 (OPEN / DRAFT / UNMERGED)
Deadline: 24 December 2026 — 21 calendar days remain.

## Executive result

This cycle completed five distinct evidence lanes. It did not activate a deployment, provider, paid service, Cloudflare resource, billing setting, secret, or production endpoint.

- CI run 47112533427 is terminal SUCCESS and its job reports 48 steps completed. The run is **not accepted as exact-current-PR-head proof**: the run's `head_commit.id` is `7255d32431598a835c840136b9b1f295e39c8607`, while the current PR #19 head reported by the PR API is `b1180dff8e65097276aa1d2cdc1387b5d6b5e14e`. The run payload also lists PR #19 with a current head object at the latter SHA, which does not override the distinct workflow `head_commit.id`. This discrepancy must be reconciled with a run whose tested SHA exactly equals the PR head.
- Trivy report artifact was downloaded and parsed. It targets `dezzta-chart-backend:ci`, Alpine 3.24.4, image digest `sha256:cac2f4e9142055df009949506960ecdd7d180473e494bcb20f98fb2027b6d7c6`. Both returned result groups (Alpine OS packages and Python packages) contain zero vulnerability records. The JSON is 145,184 bytes; SHA-256 `3166532940191e7c1cb06852273652a325e165a0de5529da38f72255fd496ac6`.
- This Trivy result means zero vulnerabilities were reported in those two scanned result groups under this scan configuration. It is not proof of zero misconfiguration, malware, secrets, runtime exposure, application logic risk, or vulnerabilities outside the scanned image/report scope.
- Source inspection confirms the backend has substantial WebSocket authentication, per-series authorization, lease handling, replay/ACK, and disconnect cleanup. It also confirms production readiness is deliberately false when neither a source publisher nor replica runtime is injected. No reachable production origin or real market-data provider was proven.
- Scanner Pair remains a bounded mathematical comparison foundation only; it has no live order-book/depth source and must not predict price direction.

## Lane 1 — CI identity and step audit

Workflow run:
- Run ID: `47112533427`
- GitHub run number returned by API: `3114`
- Workflow: `DEZZTA CHART - Automated Tests`
- Event: `push`
- Run conclusion: `success`
- Job: `Test and Build`, terminal `success`, 48 reported steps.

Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47112533427

The earlier Batch 198 note called this run “#3120 / 46 steps”. The current authoritative run API response identifies run number 3114 and the latest job endpoint returns 48 steps. This addendum supersedes those two earlier labels. Do not use the stale run number or 46-step count.

Exact-head reconciliation:
- Workflow's tested commit: `7255d32431598a835c840136b9b1f295e39c8607`.
- Current PR head: `b1180dff8e65097276aa1d2cdc1387b5d6b5e14e`.
- Exact equality: NO.

Therefore the run is a valid successful run for its own commit, but not accepted as proof that the current PR head has passed. Trigger or locate a completed run where `head_commit.id` exactly equals the current PR head before marking exact-head CI green.

## Lane 2 — Trivy artifact content

Artifact:
- Name: `container-vulnerability-reports`
- Artifact ID: `15724245535`
- ZIP: `trivy-report-run3120.zip` (artifact label inherited from download request; authoritative ID is 15724245535)
- JSON member: `trivy-current.json`
- JSON length: 145,184 bytes
- JSON SHA-256: `3166532940191e7c1cb06852273652a325e165a0de5529da38f72255fd496ac6`

Image metadata:
- Reference: `dezzta-chart-backend:ci`
- OS: Alpine 3.24.4
- Image ID / digest: `sha256:cac2f4e9142055df009949506960ecdd7d180473e494bcb20f98fb2027b6d7c6`
- Image size: 589,576,704 bytes.

Parsed vulnerability groups:
- Alpine OS result: 0 vulnerability records.
- Python package result: 0 vulnerability records.

Interpretation: clean for the report's returned vulnerability records only. Do not generalize this into a global security clearance. Keep the raw report artifact as auditable evidence and repeat the scan when the image changes or the vulnerability database is refreshed.

## Lane 3 — WebSocket lifecycle and authorization source review

Files inspected:
- `backend/app/main.py` around authenticated ticket issuance, readiness, snapshot route and `/ws/market-data`.
- Current source branch: `work/batch144-fresh-trivy-container-gate`.

Positive controls confirmed in source:
1. Production ticket issuance requires an Origin; non-allowlisted Origin is rejected.
2. Ticket issuance is tied to a verified principal and optionally a normalized canonical series identity.
3. Per-series access checks resolve the provider mapping, raw symbol, canonical instrument, active state, session calendar identity and account entitlement.
4. The WebSocket route validates Origin before accepting, reserves a shared connection lease when configured, authenticates with a short-lived ticket, then separately validates every subscription.
5. Second-based intervals are rejected unless the explicit backend feature flag and allowlist permit them.
6. ACK mode requires the shared Redis security client; it uses a consumer lease and fencing token before durable receipt commits.
7. The event loop rechecks connection leases, ACK lease and authorization on monotonic deadlines. Ticket-auth sessions require renewal; stale or revoked authorization closes the socket.
8. Queue overflow closes with a reconnect/resnapshot instruction. Snapshot/replay uses durable cursor boundaries.
9. Nested cleanup unsubscribes the stream, attempts ACK lease release, attempts offline provider-demand lease release, and outer cleanup attempts shared connection lease release. TTL expiry is the fallback if explicit ACK lease release is not confirmed.

Readiness boundary confirmed:
- `/ready` returns not-ready when no replica runtime or source publisher runtime is configured.
- A source runtime is ready only when publisher state is running and the provider reports connected.
- A gateway runtime is ready only when the replica worker reports running.
- With neither runtime injected, the service reports `production_market_data_runtime_not_configured`.

Remaining acceptance evidence:
- No live public WSS hostname and reachable owner-controlled origin were demonstrated in this audit.
- No real Cloudflare edge-to-origin Upgrade handshake was demonstrated.
- No real licensed market-data provider was connected; the app's current provider is optional and must be explicitly configured.
- No physical Android WebView lifecycle run (background, offline, network handover, foreground recovery and ticket renewal) was executed.
- No real production Redis TLS/ACL, multi-process lease/replay continuity, soak/load or recovery run was performed against owner infrastructure.

Conclusion: source controls are materially developed, but production WebSocket is **NOT ACCEPTED**. A production cable is not complete merely because the route and synthetic tests exist.

## Lane 4 — zero-cost and deployment boundary

No billing, plan, usage-model, payment method, Cloudflare resource, secret, domain, Tunnel, Durable Object, provider, or deployment setting was changed.

Keep these hard controls:
- No Workers Paid, paid trial, paid add-on, paid storage/queue, paid database, or paid data provider.
- No Vercel preview/test deployment just to obtain a green status.
- Do not write an assumed `free` usage-model value; `standard` is not by itself proof of a paid subscription or a free account.
- Billing API read access previously returned 403; account-wide zero-cost certification remains unproven from API evidence.
- Free plans are quota-bounded; never claim unlimited lifetime capacity. Before any activation, quantify requests, bandwidth, CPU, storage, egress, retention and provider licensing.

A true zero-cost claim requires proof for every billable dependency and owner account. Current evidence is insufficient to certify the complete production topology as permanently zero-cost.

## Lane 5 — Scanner Pair and scope control

Reviewed:
- `src/services/scannerPairMath.ts`
- `src/services/scannerPairMath.test.ts`

The function calculates close-to-close return percentage and relative difference versus a selected base instrument. It rejects malformed/duplicate canonical IDs, invalid symbols/prices/timestamps, stale bars and excessive timestamp skew, then sorts deterministically.

No live quote, order-book, depth, spread, liquidity or execution feed is wired by these files. A large resting order is not proof of executed demand or future movement; it can be cancelled or repriced. Future scanner output must show source, timestamp, spread and visible depth as descriptive snapshots, not a directional guarantee or trading signal.

No indicator development, scanner UI integration, live scanner activation, or paid dependency was introduced.

## Stage and deadline governance

- Stage 1: 30/40 provisional; no score increase in this cycle.
- Gate 10: 0/10 locked.
- Stage 2–6: locked pending Stage 1 40/40 and explicit authorization.
- Production WebSocket: not accepted.
- Account-wide lifetime zero-cost: not certified.
- Final APK: Stage 6 only; target build path must remain Android-phone-only and be validated in Stage 6.
- PR #19: OPEN / DRAFT / UNMERGED. No merge or deployment was authorized.
- Calendar: 21 days remain from 3 December to 24 December 2026.

## Next engineering actions (ordered, parallelizable where independent)

1. Obtain an exact-current-head terminal CI run; verify the run's `head_commit.id` against PR #19's current `head.sha`.
2. Complete route-level lifecycle tests for disconnects at each early-return boundary, including shared connection reservation before authentication and ACK/demand lease cleanup.
3. Prove the owner-controlled origin and Cloudflare WSS route with read-only configuration inspection first; do not create billable infrastructure as a shortcut.
4. Prove production provider terms and cost at zero before wiring any live feed. If no permanent free licensed source exists, keep market-data production disabled rather than silently substituting synthetic data.
5. Perform Android WebView E2E only after a reachable, zero-cost origin exists; test app foreground/background, offline/online, network handover, reconnect, renewal and resnapshot.
6. Reconcile billing evidence through an authoritative account-level source before any production activation.
7. Only after WebSocket acceptance evidence is complete, perform Gate 10 validation; Stage 2 remains locked until Stage 1 reaches 40/40 and owner authorization is explicit.

## Final decision

This cycle improves the evidence quality and closes the Trivy-report-content question for the scanned image. It also corrects the stale CI run number/step count and identifies that the successful run does not match the current PR head SHA. Production WebSocket, account-wide zero-cost certification, Gate 10 and Stage 1 completion remain open. No status is upgraded without the corresponding real evidence.
