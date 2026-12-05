# Batch 192 — Cloudflare-Native WSS Authentication and Entitlement Parity Audit

Date: 5 December 2026  
Reference source SHA: `d1f7a947f7fffe4997e419cf92473654041b94ad`  
PR #20: OPEN / DRAFT / NOT MERGED  
Scope: source-only audit; no deployment, no account mutation, no paid services.

## 1. Executive finding

The Cloudflare-native Worker + SQLite Durable Object proof is a **synthetic transport prototype**, not a production-authentication implementation. The source explicitly says it is not wired into FastAPI, Firebase, a market-data provider, or the UI. It has a dedicated synthetic proof token and synthetic series identity. FastAPI production ticket issuance, by contrast, depends on a Firebase-verified principal, Server Master state, canonical instrument mapping, active instrument state, session-calendar identity, and per-account instrument entitlement.

Therefore the Worker/DO proof cannot be promoted to production or treated as a replacement for FastAPI auth. The correct next action is to preserve the prototype as a transport/DO mechanics proof and define a provider-neutral identity/authorization adapter with executable parity tests before any migration. This is a deliberate safety boundary, not a reason to mark WSS 100%.

## 2. Source evidence inspected

### Cloudflare proof
- `cloudflare/proof/worker.mjs` declares itself “synthetic-only” and states it is not wired to FastAPI, Firebase, a provider, or UI.
- The Worker refuses requests unless `PROOF_MODE === "synthetic-only"`.
- Its non-WebSocket proof endpoints use `SYNTHETIC_PROOF_TOKEN`, requiring a bearer token of at least 32 characters and constant-time comparison.
- Synthetic series keys are constrained to the `synthetic:` namespace and a small timeframe set.
- `/ws/market-data` is forwarded to the per-series coordinator; the ticket/auth flow is synthetic and must not be confused with the production Firebase ticket path.
- The DO proof runtime and tests exercise per-series state, ticket lifecycle, leases, replay/ACK, alarms, hibernation and reconnect under synthetic fixtures.

### FastAPI reference path
- `backend/app/main.py`: `POST /v1/auth/websocket-ticket` requires `VerifiedPrincipal = Depends(require_verified_principal)`.
- The route checks exact allowed Origin and requires WebSocket Server Master to be enabled.
- In production it requires a complete canonical series identity.
- It checks the Seconds Timeframe policy independently.
- It resolves the provider mapping at current time, verifies raw symbol and canonical instrument UUID, requires an active canonical instrument, validates session-calendar identity, and checks account entitlement.
- Only after those checks does it issue a short-lived ticket bound to the verified account, origin and normalized series identity.
- `backend/app/identity.py`: Firebase Admin verification uses revoked-token checking and validates subject, issuer, audience and auth_time.
- `backend/app/entitlements.py`: durable per-account canonical-instrument grants are deny-by-default.
- `backend/app/ohlcv_ticket_identity.py`: exact canonical identity fields are required and normalized before ticket binding.
- `backend/app/websocket_tickets.py`: ticket material is random, hashed at rest in the store, short-lived, single-use and bound to purpose/origin/series identity. Production requires shared storage, not the in-memory development store.

## 3. Parity matrix

| Control | FastAPI reference | Worker/DO synthetic proof | Production parity |
|---|---|---|---|
| Identity | Firebase Admin verified principal | Synthetic proof bearer token | 🟡 Not implemented |
| Revocation | Firebase `check_revoked=True` | No Firebase revocation integration | 🟡 Not implemented |
| Issuer/audience | Explicit project issuer and audience validation | No Firebase claims validation | 🟡 Not implemented |
| Account subject | Verified principal subject | Synthetic proof token is not a user identity | 🟡 Not implemented |
| Entitlement | Per-account canonical instrument grant | No account entitlement store/check | 🟡 Not implemented |
| Canonical identity | Provider mapping + active instrument + calendar identity + canonical UUID | Synthetic series key and fixed synthetic identity | 🟡 Contract only; semantics differ |
| Ticket | 90-second, single-use, origin and exact-series bound | Synthetic ticket state for isolated protocol tests | 🟡 Mechanics proof only |
| Server Master | Shared global backend control, fail-closed | No production owner API parity in proof | 🟡 Not implemented |
| Seconds timeframe | Independent backend policy, disabled by default | Proof timeframe set does not prove production toggle parity | 🟡 Not implemented |
| Provider | Real provider lifecycle in FastAPI | Explicitly no provider connection | 🟡 Not implemented |
| Market data | Provider-normalized stream | Synthetic-only generated bars/envelopes | 🟡 Not implemented |
| Public origin | Cloudflare ingress expects configured HTTPS origin | Local service-bound proof only | 🟡 Not proven |

