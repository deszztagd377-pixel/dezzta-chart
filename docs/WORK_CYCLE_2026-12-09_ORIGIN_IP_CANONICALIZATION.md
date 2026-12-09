# Work Cycle — Cloudflare origin IP canonicalization coverage

**Date:** 9 December 2026  
**Branch:** `work/batch263-provider-stop-confirmation`  
**Code commit:** [`c354a4e`](https://github.com/deszztagd377-pixel/dezzta-chart/commit/c354a4e8ed7375df38c97c23bb416ad5a99183ae)  
**Exact-head CI:** [Run #48239787097](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48239787097) — terminal SUCCESS, 52/52 steps  
**Scope:** Stage 1 / Cloudflare Production WSS ingress source hardening only

## Result

Added a regression test for seven special-use or non-canonical IP origin forms. The Worker uses the WHATWG URL parser before applying the existing hostname policy; the cases verify that alternate IPv4 spellings are canonicalized and then rejected, and that IPv6 loopback/mapped-loopback forms are rejected.

Covered inputs:
- `https://2130706433`
- `https://0177.0.0.1`
- `https://0x7f000001`
- `https://169.254.169.254`
- `https://100.64.0.1`
- `https://[::1]`
- `https://[::ffff:127.0.0.1]`

The existing origin policy already rejects IP-literal hosts; this change locks parser-normalization edge cases into regression coverage. No production Worker logic was changed in this batch.

## Parallel work lanes

### 1. Scope and dependency boundary

- The configured upstream is supplied through `PRODUCTION_ORIGIN_URL`, not a request parameter.
- Ingress route/method/query allowlists remain fixed in source.
- The Worker rejects `.workers.dev` as an upstream origin to avoid a Worker-to-Worker origin loop.
- No client-controlled origin selection was introduced.

### 2. Research and architecture

Cloudflare's Workers security model documents that outbound HTTP requests are mediated by its proxy, which checks that destinations are public Internet services or the Worker's own zone origin rather than internal services:  
https://developers.cloudflare.com/workers/reference/security-model/

Cloudflare's Fetch documentation also describes the restrictions and behavior of Worker subrequests:  
https://developers.cloudflare.com/workers/runtime-apis/fetch/

Architecture decision retained:
- Keep Cloudflare as the WSS ingress layer.
- Keep the configured origin fixed and HTTPS-only.
- Do not turn the isolated Python ASGI proof or synthetic DO fixture into a production endpoint.
- Do not use `workers.dev` as the upstream origin for this ingress.

This provider-side egress boundary complements source validation; it does not prove that a real public origin exists or that the application WSS path is deployed.

### 3. Options comparison

Risk scores are qualitative engineering ratings (1 = lower, 25 = higher), not measured probabilities.

| Option | Pros | Cons | Risk | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Fixed HTTPS origin + hostname syntax guard + Cloudflare public-egress boundary | Matches current architecture; no new service; request cannot choose origin | Requires a verified public origin and real TLS/101 evidence | 7/25 | Low | Best fit while the origin remains deployment configuration |
| B. Exact hostname allowlist in addition to current checks | Narrows configuration to a known origin | Requires a real hostname first; still needs external reachability and certificate checks | 4/25 | Low–Medium | Best hardening once the owner-controlled origin hostname exists |
| C. Request-supplied or database-editable arbitrary origin | Flexible | Expands SSRF, origin-loop, DNS and authorization surface; not needed by product contract | 22/25 | Medium | Rejected |

**Selected approach:** retain A now; add B only after a real origin hostname is established. C remains prohibited.

### 4. Adversarial review

| Failure mode | Root cause | Early warning | Blast radius | Prevention | Fallback |
|---|---|---|---|---|---|
| Alternate IPv4 spelling bypasses literal-IP guard | URL parser accepts legacy numeric host syntax | Origin hostname appears numeric after URL parsing | Origin points at a local/special-use target | Canonicalization regression cases; reject all IP literals | Keep origin unset; ingress returns 503 |
| IPv6 loopback is accepted after refactor | Host policy only checks dotted IPv4 | Bracketed colon host appears in config | Local target or unexpected route | Reject colon/bracket host forms; test loopback and mapped loopback | Keep ingress fail-closed |
| Worker points back to a Worker hostname | Misconfigured upstream hostname | `.workers.dev` appears as origin | Proxy loop / unavailable WSS | Reject Worker subdomain origins | Remove origin config; return 503 |
| Origin is not publicly reachable | No stable public origin or DNS/TLS setup | Upstream connect or handshake failure | WSS unavailable | External HTTPS and HTTP 101 checks before acceptance | Keep production WSS OFF |
| CI success is mistaken for production proof | Local fixtures are confused with deployed environment | No public hostname or external handshake evidence | False production-readiness claim | Separate local-runtime and public-origin acceptance records | Gate 10 remains locked |

### 5. Quantitative and zero-cost review

- The seven regression cases add no runtime requests, Worker invocations, Durable Object calls, or provider traffic.
- No Cloudflare deployment, route, DO namespace/binding, DNS zone, Tunnel, or paid plan was created or changed.
- No Vercel deployment or paid data-provider activation occurred.
- No account billing read or mutation occurred. Account-wide $0 remains **UNVERIFIED**.
- The CI job installed the repository's existing Python dependency set, which includes the Databento SDK package. No Databento credentials or market-data session were activated. The existing production configuration guard still rejects its activation. Treat the SDK's presence in the dependency set as a separate cleanup/audit item, not as evidence of free market data.
- The Cloudflare Free quota model is unchanged. No production usage was measured by this source-only change.

### 6. Exact-head verification — purpose by purpose

1. **Worker syntax — GREEN:** `node --check cloudflare/production-ingress/worker.mjs` passed.
2. **Ingress contract — GREEN:** `worker.node-test.mjs` reported 15/15 tests passed, including the new seven-input canonicalized-IP case.
3. **Wrangler contract — GREEN:** `wrangler.node-test.mjs` reported 3/3 tests passed.
4. **Synthetic Worker source tests — GREEN:** 43/43 tests passed.
5. **Local Miniflare/workerd ingress runtime — GREEN, local fixture only:** 6/6 tests passed.
6. **Durable Object runtime — GREEN, synthetic/local fixture only:** 28/28 tests passed.
7. **Isolated ASGI/WebSocket runtime and FastAPI proof — GREEN, local fixture only:** configured workflow steps completed successfully; not connected to production backend services.
8. **Backend regression suite — GREEN, repository scope:** 1,672 passed, 1 skipped, 14 warnings in 76.22 seconds. The skipped Redis TLS integration test was run separately in the dedicated ephemeral TLS fixture.
9. **Redis TLS/ACL/AOF fixture — GREEN, ephemeral CI fixture:** the dedicated integration test reported 1 passed; TLS-only listener, ACL enforcement and AOF persistence across container restart were checked.
10. **Backend container smoke — GREEN, CI fixture:** health, non-root UID/GID, persistent-volume ownership, SQLite integrity/restart, Redis outage fail-closed behavior, recovery and rate limiting passed.
11. **Dependency/security gates — GREEN, configured scope:** npm audit reported 0 vulnerabilities; pip-audit reported no known vulnerabilities; the configured HIGH/CRITICAL Trivy policy step completed successfully; secret/dependency enforcement completed.
12. **Workflow terminal state — GREEN:** run #48239787097 completed 52/52 steps with terminal SUCCESS.

The checks above prove the configured source and CI fixtures only. They do not prove public WSS, a live market-data feed, a real production origin, provider licensing, Firebase revocation E2E, Android lifecycle E2E or production multi-client soak.

## Acceptance status after this batch

- Origin IP canonicalization regression coverage: **GREEN**.
- Existing Worker syntax/ingress contract tests: **GREEN**.
- Local Worker/DO/ASGI proofs: **GREEN — local/synthetic scope only**.
- Public production origin, TLS and external HTTP 101: **YELLOW / NOT ACCEPTED**.
- Real approved provider frames and zero-cost feed rights: **YELLOW / NOT ACCEPTED**.
- Redis failover-safe provider fencing: **YELLOW / NOT ACCEPTED**.
- Firebase owner/revocation E2E: **YELLOW / NOT ACCEPTED**.
- Android lifecycle E2E and production soak/quota measurement: **YELLOW / NOT ACCEPTED**.
- Account-wide zero-cost proof: **UNVERIFIED**.

Stage 1 remains **30/40 provisional (75%)**; no point is awarded for this test-only change or CI success. Gate 10 remains **0/10 LOCKED**. Stages 2–6 remain gated. Production WebSocket and seconds timeframe remain OFF. Final APK remains Stage 6 only.

## Ordered next execution

1. Resolve the no-domain/no-host production origin path without paid services; do not deploy until a viable endpoint and rollback plan are proven.
2. Continue the provider-owner failover design into an executable local test only after the Cloudflare Free quota and DO endpoint constraints are modelled.
3. Preserve the existing Firebase revocation and entitlement contract; do not weaken it to fit Workers.
4. Prepare external WSS acceptance probes and Android lifecycle test cases; do not claim them passed without a real endpoint/device.
5. Reconcile all ten Stage 1 owner-evidence criteria before Gate 10.

**Deadline:** 24 December 2026. Fifteen calendar days remain as of 9 December. The date remains a target, not a guaranteed outcome; production prerequisites are still external and unverified.
