# Batch 133 — 5 December 2026: WebSocket Production checkpoint and zero-cost ingress audit

## Scope and controls
- Stage 1 only. Do not start Stage 2, indicator development, Scanner Pair, APK packaging, signing, or final release.
- No merge, rebase, force-push, retarget, Vercel deployment, production deployment, Cloudflare resource creation, paid-plan activation, or billing-plan change.
- Keep `WEBSOCKET_CONSUMER_ACK_ENABLED=false` until the owner-controlled production acceptance evidence is complete.
- The WebSocket Server ON/OFF control is a separate control from the second-timeframe subscription control. This batch audits the production boundary; it does not conflate the two or activate either control.
- No background/10-minute automation is running or claimed.

## Current evidence inspected
1. Repository: `deszztagd377-pixel/dezzta-chart`.
2. Working branch: `work/batch95-websocket-ack-protocol`.
3. PR #13 remains OPEN, unmerged, and GitHub reports `mergeable=false`. Its base is `phase-2/market-data-foundation`; do not compare its ancestry to `main` as an integration decision.
4. The authoritative repository checkpoint available on the working branch is Batch 132 dated 2 December 2026. It records Stage 1 at 30/40 provisional, Gate 10 at 0/10 closed, and Stage 2 unauthorized.
5. Source inspection reconfirmed that the backend supports authenticated, origin-bound, canonical-series-bound WebSocket tickets; the browser client enforces HTTPS-to-WSS in production, validates sequence/digest, maintains heartbeat/reconnect lifecycle, and negotiates durable ACK only when the server advertises it.
6. The repository source/configuration does not constitute a live public production WSS endpoint or real provider feed. The current backend configuration defaults provider live/historical ingestion off; production acceptance still requires owner-host Firebase, Redis TLS/ACL, SQLite backup/restore, public ingress, browser/Android lifecycle, load/retention/quota evidence.
7. Read-only Cloudflare API inventory on 5 December found two existing Workers:
   - `dezzta-chart-runner-relay`
   - `dezzta-chart-wss-lifetime-probe`
   It found zero Durable Object namespaces and zero DNS zones. No resource was created or modified.
8. The owner-provided Cloudflare dashboard screenshot dated 5 December visibly shows Workers Free as Active, an Upgrade to Workers Paid offer at $5/month plus usage, and “No payment method on file”. No Upgrade action was taken. This is evidence of the displayed Workers product state only; it does not prove every Cloudflare product, account-level billing setting, or every Worker usage-model setting.
9. A read-only attempt to retrieve per-script usage-model settings through the Cloudflare API returned HTTP 415 (content-type requirement). Therefore per-script usage-model state remains unverified and is not represented as green.
10. Batch 132's documented synthetic Durable Object model estimates 207,360 SQLite row writes/day for one 1-second event stream plus one consumer at 10-second ACK and 20-second heartbeat defaults, exceeding the documented 100,000 rows/day Free allowance before other writes. This is a hard reason not to deploy that proof design as production durable ACK storage without redesign and a fresh quota budget.

## Workstream results
- Backend protocol/source audit: repository implementation present; production host acceptance remains open.
- Browser transport/lifecycle audit: source-level controls present; Android/WebView and real network-handover acceptance remain open.
- Cloudflare ingress audit: no owner DNS zone, no named Tunnel in the latest prior inventory, and no public chart WSS endpoint established.
- Zero-cost/billing audit: screenshot confirms Workers Free Active and no payment method displayed; all-product billing and per-script usage model are not fully verified. No upgrade or paid action occurred.
- CI/evidence audit: historical exact-head CI successes remain scoped to their recorded SHAs and workflow purposes. The current PR head did not return associated workflow runs/status checks through the queried endpoints; no new CI success is claimed by this documentation batch.
- Branch-integrity audit: PR #13 is still non-mergeable. No integration operation performed.

## Production acceptance blockers — remain open
- Public, stable WSS ingress and owner-controlled origin endpoint.
- Live provider source that is legally usable and compatible with the permanent-zero-cost constraint; synthetic candles are not production data.
- Real Firebase signed-ticket and entitlement end-to-end proof.
- Owner-host Redis TLS/ACL, lease/fencing, and restart/recovery proof.
- Owner-host SQLite backup/restore drill and durable receipt verification.
- Real browser/WebView and Android lifecycle, background/foreground, network-handover and reconnect acceptance.
- Production-like load, retention, quota, alerting and incident evidence.
- Exact current-head CI for the source/config/test commit after any future source change.
- Independent verification of WebSocket Server ON/OFF and second-timeframe ON/OFF semantics, including state isolation, race conditions, restart defaults, and quota impact.
- Per-script Cloudflare usage model and complete account billing/product state remain unverified.

## Quantitative budget notes
- Deadline: 24 December 2026. Date difference from 5 December is 19 calendar days.
- Stage 1: 30/40 provisional (75%); 10 acceptance items remain open. Do not infer that all 10 are WebSocket-only without the acceptance matrix mapping.
- Gate 10: 0/10 and closed. No validation is claimed.
- DO free allowance comparison: 207,360 / 100,000 = 2.0736x the documented daily row-write allowance; excess is 107,360 writes/day (107.36%). This is a model estimate, not measured live usage.
- No production deployment is justified while ingress, origin, provider, and quota prerequisites are absent. This avoids spending finite free-tier quotas merely to test a known-incomplete topology.

## Premortem and hard controls
1. Paid-plan exposure: never click Upgrade; no payment method is displayed in the supplied screenshot. Recheck billing before any future resource mutation.
2. Free quota overrun: do not deploy the current synthetic DO ACK write pattern; redesign persistence/ACK cadence and calculate the full request/write budget first.
3. False production claim: workers.dev probe and CI synthetic tests are not the chart backend; require a real public WSS handshake to the actual FastAPI origin and real authenticated data.
4. Branch integration regression: PR #13 is non-mergeable and heavily diverged; do not force integration. Reconcile overlapping base changes in an isolated branch after a file-level conflict/semantic audit.
5. Client control ambiguity: implement and test independent server-stream master switch and second-timeframe switch; neither may silently override the other. Default both to OFF for resource protection until an explicit user action.

## Definition of Done for the next WebSocket closeout
- Source review proves the two controls are independent, server-enforced, race-safe, and fail-closed.
- Public WSS reaches the intended backend through a stable zero-cost ingress with authenticated Origin/ticket validation.
- Real Firebase, Redis TLS/ACL, SQLite durability/restore, reconnect/replay, and Android/WebView tests have reproducible evidence.
- Load/retention/quota calculations fit the verified free-tier limits with safety margin; no unverified usage model is accepted.
- All required CI workflows reach terminal success on the exact source/config/test SHA, and each workflow's purpose is independently checked.
- Stage 1 acceptance matrix is updated only for criteria whose evidence is actually satisfied; Gate 10 remains closed until Stage 1 is formally 40/40 and explicit owner authorization is present.

## Status after Batch 133
- Stage 1: 30/40 provisional (75%) — unchanged.
- WebSocket Production: not 100%; source-level foundations are present, production acceptance blockers remain.
- Gate 10: 0/10 — closed.
- Stage 2–6: locked by stage authorization; final APK remains Stage 6.
- ZERO COST: maintained in this batch; read-only inspections only, no deployments or resource mutations.
- Next execution: source-audit independent ON/OFF controls and quota-safe ACK/persistence design; then resolve public ingress/origin prerequisites without creating paid resources.