The amber marks identify missing production parity, not a claim that the isolated proof is defective for its declared synthetic purpose.

## 4. Architecture options and decision

| Option | Pros | Cons | Risk (1–25) | Difficulty | Best-fit condition |
|---|---|---|---:|---:|---|
| A. Keep FastAPI as auth/control authority; Cloudflare Worker remains a strict ingress proxy | Preserves Firebase, entitlements, tickets, owner control and tested backend behavior | Requires a genuinely reachable no-cost HTTPS origin and host; current phone-only/no-domain constraints block this | 17 | Medium | An already-available, always-on, no-cost origin is independently proven |
| B. Port auth/entitlements and provider lifecycle into Worker + DO | Removes dependence on an external origin; native WebSocket/DO primitives | Reimplements sensitive identity and entitlement logic; provider egress, hibernation and quotas are difficult; no parity today | 23 | Very high | Only after a complete Firebase-compatible verifier and all parity tests pass |
| C. Hybrid Worker front + FastAPI identity/control API + DO transport | Potentially separates edge transport from backend authority | Still requires reachable FastAPI origin; adds cross-service auth, latency and failure coupling | 20 | High | A reachable origin exists and signed service-to-service identity is proven |

**Selected strategy:** Option A remains the reference architecture; retain Option B only as an isolated prototype and do not deploy it. Option C is not useful while the origin prerequisite is absent. No strategy currently satisfies all production constraints simultaneously.

## 5. Red-team and failure pre-mortem

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Plan B |
|---|---|---|---|---|---|
| User identity confused with proof token | Static test credential is mistaken for account identity | Requests authorize without a verified Firebase subject | Account-wide unauthorized data access | Keep synthetic proof isolated; require Firebase issuer/audience/revocation tests before promotion | Keep production WSS disabled |
| Entitlement bypass | Worker/DO does not check canonical account grants | Any valid synthetic series can obtain a proof ticket | Unauthorized instrument access | Port deny-by-default entitlement lookup and test revoked/no-grant/unknown-instrument cases | Keep FastAPI as authority |
| Ticket replay/cross-series confusion | Ticket not bound to account, origin and full canonical identity | Ticket accepted twice or on a different series | Cross-account or cross-instrument stream access | Single-use atomic consume; bind subject, purpose, origin, canonical UUID and full series tuple | Reject handshake |
| Server Master mismatch | Edge path does not read the same authoritative global state | Edge keeps accepting while backend says OFF | Provider and client sessions remain active unexpectedly | Shared control semantics or a signed short-lived control snapshot with explicit stale policy | Close new sessions and fail closed |
| Seconds toggle mismatch | Edge uses independent timeframe allowlist but not authoritative switch | Second-based feed accepted while Seconds OFF | Quota exhaustion and unexpected data volume | Same policy source or explicit signed configuration; default OFF; tests for both switch combinations | Reject second timeframe |

## 6. Quantitative constraints

The previous Batch 190 quota math remains applicable. It is not repeated as a new measurement here:
- Worker Free request ceilings and DO Free request/duration/storage limits remain hard constraints.
- A continuously active outbound provider WebSocket prevents the inbound-client hibernation strategy from eliminating active DO duration.
- Message-rate budgets must include all symbols, all sessions, reconnect bursts, ticket requests, ACK/lease operations and alarms.
- No budget calculation can certify actual headroom without a measured real feed rate and a known deployed topology.

The synthetic prototype creates no provider session, so it cannot supply real market-frame rates. Any numeric estimate based on its generated bars would be synthetic and is not an acceptable production capacity claim.

