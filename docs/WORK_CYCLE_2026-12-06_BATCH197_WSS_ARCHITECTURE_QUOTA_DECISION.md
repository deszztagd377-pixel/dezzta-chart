# Batch 197 — WebSocket Production Architecture Decision and Quota Reconciliation

Date: 2026-12-06
Branch: work/batch182-websocket-server-master-switch
Scope: Stage 1 WebSocket Production only. No Scanner implementation, no Stage 2, no deployment, no paid-plan activation, no billing inspection.

## Executive decision

Do not deploy the existing FastAPI + Redis + Worker-ingress + Tunnel topology yet. The currently inventoried Cloudflare account has no Zone and no Tunnel, and the project has no verified continuously-running public FastAPI origin. Cloudflare's current Tunnel onboarding explicitly requires a Cloudflare domain and a server/VM on which cloudflared runs. Therefore the current Tunnel route is not deployable under the project's presently verified prerequisites.

The next engineering proof should be a local-only Cloudflare Worker + SQLite-backed Durable Object WebSocket server experiment, using the Hibernation WebSocket API for inbound client sockets. This is a candidate architecture proof, not an approved production replacement. Do not create a Cloudflare namespace or deploy until local proof, identity, provider ingress, quotas, and account plan are all verified.

## Evidence and corrections

### 1. Worker pricing and connection accounting

Cloudflare Workers pricing documentation, last updated 2026-12-03:
- Workers Free: 100,000 requests/day, 10 ms CPU time per invocation, no duration charge.
- Standard usage model is attached to Workers Paid, whose minimum account charge is USD 5/month.
- A WebSocket connection to a Worker counts as one request for the initial Upgrade. WebSocket messages routed through a Worker do not count as Worker requests.
- The pricing page says spending limits can block new invocations after a configured threshold, but Durable Objects and other products have separate charges.

Source: https://developers.cloudflare.com/workers/platform/pricing/

Workers limits, last updated 2026-11-25:
- Free: 100,000 requests/day, 10 ms CPU/invocation, 128 MB memory, 50 subrequests/request.
- These are hard resource limits, not a promise of always-on hosting or unlimited throughput.

Source: https://developers.cloudflare.com/workers/platform/limits/

### 2. Durable Objects constraints

Durable Objects are available on Free and Paid plans, but Workers Free supports only SQLite-backed Durable Objects. Current general limits list:
- 100 Durable Object classes/account on Free (500 Paid).
- 5 GB total SQLite-backed DO storage/account on Free.
- 32 MiB maximum received WebSocket message.
- 30 seconds active CPU/request by default, configurable up to 5 minutes.
- 6 simultaneous outgoing connections/request.
- Each individual DO is single-threaded, with a soft limit of 1,000 requests/second.

Source: https://developers.cloudflare.com/durable-objects/platform/limits/

Hibernation WebSocket API is recommended for inbound WebSocket servers. During hibernation, connected clients remain connected and billable duration does not accrue. In-memory state is reset; use serializeAttachment/deserializeAttachment to restore per-connection state. Hibernation is not supported for outgoing WebSocket connections.

Source: https://developers.cloudflare.com/durable-objects/best-practices/websockets/

### 3. Cloudflare Tunnel prerequisites

Cloudflare Tunnel onboarding requires:
- Cloudflare account,
- a domain on Cloudflare to publish applications,
- a server or VM with internet access to install and run cloudflared.

Source: https://developers.cloudflare.com/tunnel/get-started/

This is a decisive dependency gap for the current FastAPI origin plan. A Worker cannot create a continuously-running FastAPI host by itself.

## Corrected quota model

Earlier quota arithmetic that treated 100,000 row writes/day as a confirmed Durable Objects Free limit is not supported by the current Durable Objects limits page. The official DO limits page currently lists storage, class, message, CPU and connection limits; it does not list a 100,000 row-writes/day SQLite quota. Do not use that prior row-write ceiling in capacity planning.

For the existing backend watchdog:
- Poll interval = 10 seconds.
- Polls/day/process = 86,400 / 10 = 8,640.
- For N backend replicas: 8,640 × N Redis reads/day, assuming one read per poll and no retries.
This is a model, not measured usage.

For Worker WebSocket ingress:
- Initial connection count/day = new accepted WebSocket sessions/day, not frames/day.
- Worker Free request budget headroom = 100,000 minus all other Worker invocations and initial WebSocket upgrades.
- Messages do not count as Worker requests when routed through the Worker, but CPU, bandwidth, DO event/compute, storage, and any other products must still be measured separately.

For DO:
- Do not infer cost solely from SQLite statements or WebSocket frame count.
- Measure active duration, CPU per event, object count, stored bytes, connection count, alarms, outbound connections, and reconnect churn.
- Hibernation savings apply only when using the Hibernation WebSocket API correctly and the DO is not kept active by alarms, timers, pending work, or outgoing WebSockets.

## Candidate architecture

Client (Android)
  -> HTTPS/WSS Worker ingress
  -> SQLite-backed Durable Object (one deterministic shard per stream/tenant key)
  -> authenticated provider adapter / event publisher

