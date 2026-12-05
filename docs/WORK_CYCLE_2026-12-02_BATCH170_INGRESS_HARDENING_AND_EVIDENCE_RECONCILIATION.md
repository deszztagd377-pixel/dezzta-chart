# Batch 170 — production-ingress hardening and five-lane evidence reconciliation

Date: 2 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN, DRAFT, UNMERGED  
Current code head before this document: `a398b7a82ab97add452b0051f01db2c351c0c75e`  
Deadline: 24 December 2026 — 22 calendar days remained on 2 December.

## 1. Executive result

This cycle advanced five distinct lanes: ingress input/origin hardening, isolated Node regression tests, GitHub branch/CI evidence integrity, Cloudflare zero-cost reconciliation, and Stage 1/WebSocket production acceptance.

Two source files were updated:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`

The ingress now rejects non-standard HTTPS origin ports, trailing-dot hostnames, request URLs longer than 2,048 characters, query values longer than 256 characters, empty query values, and control characters in allowed query values. The existing route/method allowlist, credential-query rejection, duplicate-query rejection, origin-loop block, header allowlist, manual redirect behavior, and bounded upstream error response remain in place.

Local verification on Node.js v22.16.0:
- `node --check` passed for the Worker and its committed test file.
- `node --test cloudflare/production-ingress/worker.node-test.mjs`: 9 tests passed, 0 failed.
- The tests cover route/method policy, WebSocket upgrade requirement, origin restrictions, loop prevention, header filtering, credential query rejection, handshake pass-through, bounded upstream error handling, and new URL/query bounds.

**CI boundary:** no GitHub Actions run was returned for the new code head `a398b7a...` for either `push` or `pull_request`. Therefore the new changes have local Node test evidence, not exact-head GitHub Actions evidence. Do not describe them as CI-accepted yet.

No Worker was deployed, no Cloudflare resource or billing setting was changed, no provider credential was added, and no Vercel deployment was made.

## 2. Lane A — production-ingress source hardening

Commit: `1617f664acd62a723629fa1da50862ae624ccda3`  
File: `cloudflare/production-ingress/worker.mjs`

Added:
1. Maximum incoming request URL length: 2,048 characters; excess returns HTTP 414.
2. Maximum allowed query value length: 256 characters.
3. Empty or control-character query values are rejected.
4. Configured upstream origin must use HTTPS on the standard port (implicit 443 or explicit 443).
5. Trailing-dot hostnames are rejected.

Why these controls:
- Bound attacker-controlled URL/query processing before upstream forwarding.
- Avoid accepting an unexpected HTTPS port in a production ingress configuration.
- Reduce ambiguous hostname handling.
- Keep the Worker fail-closed when origin configuration is absent or invalid.

The configured hostname is still a deployment-time trust boundary. Syntax checks cannot prove its DNS resolution, TLS certificate, ownership, reachability, authentication, or absence of DNS rebinding. Those require the actual owner-controlled origin and live acceptance.

## 3. Lane B — ingress regression verification

Commit: `a398b7a82ab97add452b0051f01db2c351c0c75e`  
File: `cloudflare/production-ingress/worker.node-test.mjs`

Local test evidence:
- Runtime: Node.js v22.16.0.
- Syntax checks: passed.
- Test result: 9/9 passed.

This is a local isolated test run using the committed Worker and test source. It is not Cloudflare edge execution and not a real WebSocket handshake to an owner origin.

## 4. Lane C — PR and CI evidence integrity

Current PR metadata after the source commits:
- PR #19: OPEN, DRAFT, UNMERGED.
- Branch: `work/batch144-fresh-trivy-container-gate`.
- Head: `a398b7a82ab97add452b0051f01db2c351c0c75e`.
- Base: `work/batch134-websocket-evidence-reconciliation`, base SHA `8ed2ad904e9f09530cb885ab2951e9722acd84e9`.
- Compare: 12 commits ahead, 0 behind.
- GitHub PR metadata currently reports `mergeable=false`; do not merge or change the base as part of this batch.

Previously accepted repository CI:
- Run #46900579272: terminal SUCCESS.
- Tested commit: `6e4bd3a7190c26f653a282141322ffdc5cd9b0a1`.
- Job `Test and Build`, ID `143531819256`.
- All 40 substantive steps completed successfully.
- Trivy artifact: `container-vulnerability-reports`, artifact ID `15614379528`, SHA-256 `ab09ab706c0aaf6d63fd7640e0f49fa0414c7a7725ff195a8cb97df131a50dcd`.
- The retained report identifies `dezzta-chart-backend:ci` on Alpine 3.24.4 and reports zero HIGH/CRITICAL OS/library findings under the workflow's configured filter.

That run predates the Batch 170 ingress changes. Current-head workflow lookup returned no runs for either `push` or `pull_request`. The earlier CI result must not be attributed to the current head.

## 5. Lane D — Cloudflare cost and deployment reconciliation

### Owner-provided dashboard text in this project conversation

The owner supplied the following dashboard values:
- Billing > Subscriptions: Product `Compute`, Subscription `Workers Free`, Status `Active`.
- Payment method: `No payment method on file`.
- Billing > Invoices: `No invoices`.
- Billing > Billable Usage: Spectrum, `No data`.
- Billing > Spend limits: `Not found`.

These are evidence of what the dashboard displayed when inspected. Spectrum `No data` is not proof that all Cloudflare products have zero usage. No invoices shown is not a permanent guarantee against future or other-product charges.

### Independent API inventory

The connected Cloudflare API inventory still returns exactly two Workers:
- `dezzta-chart-runner-relay`
- `dezzta-chart-wss-lifetime-probe`

Both report `usage_model: standard`. This conflicts with the dashboard's Workers Free subscription row. The Billing API remains unavailable to the connector due authorization scope restrictions. Do not change the usage model, plan, payment method, spend limit, or deploy a Worker to try to resolve the conflict.

**Decision:** Workers Free is shown Active in the owner's dashboard text, with no payment method and no invoices shown. Whole-account and all-product lifetime zero-cost status is not certified while the `standard` usage-model/API discrepancy and incomplete Billing API access remain unresolved.

No Cloudflare write or deployment was made in this batch.

## 6. Lane E — real WebSocket production acceptance and provider boundary

The source-level ingress contract is improved, but it is not a production WSS service by itself.

Still absent:
1. Owner-controlled public HTTPS origin with valid TLS and reachable backend.
2. Real Firebase token issuer/audience/signature/expiry/revocation and entitlement denial tests.
3. Owner-host Redis TLS/ACL/private binding, persistence, and recovery.
4. Real public Cloudflare edge-to-origin WebSocket handshake and outage/reconnect tests.
5. Physical Android app E2E through background/foreground, process recreation, network handover, offline recovery, and token renewal.
6. A real market-data source with permanent no-cost terms, instrument compatibility, and display/redistribution rights.

The deployed `dezzta-chart-wss-lifetime-probe` remains synthetic-only. It must not be presented as a market-data feed. The source tree contains a production-ingress Worker implementation, but no deployed `dezzta-chart-production-ingress` Worker or accepted public WSS endpoint is evidenced.

Cloudflare's current official documentation confirms:
- Workers Free limits include 100,000 requests/day and 10 ms CPU per invocation; this is bounded capacity, not unlimited hosting: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare supports proxied WebSockets on all plans, but idle connections can be closed and the application must handle heartbeat/reconnect: https://developers.cloudflare.com/network/websockets/
- Durable Object WebSocket hibernation requires the Durable Object server-side Hibernation API; outgoing WebSockets do not hibernate: https://developers.cloudflare.com/durable-objects/best-practices/websockets/

No Durable Object namespace or public production ingress was found in the recorded account inventory. Do not add Durable Objects or other resources until the exact free quota, billing behavior, and need are reconciled.

## 7. Stage 1 and Gate 10 — unchanged

Authoritative Stage 1 score remains **30/40 provisional**. Batch 170 awards no Stage 1 points because the new ingress checks are repository-level tests, not owner-environment evidence.

Outstanding owner-environment criteria:
- 8 — owner-host secret injection, permissions, runtime exposure, rotation.
- 20 — real Firebase sign-in, expiry/revocation, entitlement denial, ticket exchange, browser/Android reconnect.
- 25 — owner-host Redis TLS, ACL, private binding, persistence, recovery.
- 30 — restore actual application DB to fresh destination and verify records.
- 31 — encrypted off-host backup, separate key custody, successful key recovery restore.
- 34 — owner-host persistent volume, restart durability, disk pressure, recovery.
- 35 — backend runtime on existing owner hardware with health and secret-injection evidence.
- 36 — authenticated public HTTPS/WSS through owner ingress with browser and physical Android E2E.
- 38 — durable metrics, retention, dashboard, independent alert, recovery evidence.
- 39 — delivered alert, acknowledgement, escalation, incident-recovery drill.

Gate 10 remains 0/10 and locked. Stages 2–6 remain locked. Final APK remains Stage 6 only.

## 8. Five-lane next actions

1. **Ingress:** preserve the new bounded request/origin contract; do not deploy until a real origin and rollback plan exist.
2. **Test/CI:** obtain an exact-head GitHub Actions run for `a398b7a...`; until then, retain local 9/9 as local evidence only.
3. **Cloudflare billing:** reconcile account/per-Worker usage model `standard` with the Workers Free dashboard row using read-only dashboard details or Cloudflare support; no mutations.
4. **Provider:** keep live ingestion disabled until a compatible perpetual no-cost source and rights are documented.
5. **Owner acceptance:** prepare evidence capture for the ten remaining criteria; repository CI cannot manufacture owner-host or physical-device proof.

## 9. Governance

- PR #19 stays draft and unmerged.
- No production deployment.
- No paid plan, trial, payment method, domain, Tunnel, Durable Object, or external provider activation.
- No Vercel deployment.
- No indicator development.
- No Scanner Pair implementation.
- No APK release; final APK remains Stage 6 only.
- No background work or 10-minute automation is running.

Batch 170 improves the ingress contract and its local regression evidence. It does not certify production WebSocket 100%, Stage 1 40/40, Gate 10, or account-wide zero cost.