## 7. Acceptance checklist before any Worker/DO production migration

1. Firebase-compatible ID token verification: signature, issuer, audience, expiry, revocation and outage fail-closed.
2. Verified subject is the only source of account identity; client-supplied owner/account IDs are ignored.
3. Deny-by-default entitlement checks against canonical instrument UUID and active registry state.
4. Exact provider/dataset/publisher/instrument/raw-symbol/timeframe/bucket/calendar/canonical UUID binding.
5. 90-second single-use ticket bound to subject, purpose, origin and full canonical identity; atomic replay rejection across DO eviction/restart.
6. Server Master ON/OFF parity and owner-only authorization; no stale ON after control-store outage.
7. Seconds Timeframe ON/OFF independent of Server Master and OFF by default.
8. Provider lifecycle and data licensing/redistribution approval; no paid or time-limited trial dependency.
9. Free quota stress tests include reconnect storms, many symbols, sustained outbound provider connection, alarm bursts and worst-case DO duration.
10. Public HTTPS/WSS endpoint test: external TLS validation, HTTP 101, bidirectional data, close/reconnect, auth rejection, provider freshness and sustained soak.
11. Billing guardrail review remains separate and deferred as instructed; no paid resource activation is allowed to satisfy a test.

Definition of done: every item above has executable evidence against the exact candidate deployment topology. Passing local unit tests alone does not satisfy the public production items.

## 8. Work sequencing and Plan B trigger

1. Freeze the current synthetic proof's scope and prevent it from being described as authenticated production WSS.
2. Build a machine-readable parity contract and test vectors from FastAPI's existing Firebase/ticket/entitlement behavior.
3. Implement only a test adapter or isolated verifier experiment; do not alter the production path until its behavior matches the FastAPI contract.
4. Test ticket atomicity, replay, origin binding, cross-series binding, expiry, DO eviction and alarm races.
5. Recompute DO Free budget using measured provider frame rates only after a lawful zero-cost provider is identified.
6. Reassess Option A/ B only after an origin route is demonstrably available without purchasing a domain, host or plan.

**Plan B trigger:** if Firebase verification and entitlement parity cannot be demonstrated with the already available no-cost services, stop the Worker/DO migration and keep the existing FastAPI source as the reference. Do not weaken authentication, deploy synthetic proof as production, or activate paid resources.

## 9. Status board

| Area | Status | Evidence |
|---|---|---|
| Synthetic Cloudflare Worker/DO mechanics | 🟢 | Existing local workerd/Miniflare proof suite |
| FastAPI Firebase identity reference | 🟢 | Source-level verifier and route dependency |
| FastAPI entitlement reference | 🟢 | Deny-by-default SQLite store and ticket issuance check |
| Worker Firebase identity parity | 🟡 | No Firebase verifier in synthetic proof |
| Worker entitlement parity | 🟡 | No account entitlement check in synthetic proof |
| Worker Server Master parity | 🟡 | No production owner-control contract in synthetic proof |
| Seconds toggle parity | 🟡 | FastAPI control exists; edge parity not proven |
| Provider/live feed | 🟡 | Synthetic proof has no provider connection |
| Public WSS origin | 🟡 | No deployed public endpoint/origin evidence |
| Zero-cost production feasibility | 🟡 | Free limits known; no measured production feed/topology |
| Stage 1 | 🟡🟢 | Remains active; this audit does not close the WSS gate |
| Gate 10 | ⏸️ | Locked |
| Stage 2–6 / Scanner / final APK | ⏸️ | Deferred by project sequence |

## 10. Conclusion

The Cloudflare-native proof is valuable for testing WebSocket and Durable Object mechanics, but it does not yet carry the identity, entitlement, owner-control, timeframe-policy or provider guarantees of the FastAPI production path. The next engineering milestone is a parity contract and executable tests, not deployment. Production WSS remains below 100%; Gate 10 remains locked. No deployment, billing change, paid plan, paid provider, Vercel deployment, scanner implementation, Stage 2 transition, PR merge or APK release occurred.
