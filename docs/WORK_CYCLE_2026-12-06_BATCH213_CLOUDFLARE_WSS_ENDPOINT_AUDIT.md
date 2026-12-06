# DEZZTA CHART — Batch 213 Cloudflare Endpoint Discovery & Production WSS Reality Check

Date: 2026-12-06 (WIB)
Account inspection: read-only Cloudflare API inventory
Repository branch context: work/batch202-fastapi-redis-server-time-lease
No Worker deployment, DNS change, Worker setting change, usage-model change, billing change, route creation, Vercel deployment, or production data request was performed.

## 1. Concrete discovery

Cloudflare account inventory returned account subdomain: `deszztagd377`.

Two Worker scripts are present:
1. `dezzta-chart-runner-relay`
2. `dezzta-chart-wss-lifetime-probe`

The account returned zero DNS zones and the account-level Worker custom-domain listing returned zero domains.

Both scripts have workers.dev subdomain enabled and preview URLs disabled. Their deterministic workers.dev hostnames are therefore:
- `https://dezzta-chart-runner-relay.deszztagd377.workers.dev`
- `https://dezzta-chart-wss-lifetime-probe.deszztagd377.workers.dev`

The public HTTPS GET probe through the available web retrieval path returned "not accessible" for both hosts. This is not a positive or negative origin-health result; it means that this retrieval tool could not establish the HTTP request. No HTTP status or response body is claimed.

## 2. Deployed script source inspection

### dezzta-chart-runner-relay

The deployed Worker source is a GitHub Actions runner relay, not the DEZZTA Chart production WSS ingress:
- `GET /health` returns a standby health JSON response.
- `POST /trigger` checks CRON_SECRET and GITHUB_TOKEN.
- It dispatches the `preflight.yml` workflow in repository `deszztagd377-pixel/dezzta-chart-runner`.
- It does not proxy a browser/native WebSocket session to FastAPI.
- Its source contains no market-data WebSocket bridge.

### dezzta-chart-wss-lifetime-probe

The deployed Worker source explicitly labels itself a 270-second WebSocket lifetime probe:
- It serves `/health` and `/probe`.
- The page opens a WebSocket to the same Worker at `/probe`.
- The page sends periodic ping frames and counts pong replies.
- The source explicitly says the replies are synthetic-only and not backend production or market data.
- The probe can demonstrate the Worker runtime's ability to keep a single test WebSocket open under that test, but it cannot prove production ingress, Firebase ticket validation, FastAPI forwarding, or real provider data.

## 3. Critical architectural finding

The previously discussed production ingress name `dezzta-chart-production-ingress` is absent from the live Worker script inventory. The only two deployed scripts do not implement the production WSS path described by the Stage 1 acceptance criteria.

Therefore, the main blocker is no longer merely "need to test an unknown hostname." The live account inventory currently shows no dedicated production WSS ingress Worker. The owner-confirmed HTTPS origin remains owner-confirmed, but no Cloudflare Worker route/host is currently evidenced as bridging that origin to a real authenticated WSS session.

No attempt was made to repurpose the runner relay or synthetic lifetime probe. Doing so would mix responsibilities and risk breaking unrelated automation or falsely presenting a synthetic test as production proof.

## 4. Worker usage model and zero-cost boundary

Both deployed scripts report `usage_model: standard`. This is a billing-review warning and does not prove Free-tier eligibility. The account's Workers Paid status was not changed. No usage-model mutation was attempted.

The account has no DNS zones in the returned inventory, so a custom-zone Worker route cannot be established from the currently visible zones. The workers.dev subdomain exists, but its availability does not prove that a production FastAPI origin binding, secret set, or production route is configured.

No assertion of perpetual zero cost is possible from this inventory. Keep paid products disabled and do not deploy a new Worker until the free-tier and account billing state is independently understood.

## 5. Multi-angle engineering decision

### Technical mechanism
A dedicated ingress must accept the WebSocket Upgrade, validate the intended route/origin/ticket contract, and forward the session to the FastAPI origin while preserving bidirectional frames. The current runner relay and synthetic probe are not that ingress.

### Security
Never use the runner relay's CRON_SECRET/GITHUB_TOKEN as client authentication. Never use the synthetic probe's ping/pong response as a market-data proof. Production ticket verification must remain on the FastAPI authority and must be short-lived, single-use, subject-bound, and protected against replay.

### Cost
Do not introduce a Durable Object per market update. Do not create a paid Worker or enable Workers Paid. The existing `standard` usage model on both scripts requires caution; no account-level free entitlement is confirmed.

### Operations
A real production test must prove: WSS HTTP 101, authenticated ticket exchange, bidirectional forwarding to the actual FastAPI origin, actual provider payload receipt, and reconnect/replay behavior. A health JSON endpoint or synthetic pong is insufficient.

## 6. Options compared