Constraints:
1. Worker must validate request method/path, reject credentials in query strings, cap request body, and avoid logging secrets.
2. DO must use Hibernation WebSocket API for inbound sockets; no setInterval/setTimeout loop to keep it awake.
3. Persist connection metadata with serializeAttachment; reconstruct after hibernation.
4. Owner Server Master state must be distinct from timeframe-second subscription state.
5. Server Master OFF must reject new sockets and close existing sockets with a documented close code/reason.
6. Timeframe-second OFF must stop only second-resolution demand; it must not turn off the global WebSocket server.
7. Ticket must be short-lived, single-use, bound to authenticated subject, stream identity, allowed timeframe, and entitlement.
8. No provider credentials in client, URL, Worker logs, DO attachments, or error payloads.
9. Do not claim production market data until a provider with verified permanent zero-cost terms and allowed usage is proven. Databento remains disabled.
10. All resource creation and deployment are prohibited until the proof passes and free-plan eligibility is independently established.

## Three architecture options

| Option | Advantages | Disadvantages | Risk / 25 | Use condition |
|---|---|---|---:|---|
| Existing Worker + Tunnel + FastAPI/Redis | Preserves backend and existing lifecycle code | Requires Cloudflare Zone, VM/server, cloudflared, Redis, and continuous origin availability; current prerequisites absent | 23 | Only if all origin dependencies are supplied permanently at zero cost |
| Worker + SQLite DO (hibernatable inbound WSS) | Cloudflare-native ingress; no external FastAPI host for socket termination; hibernation can avoid idle duration charges | Requires a new identity/provider/state design and careful Free quota enforcement; outbound provider WebSocket cannot hibernate | 16 | Best candidate for local-only architecture proof |
| Android-hosted origin | No separate host purchase | Android background execution, battery/network changes, process death and NAT make it unsuitable for dependable continuous production | 24 | Not selected |

Risk scores are engineering assessments, not measured probabilities.

## Premortem: five high-priority scenarios

| Scenario | Root cause | Early signal | Blast radius | Hard prevention | Fallback |
|---|---|---|---|---|---|
| Free quota exhausted | Unbounded connection churn, events, or DO active time | Usage counters trend toward daily/monthly ceiling | New sessions rejected or service interrupted | Admission control, hard caps, no retry storm, telemetry | Fail closed and pause new sessions |
| DO cannot hibernate | Outgoing provider socket, timers, alarms, or pending work keep it active | DO duration rises while client traffic is idle | Cost exposure and capacity reduction | Inbound-only hibernatable sockets; no keepalive timer in DO | Keep provider process outside DO or suspend live mode |
| Provider source unavailable | No verified permanent-free provider | No valid provider event reaches ingestion | No live market data | Provider-neutral contract and eligibility gate | Disconnected state; no synthetic data presented as live |
| Auth bypass / stale ticket | Ticket not single-use or not bound to identity/series | Reused ticket or mismatched stream accepted | Unauthorized stream access | Atomic consume, issuer/audience/expiry/revocation checks, binding tests | Reject and revoke session |
| Hibernation state loss | Reliance on volatile DO memory | Reinitialized object lacks required connection metadata | Client sees inconsistent stream state | serializeAttachment, durable cursor and resnapshot protocol | Close and require fresh ticket + snapshot |

## Local proof acceptance criteria

Do not create a Cloudflare account resource or deploy for this proof.

1. Runtime compatibility: Wrangler/Miniflare local runtime loads the Worker and DO class without paid bindings.
2. Upgrade: valid request receives HTTP 101; malformed path/method/auth gets deterministic rejection.
3. Bidirectional frames: client and DO exchange text frames and enforce schema/size limits.
4. Hibernation: connection remains attached across DO hibernation/reinitialization; attachment restores only non-secret metadata.
5. Close: close handshake and invalid close-code handling are tested.
6. Reconnect: new short-lived ticket required; replayed ticket rejected.
7. Server Master: OFF blocks new connections and drains current connections; ON restores availability.
8. Seconds switch: OFF affects only 1s demand and does not disable other timeframes or global server.
9. Quota guard: configurable per-account and per-stream hard caps reject excess work before any paid feature is needed.
10. Security: no token, API key, Firebase ID token, or provider secret appears in logs, URLs, attachments, or error responses.
11. Provider contract: no live claim until a real provider source is separately verified.
12. CI: exact commit must pass the relevant local-runtime, auth, protocol, security, and backend suites; CI success alone is not production acceptance.

## Switch trigger to Plan B

Abandon the Tunnel/FastAPI route for this release if, by the architecture gate, either:
- no permanently free always-on VM/server plus Cloudflare-managed domain can be demonstrated, or
- the required public origin and Redis cannot be provided without a paid/trial-conversion service.

Plan B is the Worker + SQLite DO proof. If DO cannot satisfy the required provider connection and quota caps without recurring active duration or an outgoing socket that prevents hibernation, do not deploy it; retain a disabled WSS implementation until a compliant origin/provider exists.

## Status boundary

- Source-level Server Master lifecycle and regression coverage: previously CI-verified; this document does not re-run or re-certify those tests.
- Existing synthetic Worker proof: local synthetic protocol evidence only.
- Public origin, public WSS, Firebase production E2E, real provider payload, and Android end-to-end: not proven.
- Production readiness: NOT ACCEPTED.
- Gate 10: LOCKED.
- Stage 2–6: not authorized.
- Scanner Pair: not implemented in this batch.
- No deployment, no Cloudflare resource creation, no paid plan, no billing inspection, no Vercel deployment.
