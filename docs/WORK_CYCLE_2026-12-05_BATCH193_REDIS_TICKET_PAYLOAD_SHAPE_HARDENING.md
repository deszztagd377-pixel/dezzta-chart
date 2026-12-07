# Batch 193 — Redis WebSocket Ticket Payload Shape Hardening

Date: 5 December 2026  
PR: #20 — OPEN / DRAFT / UNMERGED  
Branch: `work/batch182-websocket-server-master-switch`  
Source patch commit: `c8b9157cd4c985dce21d442174e5a4c2ced436c9`  
Regression-test commit / exact CI head: `266d0df6d4fbe1bc7212f6bc67f4a58b16b5b220`  
CI run: [47539015267](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47539015267)

## 1. Scope and outcome

This batch continues the Stage 1 WebSocket security work from Batch 192. It does not repeat the ingress body-size cap, ticket Origin binding, canonical series binding, or Server Master implementation.

A narrow malformed-storage edge case was found in `RedisSharedGuard.consume_websocket_ticket()`: JSON decoding can succeed while the decoded value is not a JSON object. The previous code conditionally read `subject` and `purpose` for dictionaries, but later accessed `.get()` on the unvalidated value. A JSON array, scalar, or `null` could therefore escape the invalid-ticket path as an exception.

The parser now checks `isinstance(payload, dict)` immediately after decoding. Non-object JSON is rejected as an invalid one-time ticket. Because the Redis Lua consume script has already atomically deleted the ticket, malformed payloads remain consumed and cannot be retried.

## 2. Implemented changes

- `backend/app/shared_guard.py`: validate the decoded Redis ticket payload is a dictionary before reading any fields.
- `backend/tests/test_shared_guard.py`: add a parametrized regression test for JSON array, `null`, number, and string payloads. Each case asserts rejection and one-time removal from the fake Redis ticket store.
- No change to ticket TTL, digest-keying, atomic Redis consume, Origin binding, canonical-series binding, Firebase identity, entitlement policy, Server Master, or Seconds Timeframe policy.

## 3. Verification state

| Item | Status | Evidence |
|---|---|---|
| Source guard added | 🟢 | Commit `c8b9157cd4c985dce21d442174e5a4c2ced436c9` |
| Four malformed-shape test vectors added | 🟢 | Commit `266d0df6d4fbe1bc7212f6bc67f4a58b16b5b220` |
| Diff re-read | 🟢 | Exact commit patches inspected; only intended source/test files changed |
| PR #20 head synchronized | 🟢 | PR head re-read as `266d0df6d4fbe1bc7212f6bc67f4a58b16b5b220` |
| Exact-head CI | 🟡 | Run `47539015267` created for the exact head; latest observation was `pending`, with zero jobs exposed yet. No terminal conclusion is claimed. |
| Public WSS production acceptance | 🟡 | No public owner-controlled WSS endpoint or live provider stream has been proven |
| Gate 10 | ⏸️ | Locked until WebSocket Production reaches 100% and owner authorizes validation |

The CI run is the authoritative next verification. Do not mark the new regression tests green until the run reaches terminal SUCCESS and its job steps confirm the relevant test suite passed.

## 4. Five-lane engineering review

1. **Scope and definitions:** This patch addresses only malformed JSON value types in Redis ticket storage. It does not change the production ticket contract or accept anonymous identities.
2. **Research and evidence:** Redis ticket consumption uses a Lua GET+DEL operation, making consumption atomic. Python JSON decoding accepts arrays, strings, numbers and null as valid JSON values; therefore decoding success alone is not proof of the expected object shape.
3. **Architecture and security:** Ticket storage remains digest-keyed, short-lived and single-use. The patch preserves fail-closed behavior while classifying malformed payload shape as invalid authentication data rather than a Redis outage.
4. **Cost and quota:** No Cloudflare resource, Durable Object, Redis service, provider, deployment, or paid plan was created or activated. The test adds four local unit-test vectors and no recurring runtime work.
5. **Red-team and edge cases:** Covered shapes are array, null, number and string. Existing tests continue to cover malformed JSON text, wrong purpose, Origin mismatch, canonical-series mismatch, single-use consumption, and Redis outage behavior.

## 5. Production boundary and zero-cost controls

- Cloudflare Workers Paid remains disabled.
- No paid service, subscription, trial, provider, or deployment was activated.
- Databento live and historical flags remain disabled.
- No Vercel deployment was initiated.
- No billing settings were read or changed in this batch.
- Seconds timeframes remain disabled by default and require both the explicit enable flag and allowlist.
- The Cloudflare synthetic Worker/DO proof remains isolated and is not a production market-data source.
- No Scanner Pair or indicator implementation was started.
- No APK was packaged or released.

## 6. Stage and deadline

- Stage 1 remains active at the last accepted checkpoint: 30/40 provisional (75%). This small parser hardening patch does not add a Stage 1 acceptance point until its evidence is accepted.
- Gate 10 remains 0/10 and locked.
- Stage 2–6 remain locked by the agreed sequence.
- Target date: 24 December 2026; 19 calendar days remained on 5 December 2026.

## 7. Next execution order

1. Read run `47539015267` to terminal state and inspect the actual test/build job steps.
2. If the exact-head run succeeds, record the precise test count and terminal job result; do not infer production readiness from CI.
3. Continue the next open Stage 1 item from the acceptance matrix without redoing completed ingress-body or ticket-Origin work.
4. Keep public WSS activation blocked until a no-cost reachable origin, lawful real provider source, Firebase/entitlement parity, durable shared state, and external WSS/device acceptance are all proven.

**Conclusion:** The malformed Redis ticket-value edge case is hardened and regression vectors are committed. CI was still pending at the time this report was written. WebSocket Production is not 100%, Gate 10 is not open, and no release or paid action occurred.
