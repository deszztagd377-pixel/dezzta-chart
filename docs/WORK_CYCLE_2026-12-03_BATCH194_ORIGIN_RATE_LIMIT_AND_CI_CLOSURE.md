# Batch 194 — WebSocket Origin correction, CI #3084 closure and rate-limit topology review

Date: 3 December 2026 (Asia/Jakarta)
Branch: work/batch144-fresh-trivy-container-gate
PR #19: OPEN / DRAFT / UNMERGED
Latest source head inspected: 3c195b1a12531a14f618b1767946696305834628
Prior exact CI head: e9f84ef2db980a5911525844b43f5f86ab77fc5c
Deadline: 24 December 2026 — 21 calendar days from this review date.

## 1. CI closure and exact-head distinction

### Run #3084 — terminal success

GitHub returned terminal completed / success for run #3084, ID 47089602491, on exact commit e9f84ef2db980a5911525844b43f5f86ab77fc5c.

- Job Test and Build, job ID 144194703422: completed / success.
- All substantive steps and post-job cleanup completed successfully.
- Run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47089602491
- Fresh Trivy report artifact ID 15709774207, SHA-256 770c317d7d7de253acae2a7ae6a0ecd9898bb2a3cc9b7ee70762693828f37d40.
- The workflow's final Trivy enforcement parsed the expected dezzta-chart-backend:ci report and printed: Fresh Trivy report contains no HIGH/CRITICAL OS or library vulnerabilities.
- Synthetic ACK benchmark artifact ID 15710651493.
- Synthetic outbox benchmark artifact ID 15708834224.
- Synthetic metrics collector benchmark artifact ID 15709138912.

This is a scoped CI and image result. It is not a production-host vulnerability certification, public WSS handshake, live provider proof, or account billing certification.

### Run #3088 — latest source head

The latest source commit 3c195b1a12531a14f618b1767946696305834628 changes a production ticket test series to an explicitly supported 1m timeframe. Push workflow run #3088, ID 47090115127, was observed as in_progress during this review. It must not inherit #3084's success label. Its terminal result remains pending.

Run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47090115127

## 2. Correction to Batch 193 Origin statement

Batch 193 said production ticket issuance and WebSocket handshake still accepted a missing Origin. That statement is superseded by the current source inspected at head 3c195b1.

Current backend/app/main.py behavior:
- Production POST /v1/auth/websocket-ticket returns HTTP 403 with Origin required when Origin is absent.
- Any supplied Origin not exactly present in cors_allowed_origins returns HTTP 403.
- Production /ws/market-data closes with code 4403 when Origin is absent or not exactly allowed.
- Ticket Origin is stored and checked against the handshake Origin at consumption/renewal.
- Test test_production_ticket_requires_origin_and_accepts_capacitor_https_localhost proves missing-Origin rejection and exact https://localhost acceptance for the production ticket path.
- Test test_production_websocket_rejects_missing_origin_before_authentication proves missing-Origin handshake rejection.

Therefore, mandatory Origin enforcement is GREEN at source/test level for the inspected branch. The Android runtime compatibility question is narrowed: the code has a https://localhost test case, but a physical APK/WebView runtime handshake is still not accepted until observed on-device. Do not equate a test case with physical Android proof.

## 3. Additional rate-limit topology finding

Current HTTP middleware in backend/app/main.py passes request.client.host to RedisSharedGuard.allow_http(). The ingress Worker deliberately forwards only a strict header allowlist and does not forward caller-supplied X-Forwarded-For / Forwarded headers.

This is safer than trusting arbitrary client-supplied forwarding headers, but it means the backend cannot assume request.client.host represents the original end-user address when requests arrive through a proxy/tunnel. Depending on the actual origin topology, multiple users may share one observed peer identity and collide in the per-client HTTP rate bucket. This is primarily an availability/fairness concern; do not fix it by blindly trusting X-Forwarded-For.