| Option | Pros | Cons | Risk (1–25) | Difficulty | Fit |
|---|---|---|---:|---|---|
| A. Treat lifetime probe as production | Fast to demonstrate an open WebSocket | False evidence; synthetic only; no auth/provider/origin bridge | 25 | Low | Never acceptable |
| B. Repurpose runner relay | Existing Worker deployment | Breaks runner responsibility; secrets and routing concerns; no safe production boundary | 22 | High | Reject |
| C. Dedicated production ingress after origin binding and zero-cost check | Correct separation; auditable; supports real FastAPI bridge | Requires verified hostname/origin, configuration, free-tier entitlement, and deployment proof | 8 | Medium–High | Selected architecture |

Risk scores are qualitative engineering estimates, not measured probabilities.

## 7. Five-mode premortem

| Mode | Root cause | Early signal | Blast radius | Prevention | Plan B |
|---|---|---|---|---|---|
| Synthetic test mistaken for production | Probe endpoint reused as evidence | Pong succeeds but no provider payload exists | False Stage 1 closure | Require FastAPI/provider event evidence | Keep WSS Production locked |
| Wrong Worker repurposed | Runner relay reused for ingress | Runner preflight stops working | CI automation and app ingress | Separate script responsibilities | Restore runner script; create dedicated ingress only after review |
| Origin binding absent | Owner HTTPS origin not connected to Worker | No upstream handshake/101 | All real-time clients | Verify origin URL and TLS reachability before routing | Keep master switch OFF |
| Billing tier unexpected | `standard` usage model assumed to mean Free | Account usage/billing shows Paid | Account cost exposure | Do not change usage model or deploy until plan is known | Disable new Worker creation; use existing local validation |
| Ticket path insecure | Ingress bypasses FastAPI auth/ticket contract | Anonymous or replayed ticket accepted | Unauthorized data access | Keep auth and ticket checks at origin | Reject connection and keep service OFF |

## 8. Exact closure sequence and definitions of done

1. Verify the actual FastAPI origin host from non-secret deployment configuration. Done only when a hostname is tied to the running production service and TLS is confirmed.
2. Verify account billing/free-tier entitlement and Worker usage model before any deployment. Done only when no paid plan/product or auto-conversion is enabled and quota limits are understood.
3. Implement a dedicated production ingress in source control, separate from runner relay and lifetime probe. Done only when code review confirms WebSocket Upgrade forwarding, bidirectional streaming, bounded timeouts, Origin policy, ticket forwarding, no per-message fetch, and explicit fail-closed behavior.
4. Run local Worker runtime tests and negative tests before deployment. Done only when valid Upgrade works and malformed path, foreign Origin, missing/expired/replayed ticket, upstream timeout, and upstream disconnect are rejected/handled correctly.
5. Deploy only if Step 2's cost gate is verified and deployment is explicitly within the user's no-paid constraints. Done only when live script inventory shows the dedicated ingress and deployed version.
6. Prove external production WSS 101 and bidirectional provider traffic. Done only with redacted handshake metadata and real provider event evidence, not synthetic pong.
7. Prove reconnect/replay and Android transport. Done only with session continuity evidence and actual Android runtime execution.

Plan B trigger: if origin hostname or no-paid account entitlement cannot be verified, do not deploy. Keep WebSocket Server Master OFF and Stage 1 WSS Production locked. Do not substitute synthetic results.

## 9. Updated status ledger

| Component | Status |
|---|---|
| Existing runner relay Worker | GREEN — identified; not production WSS |
| Existing synthetic lifetime probe | GREEN — identified; synthetic-only |
| Worker subdomain | GREEN — account subdomain identified |
| Dedicated production ingress Worker | NOT PRESENT IN LIVE INVENTORY |
| Custom DNS zones / Worker routes | NONE RETURNED |
| Owner-confirmed HTTPS origin | GREEN — owner-confirmed only |
| Independent public HTTPS/TLS probe | [PERLU VERIFIKASI] |
| Production WSS HTTP 101 | [PERLU VERIFIKASI] |
| Production Firebase ticket + FastAPI bridge | [PERLU VERIFIKASI] |
| Real market provider payload | [PERLU VERIFIKASI] |
| Production reconnect/replay | [PERLU VERIFIKASI] |
| Android runtime | [PERLU VERIFIKASI] |
| Workers Free vs Paid entitlement | [PERLU VERIFIKASI] |
| WebSocket Production 100% | LOCKED |
| Stage 1 40/40 | NOT YET ESTABLISHED |
| Gate 10 / Stage 2 | LOCKED |
| Scanner Pair | DEFERRED until WSS Production 100% and gate authorization |
| Final APK | Stage 6 only |

## 10. Evidence integrity

This batch performed read-only Cloudflare account/script/subdomain/deployment/settings/content inventory and inspected the deployed Worker source returned by Cloudflare. It did not create a new WSS test session, did not probe a valid production ticket, did not receive market data, and did not deploy or mutate infrastructure. The exact finding is that the two visible Workers are a runner relay and a synthetic lifetime probe, not a dedicated production WSS ingress.
