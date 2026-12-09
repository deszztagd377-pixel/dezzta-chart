# Production provider-owner coordination across Redis failover

Date: 9 December 2026  
Scope: Stage 1 — Production WebSocket readiness only  
Decision status: **design recommendation; not implemented or deployed**

## Executive decision

Do not certify the current Redis-only provider-owner key as safe across Redis failover or data loss. Keep the existing persistent token-checked Redis lease as a fail-closed local guard, but do not let it be the sole proof that only one upstream provider session can exist.

The preferred zero-cost candidate for the next implementation slice is a **single Cloudflare Durable Object with SQLite-backed storage as the authoritative provider-owner coordinator**, provided the account remains on Workers Free and the design passes local runtime tests and a quota budget review. The Durable Object must use a persistent owner record with explicit, token-checked release only after the backend confirms that the upstream provider has stopped. It must not use an expiry timer to transfer ownership automatically.

This is a design decision, not a claim that the current production system already uses Durable Objects. The production ingress Worker currently has no Durable Object binding; the existing DO code is an isolated synthetic proof and is not connected to the production FastAPI/provider path.

## Verified technical facts

1. Redis OSS replication is asynchronous by default. The Redis `WAIT` command can improve the probability that a write reaches replicas, but Redis explicitly states that `WAIT` does not make Redis strongly consistent and that even acknowledged writes may be lost during failover. Sources: [Redis WAIT](https://redis.io/docs/latest/commands/wait/) and [Redis replication](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/).
2. Cloudflare states that SQLite-backed Durable Object storage is transactional and strongly consistent, and is private to the unique Durable Object instance. Source: [SQLite-backed Durable Object Storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).
3. Cloudflare's current Durable Objects pricing documentation states that SQLite-backed Durable Objects are available on Workers Free. The Free limits include 100,000 requests/day, 13,000 GB-s/day, and 5 GB storage; when a Free limit is exceeded, further operations of that type fail. Sources: [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/).
4. The production ingress Worker configuration has `workers_dev = false` and no Durable Object binding. The proof Worker is synthetic-only and explicitly not wired to the production FastAPI app or a real market-data provider.
5. The backend Redis provider lease is a persistent, token-checked key with no TTL. Its release path now reads back the key after an ambiguous result and retires the local claim only if the exact local token is absent or replaced. This reduces stale-local-claim deadlock but does not prevent a Redis failover from losing the owner key.

## Option comparison

Risk score is a qualitative engineering score from 1 (lowest) to 25 (highest); it is not a measured probability.

| Option | Pros | Cons | Risk | Difficulty | Best-fit condition |
|---|---|---|---:|---|---|
| A. Redis persistent token only | Existing implementation; no new service or request path; simple local tests | Redis asynchronous failover may lose the key; no provider-native fencing; stale lock can block recovery after process death | 18/25 | Low | Single Redis primary with no automatic failover, or explicitly accepted non-production use |
| B. Redis plus `WAIT`/replica acknowledgements | Improves replication safety; can fail closed if required replica acknowledgements are absent | Redis documents that WAIT is not strong consistency; requires same-connection write/WAIT handling and verified replica topology; cannot be presented as strict fencing | 14/25 | Medium | Defense-in-depth only when the actual Redis topology supports and verifies replicas |
| C. Cloudflare Durable Object + SQLite authoritative persistent owner | Single globally named coordinator; transactional strongly consistent storage; no automatic ownership expiry; free-tier allocation may cover a low-rate control path | New Worker/DO integration and secret-auth design; account must remain Free; free limits can halt operations; a crashed owner may leave a deliberate stuck lock requiring controlled recovery | 7/25 | Medium–High | Production owner coordination across backend replicas where Cloudflare Free is confirmed and the control endpoint is reachable |
| D. Strict single backend/provider instance with manual failover | Avoids distributed provider election; minimal moving parts; no extra coordination service | Lower availability; requires host/platform to guarantee no overlapping instances and operator-controlled restart; origin hosting is not yet verified | 10/25 | Low–Medium | A single always-on host can be provided without introducing paid infrastructure |

**Selected candidate: Option C**, with Option D as Plan B if the Cloudflare account or DO endpoint cannot be kept on Free. Option B is not sufficient as the only failover guarantee.

## Option C protocol contract

The coordinator must expose only these authenticated operations:

- `acquire(owner_id, request_nonce)`: atomically create a persistent owner record only if none exists; return the opaque owner token and monotonic generation.
- `heartbeat(owner_id, token, generation, request_nonce)`: confirm the exact owner record; never create or renew ownership after a mismatch.
- `release(owner_id, token, generation, stop_confirmed=true, request_nonce)`: delete only the exact owner record, and only after the backend reports a verified disconnected provider state.
- `status()`: return non-secret state for health/diagnostics. Never expose owner tokens.

Required invariants:

1. One fixed Durable Object identity for the production provider owner; do not shard ownership by user, pair, or timeframe.
2. No TTL-based automatic takeover. A backend crash leaves the claim held; this sacrifices availability to prevent overlap.
3. Every state mutation is a SQLite transaction and compares owner token plus generation.
4. Backend must stop the upstream provider when heartbeat confirmation is lost. It must not start a replacement provider while the previous owner record exists.
5. An administrative recovery operation must be separate, authenticated, rate-limited, audited, and require Server Master OFF plus independently confirmed provider disconnection. It must never be an unauthenticated force-unlock route.
6. HMAC-authenticated requests must bind method, canonical path, timestamp, nonce, and body digest. Enforce a short clock-skew window and persist nonce consumption to prevent replay. No credentials in query strings.
7. The Worker must reject oversized bodies, unknown routes/methods, duplicate parameters, malformed owner tokens, stale timestamps, replayed nonces, and all requests lacking authentication.
8. Keep the second-timeframe switch separate. It is a backend/provider workload control, not an owner-election control.

## Quota and zero-cost calculation

## Heartbeat cadence correction — source-verified

The current backend configures `heartbeat_interval_ms=45_000`, but the actual scheduler does not wait 45 seconds. The production helper caps the cadence at `WEBSOCKET_PROVIDER_LEASE_HEARTBEAT_MAX_SECONDS=15.0` and returns:

`min(heartbeat_interval_ms / 3000, 15.0)`

The production heartbeat loop uses that helper directly. The lifecycle regression test explicitly asserts `cadence(45_000) == 15.0` and `cadence(120_000) == 15.0`. Therefore the correct current-source estimate is:

- 86,400 seconds/day ÷ 15 seconds = **5,760 owner revalidation calls/day**.
- Against 100,000 DO requests/day, this would be **5.76%** of the published Free request allowance if every heartbeat became one DO request.
- If each heartbeat also traversed one Worker route, the corresponding model is **5,760 Worker requests/day** and **5,760 DO requests/day**, before retries, acquisition, release, health probes, and other application traffic.
- This is a conservative planning estimate for a future DO-backed coordinator, **not observed DO usage**: the production Worker still has no DO binding and the DO coordinator is not integrated.
- The current Cloudflare ingress model counts each WebSocket handshake as one Worker request; established WebSocket messages are not additional HTTP requests. Reconnect frequency therefore matters more than market tick frequency for Worker request count.
- This is a model, not observed account usage. A production quota budget must include ingress handshakes, API traffic, retries, health checks, and all other Workers/DO workloads.

Zero-cost guardrails:

- Never enable Workers Paid.
- Use SQLite-backed DO only; do not add legacy KV-backed DO namespaces.
- Do not deploy until account plan, DO class binding, endpoint availability, and quota settings are checked.
- Free-plan limit exhaustion must fail closed; it must not trigger an automatic plan upgrade.
- No new paid provider, database, Vercel deployment, or alert service is authorized by this design.
- Account-wide billing remains unverified; this document does not claim an account-level $0 balance.

## Red-team and premortem: five principal failure modes

| Failure mode | Root cause | Early warning | Blast radius | Hard prevention | Fallback |
|---|---|---|---|---|---|
| Two backends start provider sessions | Coordinator state lost, bypassed, or split across IDs | Conflicting owner generations or two upstream session IDs | Duplicate provider connections and quota pressure | One fixed DO identity; transactional compare-and-set; no expiry takeover; backend fails closed | Keep Server Master OFF and stop both instances before controlled recovery |
| Owner token leaked or replayed | Weak endpoint authentication or replay handling | Repeated nonce, unexpected owner mutation, invalid signature volume | Unauthorized provider lifecycle changes | HMAC over method/path/timestamp/nonce/body digest; nonce persistence; secrets never logged | Disable coordinator route and keep provider OFF |
| DO Free quota exhausted | Hidden retries or unexpectedly frequent heartbeat | Request counts approach budget; 429/limit errors | Provider start/release coordination unavailable | 45-second heartbeat, bounded retries, daily budget alarms/metrics, no per-tick DO calls | Fail closed; retain existing owner; no automatic takeover |
| Backend crashes while holding owner record | Process dies before explicit release | Owner heartbeat stops while persistent record remains | Provider may be unavailable until recovery | No TTL; do not transfer ownership based only on elapsed time | Verify provider disconnection independently, Server Master OFF, then audited administrative recovery |
| DO code update or storage migration mishandles owner state | Schema change or deployment overlap | Migration failure, unexpected missing columns/state | Control-plane unavailability or owner-state ambiguity | Additive migration, version checks, migration tests, deferred deployment and read-back | Keep provider OFF; restore from DO SQLite recovery where available; never synthesize an owner reset |

## Required verification before production integration

1. Unit tests: empty owner, duplicate acquire, wrong token, wrong generation, replayed nonce, stale timestamp, malformed input, oversized body, duplicate request fields.
2. Concurrency test: at least 100 simultaneous acquire calls against the same named DO; exactly one may acquire.
3. Release test: wrong token cannot release; release without stop confirmation is rejected; exact owner can release after stop confirmation.
4. Restart test: DO eviction/recreation preserves the owner record in SQLite.
5. Failover test: simulate backend disconnect/restart while the DO owner record remains; a successor must remain blocked.
6. Quota test: count all coordinator and ingress requests under 1, 2, and 10 clients, including reconnect bursts and retries. Do not extrapolate from market tick frequency.
7. Security test: HMAC tampering, replay, clock skew, query credential injection, route confusion, and unauthenticated administrative recovery.
8. Integration test: backend lifecycle must not call provider.start() unless the coordinator confirms the exact current owner generation.
9. Production test: external public endpoint, TLS, actual origin reachability, real approved provider frames, and multi-instance soak. Synthetic proof is not acceptable evidence for these items.

## Exact Plan B trigger

Switch to Option D if any one of these conditions is true:

- Workers Free or SQLite-backed Durable Objects cannot be confirmed without enabling a paid plan;
- the required DO endpoint cannot be reached reliably from the production origin;
- quota modelling shows less than 30% headroom after all known traffic and retry budgets;
- DO storage or concurrency tests cannot prove one-owner-only behavior.

Until one option passes its tests and production prerequisites, the provider must remain OFF by default. No Gate 10 acceptance is implied by this design document.