Required safe resolution before production:
1. Identify the exact network path from Cloudflare Worker to backend.
2. Choose one authoritative client-address signal only if the trusted edge can guarantee it is overwritten, not passed through from the caller.
3. Authenticate the proxy-to-origin path (for example, a narrowly scoped origin authentication mechanism) before trusting any proxy assertion.
4. Keep the global request limit and authenticated account-level limits independent of client-IP limits.
5. Add tests proving spoofed client forwarding headers cannot change the derived identity, plus multi-client fairness tests through the actual proxy topology.

No trusted-proxy header change was made in this batch because the public origin and network path are not deployed or observable yet.

## 4. Parallel work lanes — current disposition

| Lane | Evidence | Status |
|---|---|---|
| Cloudflare ingress request validation | Strict routes/method/query/header allowlists, ticket JSON content type, bounded streamed 16 KiB body, redirect rejection; CI #3084 passed | GREEN — source/CI |
| Backend ticket and Origin policy | Firebase principal required, production missing Origin rejected, exact allowlist, single-use ticket binding | GREEN — source/CI |
| WebSocket protocol/recovery | Auth timeout, subscription checks, connection leases, replay/ACK/resnapshot code and isolated tests | GREEN — source/CI; no public E2E |
| Rate-limit identity through proxy | request.client.host used; original client address is not established at backend from a verified production path | OPEN |
| Provider/zero-cost feasibility | No permanent free ES/NQ/GC redistribution-approved provider accepted | OPEN |
| Production runtime and ingress | No deployed production Worker, no configured origin, no public handshake, no accepted persistent host/Redis | OPEN |
| Supply-chain/container checks | Run #3084 terminal success; fresh Trivy HIGH/CRITICAL gate passed for scanned backend image | GREEN — scoped CI |
| Owner account billing | Historical dashboard screenshots show Free/no payment method/no invoices; connected API lacks Billing Read | OPEN — no account-wide zero-cost certification |

## 5. ZERO COST and safety boundary

No Cloudflare writes, deployment, Worker activation, Tunnel activation, plan change, usage-model change, payment method, subscription, paid provider, Vercel deployment, secret change or resource creation occurred.

Do not interpret any of the following as proof of permanent free production:
- A successful CI run.
- A Worker metadata field such as usage_model: standard.
- A free-tier quota table.
- A synthetic benchmark.
- A temporary trial or promotional allowance.
- A development-only hostname or temporary tunnel.

A permanent zero-cost production claim requires every component to have documented free terms and a fail-closed limit that stops before paid usage, including compute, ingress, storage, Redis, market-data licensing, egress and observability. This has not yet been demonstrated for the proposed live production stream.

Second-based timeframes remain disabled by default and require both the explicit enable flag and a non-empty supported allowlist. No provider was activated.

## 6. Stage governance

- Stage 1 remains 30/40 provisional; Batch 194 does not add owner-environment evidence or score credit.
- Outstanding criteria remain 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39.
- Gate 10 remains 0/10 locked.
- Stages 2–6 remain locked pending Stage 1 40/40 and explicit owner authorization.
- Indicator feature work and Scanner Pair remain deferred.
- Final APK remains Stage 6 only.
- PR #19 remains OPEN / DRAFT / UNMERGED.

## 7. Next execution order

1. Obtain terminal CI #3088 result on exact source head 3c195b1.
2. Add a proxy-topology-safe HTTP rate-limit identity design and tests without trusting spoofable forwarding headers.
3. Verify the actual Capacitor/WebView Origin on physical Android when an APK preview is permitted by stage policy; do not publish a final APK.
4. Complete a Cloudflare Workers workers.dev/Python ASGI WebSocket feasibility proof without deploying or changing account resources.
5. Complete a no-cost storage/Redis quota and data-rights feasibility decision.
6. Only after zero-cost, runtime and live provider prerequisites are evidenced, consider production deployment and public WSS acceptance.

This batch corrects the stale Origin statement in Batch 193 and records exact CI status. It does not declare production WebSocket 100%, certify permanent zero-cost, change the Stage 1 score, open Gate 10 or authorize deployment/merge.
