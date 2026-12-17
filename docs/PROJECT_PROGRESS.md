# AUTHORITATIVE LIVE CHECKPOINT — Batch 297 (13 December 2026)

**Verified source/test HEAD:** `2193a41a9ce17973f2f8ca66e5a801b47e4f6147`  
**Branch:** `work/cloudflare-native-backend`  
**PR:** #66 OPEN, DRAFT, unmerged; base `work/biquote-live-timestamp-guard`.

## Exact-HEAD CI closure — 2193a41

All three required workflows were re-read against the exact source/test HEAD:

- Automated Tests push run [49081833945](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49081833945): terminal **SUCCESS**, Test and Build job 60/60 completed steps successful.
- Automated Tests PR run [49081837418](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49081837418): terminal **SUCCESS**, Test and Build job 60/60 completed steps successful.
- Android Debug APK push run [49081833952](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49081833952): terminal **SUCCESS**. Artifact size 14,873,563 bytes; SHA-256 `ad84f535b3e3080bb283207e16852a7f631b22d471048663c1f7d40002b21f37`; expiry 20 December 2026. This is a CI debug APK only, not a Stage-6 release APK or proof of physical-device installation.

The Automated Tests runs completed frontend tests/type-check/build, secret scans, Cloudflare ingress/DO/D1 contract tests, synthetic workerd proof, Durable Object hibernation/alarms/per-series isolation, isolated Python ASGI/WebSocket tests, backend tests, bounded synthetic ACK/outbox/metrics benchmarks, backend dependency audit, container build/smoke test and image scan. The benchmark data is synthetic/local and is not production load evidence.

## WebSocket source and lifecycle audit

- `OhlcvHub.activeSockets()` is the sole direct `getWebSockets()` access. Lifecycle paths use it to exclude CLOSED sockets before attachment reads while retaining CLOSING sockets.
- Regression tests cover CLOSED-socket filtering, internal stop, alarm handling and authentication/ACK alarm refresh.
- Owner OHLCV control authenticates Firebase identity and checks the configured owner UID. Enabling is fail-closed unless provider approval, provider terms, ingest secret and active catalogue are present.
- Disabling persists OFF first, requests global Durable Object shutdown, and returns an error unless drain reports `stopped=true` and `remaining=0`.
- Public ingress and origin source reject credential query parameters and redirects, require a real upstream WebSocket handshake (HTTP 101 plus a WebSocket object), and reject unexpected upgrades.
- Current configured capacity is bounded (15 active sockets per OHLCV Durable Object and 10 consumers per series); these are implementation limits, not proof of multi-user production soak or account-wide capacity.

## Acceptance status — not 100% production-ready

The exact-HEAD CI is green, but WebSocket Production acceptance remains **INCOMPLETE**. The following are still unproven or blocked:

1. No externally reachable production WSS/TLS endpoint or live HTTP 101 handshake has been accepted. Public `workers.dev` and public route activation remain intentionally disabled.
2. No real provider ingestion/data delivery has been accepted. OHLCV approval and provider-terms flags remain false; provider mappings, instrument catalogue and entitlement rows were empty at the last live D1 read.
3. No physical Android installation/reconnect/background/foreground lifecycle acceptance or multi-client production soak has been completed.
4. Account-wide Cloudflare billing/usage remains unverified because Billing Read authorization returned 403. Worker `usage_model: standard` does not establish a Free plan or zero-cost guarantee.
5. The DO estimated SQL-write guard is not an account-wide Workers/DO/D1 usage meter. It must not be represented as a global billing cap.

## Controls and next gates

- BIQUOTE and OHLCV Server Master live controls remain OFF; no provider or stream is active.
- `OHLCV_SOURCE_APPROVED=false` and `OHLCV_PROVIDER_TERMS_VERIFIED=false`.
- No deployment, DNS/public-hostname activation, secret creation, D1 seed, billing mutation, PR merge, stage transition or final APK release was performed.
- Stage 1 remains IN PROGRESS; Gate 10 remains LOCKED. Stages 2–6 remain gated.
- Continue with read-only cost/topology verification and remaining acceptance evidence. Do not enable public ingress or provider flow until zero-cost, terms, catalogue, authentication, origin, quota and owner-control prerequisites are independently verified.
- This checkpoint is documentation-only. The documentation commit creates a new repository HEAD and its own CI must be checked separately; the three CI results above apply to source/test HEAD `2193a41a` only.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 296 (13 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Verified source/test HEAD before this documentation update:** `cacd74b34313d25b8135778c7d37df480768534e`  
**PR:** #66 OPEN, DRAFT, unmerged.

## Exact-HEAD CI closure — cacd74b

All three required workflows were re-read against the exact source/test HEAD `cacd74b34313d25b8135778c7d37df480768534e` and are terminal SUCCESS:

- Android Debug APK push run [49076713446](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076713446) — SUCCESS.
- Automated Tests push run [49076713439](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076713439) — SUCCESS; Test and Build job completed.
- Automated Tests PR run [49076718782](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076718782) — SUCCESS; Test and Build job completed.

The APK result is a CI debug artifact, not the Stage-6 release APK and not proof of physical-device installation or lifecycle acceptance. CI success does not establish live provider ingestion or public WSS acceptance.

## Binance / OHLCV source audit

Read-only repository audit of the exact branch HEAD found:

- No Binance-specific source file, package dependency, provider adapter, or integration test exists in the repository.
- `backend/app/databento_ohlcv.py` is a pure Databento record normalizer. It is not a Binance adapter and is not wired as a Cloudflare-native upstream provider.
- `cloudflare/native-backend/ohlcv-hub.mjs` implements the authenticated ingest/data-plane interface. `/internal/ohlcv/ingest` validates and persists already-normalized provider-origin bars; it does not fetch from Binance or any other upstream.
- The Cloudflare OHLCV protocol currently enforces `seriesType: "contract"` and its identity includes provider-specific dataset, publisher and instrument IDs. A Spot symbol cannot be inserted by inventing or reusing contract identity values. Any future Spot educational-chart support requires an explicit, versioned identity/mapping design and tests; do not silently relabel Spot symbols as contracts.
- The official Binance JS connector is a separate Node.js SDK with a Node.js 22.12+ prerequisite. Cloudflare Workers supports a subset of Node.js APIs; compatibility-date defaults do not prove every SDK transport/runtime behavior works. Do not add the SDK or a dependency merely because it is official.
- No Binance API key, secret, account endpoint, order endpoint, Futures endpoint, or trading execution path is required or approved for the neutral chart-data scope.

## Approval and cost controls retained

- `OHLCV_SOURCE_APPROVED=false`.
- `OHLCV_PROVIDER_TERMS_VERIFIED=false`.
- OHLCV Server Master remains OFF; no provider adapter/session is active.
- The ingest endpoint remains an interface only. Do not set either approval flag true because a provider was selected or an SDK exists.
- Automatic account-wide daily Usage Guard remains NOT IMPLEMENTED / NOT ACCEPTED. The Durable Object's estimated SQL-write guard is not an account-wide Workers/DO/D1 billing meter.
- Cloudflare account-wide ZERO COST remains UNVERIFIED because the connected authorization lacks Billing Read.
- No source code, production setting, secret, D1 data, DNS, deployment, billing setting, provider activation, Server Master state, PR merge, stage transition, or APK release was changed in this audit.

## Next engineering boundary

Continue only with evidence-based neutral transport, authentication, lifecycle, data-contract and cost-safety work. Before any upstream source integration, define and test a provider-specific mapping that matches the canonical protocol without fabricated identities, verify applicable data-use terms, confirm runtime compatibility and request limits, and keep all approval flags and Server Master OFF until every prerequisite is independently evidenced.

**Stage 1 remains IN PROGRESS. Gate 10 remains LOCKED. Stages 2–6 remain gated. Production WSS and final APK release are not accepted.**

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 295 (13 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Source/test HEAD:** `3cceb8bc48ef2a9031da7df83e3423585ab6459e`  
**PR:** #66 OPEN, DRAFT, unmerged.

## Batch 294 test-fixture correction

The first Automated Tests PR run on predecessor source/test HEAD `a4dbefde91584701f57689ad3f9d4299147c9a4e` exposed one runtime-test fixture that still expected the old one-query cleanup behavior. The production change deliberately adds a second D1 read to verify that the lease row is absent, and re-reads Durable Object storage after deletion. The old fixture did not model either verification step.

Updated `quote-hub.runtime-test.mjs` to:
- model the persisted Durable Object lease being removed;
- model the D1 lease disappearing after DELETE;
- assert the D1 DELETE and verification SELECT;
- assert the returned cleanup result is explicitly confirmed.

This is a test-fixture correction aligned with the new acceptance contract; it does not weaken or bypass the failed check.

## Exact-HEAD CI — 3cceb8b

The following workflows were created for exact HEAD `3cceb8bc48ef2a9031da7df83e3423585ab6459e` and were **PENDING** at checkpoint capture:

- Automated Tests push run [49076626493](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076626493).
- Automated Tests PR run [49076629500](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076629500).
- Android Debug APK run [49076626467](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076626467).

The predecessor push Automated Tests run [49076426517](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076426517) was cancelled and is not a pass. The predecessor PR run [49076432150](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076432150) had a failure in the Durable Object runtime test because of the outdated fixture described above. No passing CI result is claimed for the new HEAD until all required runs are terminal and re-read.

## Acceptance boundary

No production deployment, DNS/hostname activation, secret or billing mutation, provider activation, Server Master toggle, PR merge, stage transition, or final APK release was performed. The two OHLCV approval/terms flags remain false. Automatic daily Usage Guard remains not implemented. Stage 1 and Gate 10 remain open.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 294 (13 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Source/test HEAD:** `a4dbefde91584701f57689ad3f9d4299147c9a4e`  
**PR:** #66 OPEN, DRAFT, unmerged.  
**Scope:** neutral Server Master shutdown correctness and lease-cleanup verification. No provider activation, trading logic, public endpoint activation, production deployment, billing mutation, or live Server Master toggle.

## Exact source changes

The following source/test changes were committed in Batch 294:

- `quote-hub.mjs`: `clearActiveHub()` now returns explicit cleanup status instead of silently swallowing storage/D1 failures. It verifies the matching D1 lease is absent after deletion and verifies the Durable Object `activeHubLease` record is absent after deletion.
- Lease-token mismatch between in-memory and persisted lease now fails closed and does not attempt to delete an ambiguous lease.
- `stopUpstream()` returns explicit local upstream-close request/failure state and lease-cleanup status.
- `/internal/stop` returns a structured result and HTTP 503 when downstream close requests fail, the local upstream close request fails, or lease cleanup is unconfirmed.
- `worker.mjs`: owner Server Master OFF now parses and validates the shutdown result. HTTP 200 alone is no longer accepted as proof. An unconfirmed result returns `server_disabled_stop_unconfirmed` with HTTP 503. The persisted Server Master state is set OFF before requesting shutdown, preserving fail-closed behavior.
- `quote-hub.node-test.mjs`: tests successful D1 + Durable Object lease deletion, D1 deletion failure and mismatched lease tokens.
- `worker.node-test.mjs`: tests that HTTP 200 without confirmed lease cleanup is rejected by the owner endpoint.

**Important limit:** WebSocket `close()` is a close request, not proof that the remote peer completed a close handshake. The API reports close requests and local state; it does not claim peer-side closure was independently observed.

## Exact-HEAD CI

At exact source/test HEAD `a4dbefde91584701f57689ad3f9d4299147c9a4e`, the following push workflows were created and were **PENDING** at checkpoint capture:

- Automated Tests run [49076426517](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076426517).
- Android Debug APK run [49076426494](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/49076426494).

No CI success is claimed until both runs are terminal and read back against the exact SHA. The APK workflow is debug packaging only, not a final release or proof of physical-device installation.

## Configuration flags — do not conflate provider gates

- `BIQUOTE_SOURCE_APPROVED=true` in the production manifest.
- `OHLCV_SOURCE_APPROVED=false`.
- `OHLCV_PROVIDER_TERMS_VERIFIED=false`.
- Test manifest deliberately keeps provider approval flags false for fail-closed tests.

The two OHLCV flags remain false because their provider approval and terms verification have not been evidenced. Do not change either to true without the required proof.

## Cost, live controls and acceptance

- This batch made no production deployment, provider activation, DNS/hostname activation, billing change, secret mutation, or Server Master toggle.
- WebSocket Server Master and OHLCV Server Master live D1 controls remain OFF per the last read; no live state change was made in this batch.
- Account-wide Cloudflare ZERO COST remains UNVERIFIED by API because the connected Cloudflare authorization lacks Billing Read. The user-reported Workers Free dashboard status is not a substitute for account-wide billing evidence.
- Automatic daily Usage Guard remains NOT IMPLEMENTED. Manual owner Server Master and an independent quota guard are separate controls.
- Stage 1 remains IN PROGRESS; Gate 10 remains LOCKED; no WSS 100%, stage completion, PR merge or final APK release is claimed.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 293 (12 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Verified source/documentation HEAD before this checkpoint:** `e837ac85081bc930b060eb984a30502d443b694b`  
**PR:** #66 OPEN, DRAFT, unmerged; head `e837ac85081bc930b060eb984a30502d443b694b`; base `work/biquote-live-timestamp-guard`.  
**Scope:** neutral transport/security, CI artifact verification, Android debug packaging integrity and project checkpoint reconciliation. No trading-data or market-analysis implementation is included.

## Exact-HEAD CI closure — e837ac8

All three relevant workflows were re-read against the exact SHA `e837ac85081bc930b060eb984a30502d443b694b`:

- Automated Tests push run [48988583049](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48988583049) — terminal **SUCCESS**.
- Automated Tests PR run [48988587415](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48988587415) — terminal **SUCCESS**, 60/60 job steps completed, no failed steps.
- Android Debug APK run [48988582972](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48988582972) — **SUCCESS**; debug APK artifact uploaded. Optional preview-publication job was **SKIPPED** by its explicit opt-in condition.

The CI results validate repository tests/build only. They do not establish public WSS reachability, a production HTTP 101 handshake, provider/data-plane operation, or Android physical-device lifecycle acceptance.

## Artifact integrity and container scan — direct artifact inspection

Downloaded the exact-run GitHub Actions artifacts and inspected their contents locally:

- Android artifact ID `16623075829`, archive contains `app-debug.apk`, `app-debug.apk.sha256`, and `build-provenance.txt`.
- Provenance identifies source SHA `e837ac85081bc930b060eb984a30502d443b694b`, source ref `refs/heads/work/cloudflare-native-backend`, run ID `48988582972`, package ID `com.dezzta.chart`, and artifact type `debug`.
- Recomputed APK SHA-256: `7b9dc79f4b7c6e517db8a6552a33763ec4d006155d843515b22da392fac907df`; it exactly matches the checksum file.
- Artifact size reported by GitHub: 14,873,676 bytes; expiry: 19 December 2026.
- This is a CI **debug** APK, not a final release and not proof of installation or runtime on the target phone. The Android workflow generates a temporary Capacitor wrapper during CI; device lifecycle acceptance remains unproven.

Trivy report artifact ID `16623370449` was downloaded and parsed. It identifies image `dezzta-chart-backend:ci`, Alpine 3.24.4, image digest `sha256:475132dfaf3665b69ca13da5eee08d0758d93fc8dfe5b16f376e9d639c7a5bfb`. The report contains two result targets (Alpine OS packages and Python packages): **0 reported vulnerabilities** across both, with 0 reported misconfigurations and 0 reported secrets in those result records. This is limited to that scanned image/report and does not mean the whole application or infrastructure is vulnerability-free.

## Repository governance and access limitation

- PR #66 remains OPEN, DRAFT and unmerged. Its current base is `work/biquote-live-timestamp-guard`; no retarget or merge was performed.
- A read-only request to the branch-protection endpoint returned HTTP 403 (`Resource not accessible by integration`). Therefore branch-protection state is **UNVERIFIED**. Do not state that protection is disabled or enabled until an authorized read is available.
- No repository setting, workflow permission, source code, deployment, DNS, secret, billing setting or Cloudflare live control was changed in this batch.

## Cloudflare and production acceptance boundary

Inherited latest live reads remain the governing evidence until rechecked with authorized access:

- The three Workers have internal Service Bindings in the intended chain; their public `workers.dev` endpoints remain disabled and no custom domain/route was recorded.
- DNS Zones API previously returned zero zones.
- Billing subscriptions, spend policies and billing usage previously returned HTTP 403 because the connection lacks `billing:read`. Account-wide plan and ZERO COST therefore remain **UNVERIFIED**.
- Server Master implementation remains owner-confirmed successful; both live controls remain OFF. Do not reimplement or toggle them.
- No public hostname activation, DNS change, Worker deployment, paid-resource mutation, secret change, or billing mutation was performed.

Production WSS remains **NOT ACCEPTED**. External TLS/WSS HTTP 101, authorized live transport proof, authenticated end-to-end behavior, Android physical-device runtime/lifecycle, revocation, multi-client soak and measured quota headroom remain unproven. Public activation stays within the existing Stage 6 authorization boundary.

## Stage status and next execution boundary

- Stage 1: **IN PROGRESS**; inherited provisional score 30/40, not re-scored by this batch.
- Gate 10: **0/10 LOCKED**.
- Stages 2–6: remain gated; no new stage or gate is introduced.
- Preserve green CI and artifact-integrity evidence. Continue only with neutral transport, authentication, security, lifecycle and release-integrity work.
- Do not claim WSS 100%, account-wide ZERO COST, Gate 10 completion, Stage 1 completion, or final APK readiness without the missing direct acceptance evidence.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 292 (12 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Verified branch HEAD:** `5ef9a78dcc99c6678df0895f695a6a3d4b662e42`  
**PR:** #66 OPEN, DRAFT, unmerged.  
**Scope:** neutral WebSocket transport, ingress/origin security, CI and release-integrity evidence only. No trading-data feed or market-analysis implementation is included in this checkpoint.

## Exact-HEAD CI closure

GitHub run metadata and job steps were re-read. All three workflows are terminal SUCCESS on the exact branch HEAD above:

- Automated Tests push run [48987721530](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48987721530) — SUCCESS; 53 executed main steps and all post-job cleanup steps completed successfully.
- Automated Tests PR run [48987728887](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48987728887) — SUCCESS; 53 executed main steps and all post-job cleanup steps completed successfully.
- Android Debug APK run [48987721428](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48987721428) — SUCCESS; APK assembly, identity/signature/checksum verification, provenance manifest and artifact upload completed. The optional preview-publish job was SKIPPED as designed.

The Automated Tests include secret-history scanning, dependency audits, ingress/origin contract tests, D1 and Durable Object tests, local workerd/ASGI/WebSocket contract tests, frontend/backend tests, container build/smoke test and vulnerability scanning. Synthetic Worker and benchmark steps remain synthetic evidence, not production traffic proof. The APK is a CI debug artifact, not a final release and not proof of physical-device installation/runtime.

## Neutral WebSocket transport source/test audit

The following files were read at this exact HEAD:

- `cloudflare/production-ingress/worker.mjs` and `worker.node-test.mjs`
- `cloudflare/origin/worker.mjs` and `worker.node-test.mjs`
- `cloudflare/public-wss/worker.mjs`, its test and Wrangler manifest

Verified source/test properties:

- The public WSS entrypoint delegates to the canonical production ingress implementation.
- Ingress and Origin require a real upstream WebSocket upgrade: HTTP status 101 plus a non-null WebSocket object. Ordinary HTTP responses and incomplete handshakes fail closed with 502.
- HTTP redirects and unexpected protocol upgrades are rejected; redirect Location details are not exposed.
- Service Binding handshake forwarding is explicitly tested, including preservation of the actual 101 response.
- Malformed or unavailable Service Bindings fail closed and do not silently fall back to a legacy public origin URL.
- Route/method/query allowlists, credential-in-query rejection, spoofed proxy-header stripping, bounded control request bodies and private ingress manifest settings have contract tests.
- The relevant tests passed in both exact-HEAD Automated Tests workflows.

This is strong source/isolated-runtime contract evidence. It does not prove an external client can reach a public hostname, nor does it prove a live public TLS handshake.

## Cloudflare zero-cost and public-endpoint boundary

Read-only Cloudflare checks on this continuation:

- DNS Zones API returned zero zones.
- Billing spend policies, subscriptions and billing usage returned HTTP 403 because the connected Cloudflare authorization does not include `billing:read`.
- Account-wide plan, spend policies and current billable usage therefore remain **UNVERIFIED**. Do not interpret the observability free-tier quota as proof that every Cloudflare product is free.
- No DNS zone, public route, custom domain or public WSS hostname was created or activated.
- No deployment, billing mutation, paid-resource mutation, secret change, Server Master change or production observability change was performed.

## Acceptance and stage status

- Stage 1 remains **IN PROGRESS**; inherited provisional score 30/40, not re-scored by this batch.
- Gate 10 remains **0/10 LOCKED**.
- Stages 2–6 remain gated; no new stage or gate is introduced.
- WSS production acceptance remains **NOT COMPLETE**. External TLS/WSS HTTP 101, authorized live transport proof, physical Android installation/runtime, lifecycle/revocation, multi-client soak and measured quota headroom remain unproven.
- Server Master implementation remains owner-confirmed successful; do not reimplement it.
- Public hostname remains subject to the existing Stage 6 activation window.
- No PR merge, stage transition or final APK release is claimed.

## Next execution boundary

Preserve the exact-HEAD green results. Continue only with neutral transport, authentication, security, lifecycle and release-integrity checks. Account-wide ZERO COST cannot be certified until read-only billing access is available. Do not activate public ingress early or change live settings without the existing authorization and cost review.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 289 (12 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**PR:** #66 OPEN, DRAFT, unmerged.  
**CI-validated source HEAD before this documentation update:** `d40b2f93f3d51cae2e4b44a56338a0df54211bf4`. The checkpoint itself is a subsequent documentation-only commit; runtime source is unchanged.  
**Runtime/code-test baseline:** `0f35f10aabb16daf463118cfb94dc85523d53aa8`; Batch 288/289 checkpoint work is documentation-only and adds no runtime code.

## Exact-HEAD CI closure

GitHub run metadata and every job step were re-read. All three workflows are terminal SUCCESS on exact HEAD `d40b2f93f3d51cae2e4b44a56338a0df54211bf4`:

- Automated Tests PR run [48986132505](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48986132505) — SUCCESS; all 58 job steps completed successfully.
- Automated Tests push run [48986124001](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48986124001) — SUCCESS; all 58 job steps completed successfully.
- Android Debug APK run [48986124014](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48986124014) — SUCCESS; APK build, identity/signature/checksum and provenance steps completed.

The Automated Tests runs include secret-history scanning, dependency audits, ingress/origin contract tests, D1 and Durable Object tests, local workerd/ASGI/WebSocket contracts, backend/frontend tests, container build/smoke test and vulnerability scanning. Synthetic Worker and benchmark steps remain synthetic evidence, not production traffic proof.

The exact-head Android artifact is `dezzta-chart-android-debug-apk`, artifact ID `16621567258`, size 14,873,670 bytes, SHA-256 `3c8d7c8fe040296366a9d5295e7e4aa7ffb14ece7dd55ca2cc683d5d47f7663c`, expires 19 December 2026. It is a CI debug APK only—not a final release and not proof of installation/runtime on the user's Android device. Preview release publish was not executed.

## Stage and production acceptance status

- Stage 1: **IN PROGRESS**, inherited provisional 30/40; no stage credit awarded by this documentation-only batch.
- Gate 10: **0/10 LOCKED**.
- Stages 2–6: remain gated; none is declared SUCCESS.
- WSS production acceptance: **NOT COMPLETE**. External TLS/WSS HTTP 101, authorized live data-plane proof, physical Android installation/runtime, lifecycle/revocation, multi-client soak and measured quota headroom remain unproven.
- Server Master implementation remains owner-confirmed successful; both live controls remain OFF. Do not reimplement.
- Public hostname remains OFF until the authorized Stage 6 test window.
- Account-wide ZERO COST remains **UNVERIFIED** because the Cloudflare connection lacks `billing:read`; the observability free-tier quota is not proof of account-wide plan/billing status.
- No deployment, DNS/hostname activation, billing mutation, paid-resource mutation, Server Master change, PR merge, stage transition or final APK release was performed.

## Next execution boundary

Preserve exact-head CI green. Continue only with neutral app transport, authentication, security, lifecycle and release-integrity checks. Keep public ingress disabled until the authorized Stage 6 test window and do not change live observability settings without a verified billing review. Never claim WSS 100%, Gate 10, or Stage 1 completion without the required external and device-level evidence.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 288 (12 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**PR:** #66 OPEN, DRAFT, unmerged.  
**Branch HEAD at audit:** `0fb29ff2c8feff9fe13c16c1579ae4ce2a90e542`.  
**Runtime/code-test baseline:** `0f35f10aabb16daf463118cfb94dc85523d53aa8`; Batch 284 added Firebase verifier tests, and Batch 284/288 documentation commits did not change runtime code.

## Exact-HEAD CI and APK artifact

All three workflows were re-read from GitHub and are terminal SUCCESS on exact branch HEAD `0fb29ff2c8feff9fe13c16c1579ae4ce2a90e542`:

- Automated Tests PR run [48984186459](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48984186459) — job and all executed steps SUCCESS.
- Automated Tests push run [48984182649](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48984182649) — job and all executed steps SUCCESS.
- Android Debug APK run [48984182621](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48984182621) — job and all executed steps SUCCESS.

The Automated Tests runs include Gitleaks/history scan, dependency audits, ingress/origin contract tests, D1 and Durable Object tests, local workerd/ASGI/WebSocket contract tests, backend/frontend tests and build. Explicitly synthetic Worker and benchmark steps remain synthetic evidence, not production traffic proof.

The exact-head Android artifact is `dezzta-chart-android-debug-apk`, artifact ID `16621320376`, size 14,873,667 bytes, SHA-256 `ebabc28daa8a2f1597aa66b8b6b545bad96c5dbc524ea5caa26c3ad1c41bc781`, expires 19 December 2026. It is a CI debug APK only—not a final release and not proof of installation/runtime on the user's Android device. Preview release publish was not executed.

## Cloudflare live read

Read-only architecture reads at 14:31 UTC confirm Public WSS → Origin → Native Backend Service Bindings. Native Backend is connected to D1 and the `BiquoteQuoteHub` and `OhlcvHub` Durable Object namespaces. All three Workers have `workers.dev` disabled; preview URLs are disabled. No public TLS/WSS handshake can be performed while the hostname remains disabled. This is consistent with the existing Stage 6 activation boundary.

Native Backend live observability remains a configuration-drift item: prior settings read showed `redact_query_string:false` and 100% sampling, while the checked-in manifest sets query redaction true and trace sampling 10%. Persistence is false. Public WSS and Origin have logs/traces disabled in the latest architecture read; Native Backend reports logs/traces enabled. Do not enable persistence or change production settings without a cost/security review.

Account-wide ZERO COST remains UNVERIFIED. The Cloudflare connection lacks `billing:read`; prior subscription, spend-policy and billing-usage reads returned 403. The observability free-tier limit is not proof of account-wide free status or absence of other billable products. No billing, deployment, DNS, secret, provider, D1, Server Master or Worker setting mutation was performed in this batch.

## Acceptance and stage status

- Stage 1: **IN PROGRESS**, provisional 30/40 inherited; no score awarded by this batch.
- Gate 10: **0/10 LOCKED**.
- Stages 2–6: remain gated; none is declared SUCCESS.
- WSS production acceptance: **NOT COMPLETE**. External TLS/WSS HTTP 101, authorized live data-plane proof, Android physical installation/runtime, lifecycle/revocation, multi-client soak and measured quota headroom remain unproven.
- Server Master implementation remains owner-confirmed successful; both live controls remain OFF. Do not reimplement.
- Public hostname remains OFF until the authorized Stage 6 test window.
- No final APK release, PR merge, stage transition or account-wide ZERO COST claim.

## Next execution boundary

Preserve exact-head CI green. Continue only with neutral app transport, authentication, security, lifecycle and release-integrity checks. Do not activate public ingress early or change live observability settings without verified billing access and an explicit safe change plan. Keep the six-stage deadline target visible, but never mark a stage successful without its own acceptance evidence.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 284 (12 December 2026)

**Active branch / PR:** `work/cloudflare-native-backend`; PR #66 OPEN, DRAFT, unmerged.  
**Verified code/test HEAD:** `0f35f10aabb16daf463118cfb94dc85523d53aa8`.

## Exact-HEAD CI closure

All three configured workflows for this HEAD are terminal SUCCESS:

- Automated Tests PR run [48983576317](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48983576317) — 59/59 steps.
- Automated Tests push run [48983570931](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48983570931) — 59/59 steps.
- Android Debug APK run [48983570903](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48983570903) — 22/22 steps. Artifact: `dezzta-chart-android-debug-apk`, 14,873,671 bytes, expires 19 December 2026. Debug CI artifact only; not final release or physical-device acceptance.

Batch 284 added four focused Firebase verifier tests to `cloudflare/native-backend/worker.node-test.mjs`: valid RS256 token/account, disabled account, revoked session via `validSince`/ `auth_time`, and invalid signature rejected before account lookup. The updated test file was read back from GitHub. The D1 backend test step and complete backend test step passed in both Automated Tests runs. No production Worker runtime code changed in this batch.

## Read-only Cloudflare live topology and DNS status

Cloudflare API architecture reads at 14:09–14:10 UTC confirmed the deployed `dezzta-chart-public-wss`, `dezzta-chart-wss-origin`, and `dezzta-chart-native-backend` Workers and their Service Binding chain. Native Backend is attached to the existing D1 database and the `BiquoteQuoteHub` and `OhlcvHub` Durable Object namespaces.

The public WSS Worker has `workers.dev` disabled. No public route or custom domain was returned for the Worker. Thus internal Service Binding topology exists, but there is no active public hostname/route to prove external TLS or WSS HTTP 101. DNS/custom-domain activation remains deferred to the authorized Stage 6 test window; DNS alone will not close Gate 10.

The repository manifests keep `workers_dev:false` and `preview_urls:false` for public WSS, Origin and Native Backend. No deployment, DNS change, route/domain activation, secret mutation, provider approval, D1 seed, Server Master change, Vercel deployment, or paid-resource mutation was performed.

## Observability configuration drift / cost guard

Read-only Worker settings show Native Backend observability enabled, with logs and traces `persist:false`; active API settings report 100% sampling and `redact_query_string:false`. The checked-in Native Backend manifest sets `redact_query_string:true` and trace sampling to 10%; logs sampling is not explicitly set in that manifest. This is a deployed-settings/source-manifest discrepancy to reconcile before any authorized deployment. Since persistence is currently false, this read does not establish persisted Cloudflare log/trace ingestion. Cloudflare documentation says persisted observability data contributes to ingestion/storage billing from 1 December 2026; Free stops ingestion at its daily allowance, while Paid continues with overage charges. Do not enable persistence or external destinations without a quota/cost review.

All three deployed Workers report `usage_model: standard`. This is a cost-review flag, not conclusive proof of the account's plan. The Cloudflare API connection lacks `billing:read`: account subscriptions, spend policies and billing usage returned HTTP 403; account entitlements returned an empty list. Therefore account plan, Workers Paid status, spend policies, and current billable usage remain **UNVERIFIED**. Do not claim the whole Cloudflare account is proven ZERO COST. No billing or usage-model mutation was made.

## Stage and acceptance status

- Stage 1: **IN PROGRESS**, inherited provisional 30/40; no new stage credit awarded by Batch 284.
- Gate 10: **0/10 LOCKED**.
- Stage 2: not opened; Stages 3–6 remain gated.
- WSS production acceptance: **NOT COMPLETE**. Missing external proof includes public TLS/WSS HTTP 101, authorized data-plane delivery, physical Android installation/runtime delivery, lifecycle/revocation, multi-client soak, and measured quota headroom.
- Server Master implementation remains owner-confirmed successful; both live controls remain OFF. Do not reimplement or reclassify as missing.
- Public `workers.dev` remains OFF until authorized Stage 6 testing.

## Next execution order

1. Preserve this exact-head CI green result; no repeated source/test work unless a regression or new evidence requires it.
2. Obtain read-only `billing:read` access before claiming account-wide zero-cost status; inspect plan, spend policies, and usage without changing them.
3. Reconcile observability manifest/deployed settings and confirm persistence/destination behavior before any future deployment.
4. Keep public DNS/custom domain and Worker hostname activation gated until Stage 6.
5. Continue neutral transport/auth/lifecycle acceptance only. Do not claim Gate 10 or WSS 100% until external tests and physical-device evidence exist.

**ZERO COST discipline:** no paid service, deployment, billing mutation, or provider activation was performed in Batch 284. Account-wide billing remains unverified. No merge, stage transition, or final APK release is claimed.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 282 (12 December 2026)

**Active branch / PR:** `work/cloudflare-native-backend`; PR #66 OPEN, DRAFT, unmerged.
**Current branch HEAD before this checkpoint update:** `14b6a8c5225c5f073f314cca32f78eab72a330f5`.
**Latest verified APK CI on that HEAD:** Android Debug APK run #48982303171 — SUCCESS. Build, package identity/signature/checksum verification and provenance/artifact steps completed. This is a CI debug artifact, not final release or physical-device acceptance.
**Automated Tests on that HEAD:** PR run #48982308200 and push run #48982303223 were both IN_PROGRESS at the latest poll. Do not inherit SUCCESS from an older SHA.
**Latest reports:** [Batch 281 CI and transport audit](STAGE1_BATCH281_MULTIWORK_CI_TRANSPORT_AUDIT_2026-12-12.md); [Batch 280 WSS reconciliation](STAGE1_BATCH280_MULTIWORK_WSS_RECONCILIATION_2026-12-12.md).
**Source audit:** Public ingress and origin source require an actual RFC 6455 upgrade (101 + WebSocket object), reject redirects and credential query parameters, and fail closed when origin/backend prerequisites are absent. Native backend has bearer validation, Origin allowlisting, short-lived hashed tickets and owner UID checks. These are source/test findings only; no external handshake or live stream has been proven.
**Repository metadata:** PR body and older checkpoint sections previously carried stale source SHAs. This top checkpoint supersedes those historical references; the actual PR head must always be read from GitHub before work.
**Cloudflare controls:** Public `workers.dev` remains OFF pending authorized Stage 6 testing. Both Server Master controls remain OFF; their implementation is already owner-confirmed successful and is not a missing task. No DNS, secret, deployment, provider approval, D1 seed, billing or paid-resource mutation was made.
**ZERO COST:** no deployment or paid resource was used in this batch. Account-wide billing and product entitlements remain unverified; do not claim they are proven.
**Stage 1:** IN PROGRESS; provisional 30/40 unchanged. **Gate 10:** 0/10 LOCKED. Stages 2–6 remain gated. No WSS 100% production-acceptance claim.
**Unproven acceptance:** public TLS/WSS HTTP 101, approved production data delivery, Android physical installation and runtime delivery, app lifecycle/revocation, multi-client soak and measured quota headroom.
**Next:** complete exact-HEAD Automated Tests for `14b6a8c...`; then reconcile checkpoint references and continue ordered, neutral transport/auth/lifecycle validation. No stage transition or release until its acceptance evidence exists.

---

# AUTHORITATIVE LIVE CHECKPOINT — Batch 280 (12 December 2026)

Detailed evidence: [Batch 280 multi-work WSS reconciliation](STAGE1_BATCH280_MULTIWORK_WSS_RECONCILIATION_2026-12-12.md).

- **Active branch / source HEAD:** `work/cloudflare-native-backend` / `68275723f91584d49dd0579eae6aaf959b2d1760`; PR #66 remains OPEN, DRAFT and unmerged.
- **Exact-HEAD CI:** Automated Tests runs 48980137244 and 48980131778 SUCCESS; Android Debug APK run 48980131765 SUCCESS. CI/build is not production WSS or physical-device acceptance.
- **Live topology:** Public WSS → Origin → Native Backend Service Bindings are installed; Native Backend is connected to D1 and both Durable Object namespaces. Public WSS `workers.dev` hostname remains disabled; no custom domain is configured.
- **DNS finding:** a custom domain is not required for `workers.dev`; hostname is deliberately held OFF until the controlled Stage 6 APK test. DNS is not the current blocker.
- **Source finding:** Public ingress and Origin enforce real RFC 6455 upgrade (101 + WebSocket object). Native Backend implements `/ws/market-data` to `OhlcvHub`, but this does not prove external handshake or live data.
- **Remaining blockers:** owner UID absent; provider approval and terms flags false; ingest sender/receiver secret pairing not configured; D1 instrument/mapping/entitlement rows empty in the prior live read; public handshake, real provider frames, APK delivery/lifecycle and multi-client soak remain unverified.
- **BIQUOTE:** adapter code handles indicative bid/ask quotes; it does not provide OHLCV/traded volume. Source approval remains OFF.
- **Server Master:** implementation remains owner-confirmed successful; do not repeat or mark missing. Current live controls remain OFF.
- **Stage 1:** 30/40 provisional, unchanged. **Gate 10:** 0/10 LOCKED. No Stage 2 transition.
- **ZERO COST:** no deployment, paid resource, DNS purchase, secret, provider approval, data seed, Server Master or billing mutation. Account-wide billing remains unverified.

No WSS 100% production-acceptance claim and no stage score/point awarded by this batch.

---

# LIVE CONFIGURATION CORRECTION — Batch 279 addendum (12 December 2026)

Detailed evidence: [Batch 279 live WSS reconciliation](STAGE_STATUS_2026-12-12_BATCH279_FULL_ACCESS_LIVE_WSS_RECONCILIATION.md).

- Public WSS `workers.dev` subdomain was found enabled despite the committed Stage 6 privacy gate. It has now been set to `enabled=false`, `previews_enabled=false`; a fresh read and live architecture inspection confirmed the hostname is disabled.
- The Public WSS → Origin Service Binding remains installed. No Worker deployment or deletion was performed.
- Live D1 read-only checks: BIQUOTE and OHLCV Server Master are both OFF; instrument catalogue, OHLCV provider mappings, and entitlements are empty.
- Native Worker still lacks `WEBSOCKET_OWNER_UID`; secret inventory is empty; source approval and OHLCV terms verification remain false.
- **Stage 1:** 30/40 provisional. **Gate 10:** 0/10 LOCKED. No Stage 2 transition.
- **Next:** remain in Stage 1. Preserve public WSS privacy until Stage 6; keep providers OFF. Only continue neutral security, documentation, and non-execution educational work until the app's intended data use and age-appropriate boundaries are settled.
- ZERO COST: no paid resource, deployment, secret, provider activation, or billing change was performed. Account-wide billing remains unverified.

No stage score or production acceptance point is awarded by this correction.

---

# CURRENT AUTHORITATIVE CHECKPOINT — Batch 279 (12 December 2026)

Detailed evidence: [Batch 279 full-access live WSS reconciliation](STAGE_STATUS_2026-12-12_BATCH279_FULL_ACCESS_LIVE_WSS_RECONCILIATION.md).

- **Active branch / source HEAD:** `work/cloudflare-native-backend` / `d429b5baf4ab35a8c02821ad63f82f7a0bb42b15`; PR #66 remains OPEN, DRAFT and unmerged.
- **Exact-head CI:** Automated Tests PR run 48940522556 SUCCESS; Automated Tests push run 48940519565 SUCCESS; Android debug APK build run 48940519557 SUCCESS. These do not prove production WSS or physical-device acceptance.
- **Live Cloudflare wiring:** public ingress → origin → Native Backend Service Bindings are installed; Native Backend is connected to D1 and the BIQUOTE/OHLCV Durable Object namespaces. The public WSS handshake/HTTP 101 remains externally unverified.
- **Live identity/provider blockers:** `WEBSOCKET_OWNER_UID` is absent; the Native Backend secret list is empty; BIQUOTE and OHLCV source approval and OHLCV provider-terms verification remain false. Do not generate an ingest secret until the sender/producer counterpart is identified.
- **Server Master:** toggle implementation was already reported successful by the owner; do not repeat or reclassify it as missing.
- **Stage 1:** 30/40 provisional, unchanged. **Gate 10:** 0/10 LOCKED. Stages 2–6 remain gated. No Stage 2 transition is claimed.
- **ZERO COST:** no billing or deployment mutation in this audit. Account-wide billing balance/product entitlements remain unverified; Worker `usage_model=standard` alone does not establish plan or billing status.
- **Next work:** remain in Stage 1; resolve owner identity safely, audit the real provider sender/rights, verify public WSS HTTP 101, then Firebase revocation, Android lifecycle and measured multi-client quota acceptance.

No score or acceptance point is awarded by this documentation update.

---



---

# Work Cycle 64 — 25 November 2026 exact-HEAD reconciliation

**Branch:** `phase-2/market-data-foundation`  
**Audited parent HEAD:** `6b4eedc2387e5e8a300e78c713861e2efa156678`  
**CI:** 4/4 exact-HEAD workflows terminal SUCCESS. Automated Tests: 1,419 passed, 1 skipped, 6 warnings (51.92s); CodeQL JS/TS 8/8 and Python 8/8; OCI ARM64 7/7; full Git history secret audit 6/6. All jobs/steps completed; no workflow left running. The one skip is the unconfigured isolated Redis TLS fixture; public/owner-host TLS remains unaccepted.

**Blockers unchanged:** Gate 25 owner-host custody/receipt retrieval/high-water ACK 🟥; Gate 36 public WSS/TLS/multi-instance acceptance 🟥; Firebase production identity/client lifecycle 🟥; Redis destructive retention 🟧 BLOCKED; provider legal-zero-cost dynamic adapter 🟥. Do not turn CI success into production acceptance.

**Indicators:** SMA20, EMA20, RSI14 Wilder, MACD12/26/9, Bollinger20,2 and shared hook 🟨 foundation only; Footprint PRO 2GD 🟧 gated; Volume Profile, Complete Volume Profile, Movable-range Volume Profile, Heatmap and Liquidation Maps 🟥 open. `CandlestickChart.tsx` still does not call `useMarketIndicators`. Focused declaration count remains 28 (21 calculation + 7 hook), not completion. Aggregate indicator completion ⚪ NOT SCORED.

**Dashboard:** Stage 1 30/40 = 75% provisional inherited 🟨; Stages 2–6 not fully scored / Stage 4 🟪 gated; Gate 10 0/10 🟥; overall project ⚪ NOT SCORED; significant progress/IP3S ⚪ NOT SCORED. No denominator has been approved for a truthful overall percentage.

No runtime source or test changes in this cycle. ZERO COST, `main` untouched, Vercel deployment deferred, destructive Redis trim disabled. Full report: `docs/WORK_CYCLE_2026-11-25_BATCH64_EXACT_HEAD_CI_AND_MULTI_GATE_AUDIT.md`.
# Latest verified CI closure — Batch 62J-233 (25 November 2026)

**Active branch:** phase-2/market-data-foundation  
**Code/test SHA:** bd4904b52d29b3ec456da91014e90922fec35f21  
**Code/test CI:** 4/4 terminal SUCCESS on that exact SHA:
- Automated Tests run 45520805106 — 41/41 steps, backend pytest 1,394 passed / 1 skipped / 6 warnings in 66.76s. FIFO non-blocking regression test PASSED.
- CodeQL run 45520805120 — Python 8/8 + JavaScript/TypeScript 8/8 steps.
- OCI ARM64 run 45520805221 — 7/7 steps.
- Full Git History Secret Audit run 45520805267 — 6/6 steps.
All workflows are terminal; no active run remains for the code/test SHA.

**Source change:** POSIX private-key loader now uses O_NOFOLLOW + O_NONBLOCK before fstat; FIFO/device paths cannot block before regular-file validation. Permission error wording reflects the true no-group/world-access invariant.
**Gate 25:** repository-side file boundary hardened. Owner-host custody, authenticated remote snapshot transfer, persisted receipt retrieval from every gateway, restart re-verification, and durable per-gateway high-water ACK remain 🟥 OPEN.
**WebSocket:** Gate 36 public HTTPS/WSS, reverse proxy/TLS, production runtime, Firebase production sign-in/entitlement/revocation E2E and real browser/Android lifecycle/multi-instance acceptance remain 🟥 OPEN. Redis destructive retention remains 🟧 BLOCKED.
**Indicators:** 28 focused indicator declarations = 21 calculation + 7 shared-hook; no new indicator tests or UI integrations in this batch. SMA20, EMA20, RSI14 Wilder, MACD12/26/9, Bollinger20,2 and Shared Indicator Hook 🟨 foundation-only; Footprint PRO 2GD 🟧 synthetic/reference-gated; Volume Profile variants, Heatmap and Liquidation Maps 🟥 incomplete/not integrated. Aggregate completion ⚪ NOT SCORED.
**Project:** Stage 1 30/40 = 75% provisional 🟨 (inherited); Stage 2 🟦 active / NOT SCORED; Stage 3 ⬜ NOT SCORED; Stage 4 🟪 gated; Stage 5 ⬜ NOT SCORED; Stage 6 ⬜ NOT SCORED; Gate 10 0/10 🟥; overall ⚪ NOT SCORED; IP3S ⚪ NOT SCORED.
**Controls:** ZERO COST; main untouched; no Vercel deployment; no destructive Redis action; APK target around 24 December 2026.

---

# Latest verified update — Batch 62J-232 (25 November 2026)

**Branch:** phase-2/market-data-foundation  
**Parent:** 821b3b6602fa2568bf2e103bb725651b1a60de6c  
**Change:** POSIX key loading adds O_NONBLOCK beside O_NOFOLLOW so FIFO/device paths cannot block before fstat rejects non-regular files. Added POSIX FIFO regression test. Permission diagnostic now accurately describes owner-only/no group-world access rather than implying exactly 0600.  
**CI:** pending exact new SHA; parent CI is not inherited.  
**Gate 25:** repository file-open boundary hardened; owner-host custody, authenticated remote transfer, per-gateway receipt retrieval, restart re-verification and durable high-water ACK remain 🟥 OPEN.  
**Indicator inventory:** 28 focused declarations = 21 calculation + 7 shared-hook; FIFO regression is backend security coverage and excluded. SMA20/EMA20/RSI14/MACD/Bollinger/Shared Hook 🟨 foundation; Footprint 🟧 gated; Volume Profile variants/Heatmap/Liquidation Maps 🟥 incomplete/not integrated. Aggregate ⚪ NOT SCORED.  
**Project:** Stage 1 30/40 = 75% provisional 🟨; Stage 2 🟦 active / NOT SCORED; Stage 3 ⬜ NOT SCORED; Stage 4 🟪 gated; Stage 5 ⬜ NOT SCORED; Stage 6 ⬜ NOT SCORED; Gate 10 0/10 🟥; overall ⚪ NOT SCORED; IP3S ⚪ NOT SCORED.  
**Controls:** ZERO COST; main untouched; no Vercel deployment; no destructive Redis action; APK target around 24 December 2026.

---

# Latest verified checkpoint — Batch 62J-231 (24 November 2026)

**Active branch:** phase-2/market-data-foundation  
**Exact code/test HEAD:** 1b7096566030f7c7775958c1fb60fbe628a3b7f1  
**Latest code/test batch:** Batch 62J-230 added three explicit Gate 25 private-key loader regression tests: POSIX symlink rejection, non-regular path rejection and 64 KiB size-bound rejection.  
**Exact-HEAD CI:** 4/4 required workflows terminal SUCCESS on this exact SHA. Automated Tests 41/41 steps; CodeQL Python 8/8 + JavaScript/TypeScript 8/8; OCI ARM64 7/7; Full Git History Secret Audit 6/6. Backend pytest summary: 1,393 passed, 1 skipped, 6 warnings in 61.36 seconds. The single skip is the separately configured Redis TLS integration fixture; it is not one of the three new key-loader tests. All three new key-loader tests explicitly PASSED.  
**Security source/test:** backend/app/snapshot_attestation.py; backend/tests/test_snapshot_attestation.py. The source uses a verified no-follow descriptor on POSIX, requires a regular file and effective-service-user ownership, rejects group/world permissions and caps PEM input at 64 KiB.  
**Gate 25:** repository-side Ed25519 verification, immutable receipt and private-key file boundary have verified foundations. Real owner-host key custody, authenticated remote snapshot transfer, every gateway's persisted receipt retrieval, restart re-verification and durable per-gateway high-water ACK remain 🟥 OPEN.  
**Gate 36 / production WebSocket:** public HTTPS/WSS, reverse proxy/TLS, production runtime, Firebase production sign-in/entitlement/revocation E2E and real browser/Android lifecycle plus production multi-instance acceptance remain 🟥 OPEN. Redis destructive retention remains 🟧 BLOCKED until every safety prerequisite is proven.  
**Indicators:** 28 focused indicator declarations = 21 calculation + 7 shared-hook. SMA20, EMA20, RSI14 Wilder, MACD12/26/9, Bollinger20,2 and Shared Indicator Hook 🟨 foundation only; Footprint PRO 2GD 🟧 synthetic/reference-gated; Volume Profile variants, Heatmap and Liquidation Maps 🟥 incomplete/not integrated. Aggregate indicator completion ⚪ NOT SCORED.  
**Project progress:** Stage 1 30/40 = 75% provisional 🟨 (inherited baseline); Stage 2 🟦 active / NOT SCORED; Stage 3 ⬜ NOT SCORED; Stage 4 🟪 gated; Stage 5 ⬜ NOT SCORED; Stage 6 ⬜ NOT SCORED; Gate 10 0/10 formally closed 🟥; overall project ⚪ NOT SCORED; IP3S ⚪ NOT SCORED.  
**Cost/deployment:** ZERO COST; main untouched; no Vercel deployment; delivery target approximately 24 December 2026 (planning target only).

---

# Latest verified correction — 24 November 2026 (Batch 62J-230)

**Active branch:** phase-2/market-data-foundation  
**Parent HEAD:** af5d30e3f8daa552c1676a16007f73c749c8f2a1  
**Parent CI:** 4/4 workflows terminal SUCCESS on the parent SHA. This correction adds the three security regression test functions that were missing from the prior test-file commit; the parent CI did not exercise those new cases.  
**Change:** adds explicit regression coverage for POSIX symbolic-link rejection, non-regular key paths and PEM files larger than 64 KiB.  
**Changed file:** backend/tests/test_snapshot_attestation.py.  
**Current exact-HEAD CI:** PENDING for the new correction commit; parent CI is not inherited.  
**Gate 25:** source-side private-key file boundary code is hardened, and the missing regression cases are now added. Real owner-host key custody, authenticated remote snapshot transfer, per-gateway receipt retrieval, restart re-verification and durable high-water ACK remain 🟥 OPEN.  
**Indicator status:** no indicator code changed. Focused indicator suite remains 28 named declarations (21 calculation + 7 shared-hook); the three added tests belong to Gate 25 backend security, not indicator inventory. SMA20/EMA20/RSI14/MACD/Bollinger/Shared Hook 🟨 foundation; Footprint 🟧 gated; Volume Profile variants, Heatmap and Liquidation Maps 🟥 open. Aggregate indicator completion ⚪ NOT SCORED.  
**Project meters:** Stage 1 30/40 = 75% provisional 🟨 (inherited, not rescored); Stage 2 🟦 active / NOT SCORED; Stage 3 ⬜ NOT SCORED; Stage 4 🟪 gated; Stage 5 ⬜ NOT SCORED; Stage 6 ⬜ NOT SCORED; Gate 10 0/10 🟥; overall project ⚪ NOT SCORED; IP3S ⚪ NOT SCORED.  
**Cost/deployment:** ZERO COST; main untouched; no Vercel deployment; target approximately 24 December 2026.

---

# Latest verified update — 24 November 2026 (Batch 62J-229)

**Active branch:** phase-2/market-data-foundation  
**Parent HEAD:** 79f93831bd08d1468b8954d2782970309326d46d  
**Current batch:** hardened owner-host Ed25519 private-key file loading; exact-head CI for the resulting commit must be checked independently.  
**Source/test:** backend/app/snapshot_attestation.py; backend/tests/test_snapshot_attestation.py.  
**Security delta:** key loading now uses a no-follow file descriptor on POSIX, verifies a regular file and service-user ownership, enforces owner-only permissions, and caps PEM input at 64 KiB. Regression coverage rejects symlinks, non-regular paths and oversized files.  
**Gate 25:** repository-side key-file boundary hardened; real owner-host custody, authenticated remote transfer, each gateway's persisted receipt retrieval, restart re-verification and durable per-gateway high-water ACK remain 🟥 OPEN. This patch does not close Gate 25.  
**WebSocket:** Gate 25 🟥 OPEN; Gate 36 public HTTPS/WSS and production runtime 🟥 OPEN; Firebase production sign-in/entitlement/revocation E2E 🟥 OPEN; real browser/Android lifecycle and production multi-instance acceptance 🟥 OPEN. Redis destructive retention remains 🟧 BLOCKED pending every safety prerequisite.  
**Indicator ledger:** 21 calculation tests + 7 shared-hook tests = 28 focused named test declarations. SMA20, EMA20, RSI14 Wilder, MACD12/26/9, Bollinger20,2 and Shared Indicator Hook remain 🟨 foundation-only; Footprint PRO 2GD 🟧 synthetic/reference-gated; Volume Profile, Complete Volume Profile, movable-range VP, Heatmap and Liquidation Maps 🟥 incomplete/not integrated. Aggregate indicator completion remains ⚪ NOT SCORED.  
**Project meters:** Stage 1 = 30/40 criteria = 75% provisional 🟨 (inherited baseline; not rescored by this patch); Stage 2 🟦 active / NOT SCORED; Stage 3 ⬜ NOT SCORED; Stage 4 🟪 gated pending stage gate and reviewed blueprint; Stage 5 ⬜ NOT SCORED; Stage 6 ⬜ NOT SCORED; Gate 10 = 0/10 formally closed 🟥; overall project ⚪ NOT SCORED; IP3S/significant progress ⚪ NOT SCORED.  
**Cost/deployment:** ZERO COST; main untouched; no Vercel deployment; delivery target approximately 24 December 2026 (planning target only).

---

# Latest verified work — 24 November 2026 (Batch 62J-223)

**Active branch:** `phase-2/market-data-foundation`  
**Code/test HEAD:** `92b8ef0936d374f81df6d09e67a4752494100d40`  
**Documentation work-cycle:** [Batch 62J-223](WORK_CYCLE_2026-11-24_BATCH62J223_SHARED_SERIES_OWNER_GUARD_AND_INDICATOR_RECONCILIATION.md)  
**Exact-head CI:** PENDING / NOT YET VERIFIED for the new code/test HEAD; earlier parent results are not inherited.  
**Change:** the shared OHLCV supervisor registry now rejects a same-series owner whose transport endpoint or canonical instrument mapping conflicts with the active supervisor. A regression test covers both mismatch paths and confirms the existing owner remains intact.  
**Changed source/test:** `src/services/ohlcvSeriesSupervisorRegistry.ts`; `src/services/ohlcvSeriesSupervisorRegistry.test.ts`.  
**Indicator ledger:** 17 calculation-engine tests + 7 shared-hook tests = 24 focused named cases. SMA20/EMA20/RSI14/MACD12/26/9/Bollinger20,2 and Shared Indicator Hook remain 🟨 foundation; Footprint 🟧 synthetic/reference-gated; Heatmap and Liquidation Maps 🟥 not implemented. Visible chart integration remains unimplemented; indicator aggregate remains NOT SCORED.  
**WebSocket:** Gate 25 and Gate 36 remain OPEN; Redis destructive retention remains BLOCKED.  
**Progress:** Stage 1 = 30/40 criteria = 75% provisional 🟨; Stage 2 active engineering but NOT SCORED 🟦; Stages 3–6 NOT SCORED ⬜; Gate 10 = 0/10 formally closed 🟥; overall project NOT SCORED ⚪; IP3S for this batch NOT SCORED ⚪.  
**Cost/deployment:** ZERO COST; `main` untouched; no Vercel deployment; target approximately 24 December 2026 (planning target only).

---

# CURRENT INDICATOR AND PROJECT PROGRESS — 24 NOVEMBER 2026 (BATCH 62J-205)

**Branch:** `phase-2/market-data-foundation`  
**Exact code/test HEAD:** `b71bf86c31fadd2895a2b4f18991b6742847e1a1`  
**Documentation parent HEAD for Batch 62J-204:** `4eef1fe3547d70257a39e00e9d4f49934dc3db2a`  
**Latest documentation maintenance:** [Batch 62J-205](WORK_CYCLE_2026-11-24_BATCH62J205_GATE25_SNAPSHOT_DIGEST_EVIDENCE_CORRECTION.md)  
**Exact-head CI:** Automated Tests [45321594594](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45321594594) SUCCESS (1/1 job, 40/40 steps) • CodeQL [45321594526](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45321594526) SUCCESS (2/2 jobs) • OCI ARM64 [45321594556](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45321594556) SUCCESS • Secret Audit [45321594499](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45321594499) SUCCESS. All four exact `head_sha` values match `b71bf86c31fadd2895a2b4f18991b6742847e1a1`.  
**Cost:** ZERO COST • **main:** untouched • **delivery target:** approximately 24 December 2026 (planning target only)

## Latest indicator audit — Batch 62J-204 (24 November 2026)

**Source/test checkpoint:** `b71bf86c31fadd2895a2b4f18991b6742847e1a1`  
**Documentation parent:** `4eef1fe3547d70257a39e00e9d4f49934dc3db2a`  
**Indicator code delta:** none. This batch reconciles the current source, exact test inventory, visible chart integration state, and progress records; it does not award implementation credit.

The two indicator-specific suites contain **24 named tests**: 17 calculation-engine tests and 7 shared-hook tests. The count was obtained from the current `it()` declarations in `src/indicators/indicatorCalculations.test.ts` and `src/indicators/useMarketIndicators.test.ts`. It is a focused indicator-suite count, not the total frontend test count and not proof that production chart acceptance has passed.

| Study / subsystem | Verified calculation or data foundation | First valid source index | Visible chart acceptance | Status |
|---|---|---:|---|---|
| SMA 20 | Rolling 20-close arithmetic mean with overflow-resistant normalized summation | 19 | Overlay, toggle, legend/latest value, identity clearing and lifecycle not integrated | 🟨 Foundation |
| EMA 20 | SMA-seeded EMA; multiplier `2/21` | 19 | Overlay, toggle, legend/latest value, identity clearing and lifecycle not integrated | 🟨 Foundation |
| RSI 14 (Wilder) | Seed from first 14 close-to-close changes, then Wilder recurrence; explicit flat/rising/falling edge handling | 14 | Dedicated 0–100 pane, 30/70 guides, toggle and legend not integrated | 🟨 Foundation |
| MACD 12/26/9 | EMA12 − EMA26; EMA9 signal; histogram = MACD − signal | MACD 25; signal/histogram 33 | Dedicated pane, lines, histogram, zero guide, toggle and legend not integrated | 🟨 Foundation |
| Bollinger 20,2 | 20-close mean ± 2 population standard deviations | 19 | Upper/middle/lower bands, fill, toggle and latest values not integrated | 🟨 Foundation |
| Shared indicator hook | Exact keyed immutable backend snapshot; shared WeakMap calculation cache per snapshot object; non-backend/untrusted states suppress output | Per study | Hook is not imported or called by `CandlestickChart.tsx` | 🟨 Foundation |
| Footprint | Deterministic synthetic/offline aggregation fixtures only; not exchange-native bid/ask truth | N/A | Visual work requires owner reference image(s) and reviewed blueprint; OFF keeps normal candles, ON alone uses spaced clusters | 🟧 Gated |
| Heatmap | No accepted depth/liquidity renderer verified | N/A | Not implemented; owner reference and validated depth contract required | 🟥 Open |
| Liquidation Maps | No accepted calculation/runtime renderer verified | N/A | Not implemented; data provenance and reviewed blueprint required | 🟥 Open |

### Exact indicator test inventory

**Calculation engine — 17 tests**
1. SMA/EMA source alignment and warm-up nulls.
2. Wilder RSI flat and rising edge cases.
3. MACD signal warm-up separation.
4. Bollinger population standard deviation.
5. Shared multi-indicator calculation entry point.
6. All shared calculations across supported chart timeframes.
7. Invalid periods and non-finite values.
8. Prefix causality (future candles cannot change earlier outputs).
9. Falling-only RSI and period-one moving averages.
10. Fail-closed handling of infinite results from finite extreme inputs.
11. RSI stability for very large finite gain/loss magnitudes.
12. Overflow-resistant representable SMA means.
13. Finite Bollinger deviation for large same-sign prices.
14. Preservation of small residuals between large cancelling SMA inputs.
15. Preservation of small residuals in the Bollinger middle band.
16. Wilder RSI seed and recursive smoothing on alternating gains/losses.
17. Rejection of non-finite close values at the shared calculation boundary.

**Shared hook — 7 tests**
1. No indicator output without a selected backend series.
2. Calculation from the exact selected keyed snapshot.
3. Recalculation from a new immutable snapshot revision after a live update.
4. Isolation of simultaneous panels by canonical series.
5. One frozen calculation result shared across panels on the same snapshot revision.
6. Degraded backend data retained while demo/error snapshots are suppressed.
7. Indicator output cleared when the selected series becomes unavailable.

### Numerical and lifecycle invariants verified in source/tests

- Outputs preserve source-candle indexing; warm-up slots remain `null`.
- SMA20/EMA20/Bollinger20 first become valid at index 19; RSI14 at index 14; MACD line at index 25 and signal/histogram at index 33.
- Prefix-causality tests compare every study's prefix output with the corresponding prefix of the full series.
- Invalid periods and non-finite input are rejected; numerical kernels include large-magnitude/cancellation regression cases.
- The hook calculates only for exact canonical-series snapshots in backend `ready` or `degraded` state; demo/loading/unavailable/error states do not expose indicator output.
- Immutable snapshot identity is used for shared calculation caching; calculated arrays/points are frozen before publication.

### Integration boundary — still red

`CandlestickChart.tsx` currently imports `useMarketDataSeriesSnapshot`, not `useMarketIndicators`, and creates a single `CandlestickSeries`. Consequently, none of SMA/EMA/RSI/MACD/Bollinger is yet a visible, user-toggleable chart feature. No progress credit is awarded for UI integration, accessibility, settings persistence, multi-panel rendering, resize/lifecycle behavior, or production performance until implemented and tested.

Footprint and Heatmap visual work remain gated on owner-provided reference images and a scoped blueprint review. No speculative indicator UI, new dependency, paid provider, hosting, or deployment is introduced in this batch.

**Indicator aggregate progress: NOT SCORED.** There is no approved per-study weighting or acceptance denominator. The 24 focused tests are evidence of calculation/hook foundations, not a completion percentage.



## Latest Gate 25 snapshot-digest correction — Batch 62J-205

The replica checkpoint now stores the current snapshot SHA-256 atomically with snapshot bars and checkpoint replacement; gateway runtime checks the installer digest against that durable checkpoint before Redis client construction. This does not provide immutable receipt history or authenticated remote receipt custody. Gate 25 remains OPEN. See [Batch 62J-205](WORK_CYCLE_2026-11-24_BATCH62J205_GATE25_SNAPSHOT_DIGEST_EVIDENCE_CORRECTION.md).

## Latest documentation and WebSocket audit — Batch 62J-203

The Batch 62J-202 documentation commit `490d110eb01a4ea90d38e02a3a9def45efa54c77` has independently completed all four required CI workflows successfully. Batch 62J-203 records a source/test evidence audit; it does not award production acceptance to owner-host WSS, Firebase, Android/browser, or cross-instance hosting.

Automated Tests [45327803885](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45327803885) SUCCESS • CodeQL [45327803964](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45327803964) SUCCESS • OCI ARM64 [45327803882](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45327803882) SUCCESS • Secret Audit [45327804169](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45327804169) SUCCESS. All four runs report exact head `490d110eb01a4ea90d38e02a3a9def45efa54c77`.

The audit mapped 111 named test cases across selected WebSocket/Redis suites: Redis consumer (22), gateway runtime (8), lease (5), worker lifecycle (7), browser supervisor (27), WebSocket client (22), browser lifecycle (5), and protocol validation (15). This is a count of named tests in those inspected files, not a claim that every conditional real-Redis case executed in every CI environment.

Verified repository behavior includes durable snapshot installation checks before gateway Redis client creation; generation-scoped consumer groups and lease fencing; XAUTOCLAIM pending recovery before new-entry reads; durable local apply before ACK; callback-failure retry behavior; replay/live boundary merging; two-gateway and two-ASGI-process test scenarios; TCP interruption recovery; browser cursor resume and server-directed resnapshot; Firebase token/ticket retry bounds; and fail-closed handling for sequence gaps, authentication rejection, entitlement denial, protocol close, and heartbeat timeout.

Still externally unaccepted: public owner-host WSS/TLS and proxy behavior; real Firebase sign-in, revocation and entitlement E2E; production owner-controlled snapshot transport/receipt custody; real Android and browser lifecycle/reconnect acceptance; production cross-instance and platform-lifetime proof. Redis Stream retention remains intentionally unimplemented until durable gateway inventory, retirement, authenticated snapshot receipts, per-gateway floor acknowledgements, PEL policy, dedicated retention identity, and crash-safe trim/reconcile semantics are proven.

No code, tests, dependencies, credentials, hosting, deployment, or provider activation changed in this audit. Cost remains ZERO; `main` remains untouched. Stage 1 stays 30/40 criteria (300/400 ticks, 75% provisional); Gate 10 stays 0/10 closed; overall project and aggregate indicator progress remain NOT SCORED.

## Batch 62J-201 — Redis 7 ACL selector fix

Gateway stream-consumer permissions now remain at the root ACL scope for the stream key. Lease lifecycle commands `SET`, `EVAL`, `GET`, `PEXPIRE`, `DEL` are isolated in a Redis 7 ACL selector restricted to one exact literal lease key. The real Redis integration test denies gateway SET/DEL/PEXPIRE/EVAL against the stream key while allowing lease acquisition, renewal and token-fenced release. Out-of-scope keys, publisher lease access, XTRIM/XDEL/XGROUP DESTROY and database switching remain denied.

Changed files: `backend/app/ohlcv_redis_config.py`, `backend/tests/test_ohlcv_redis_acl_integration.py`, `backend/tests/test_ohlcv_redis_config.py`. Backend tests, Redis TLS fixture, dependency audit, container build/smoke, image scan and report export passed. No production credentials or runtime relay startup wiring changed; relay remains disabled/unwired pending owner-controlled snapshot transport and dedicated credentials.

## Project progress
| Meter | Verified state | Status |
|---|---:|---|
| Stage 1 | 30/40 criteria • 300/400 ticks • 75% provisional | 🟨 Active |
| Gate 10 | 0/10 formally closed; open 8, 20, 25, 30, 31, 34, 35, 36, 38, 39 | 🟥 Open |
| Stages 2–6 | Not officially opened/scored | 🟦 / ⬜ Parked |
| Overall project | No approved weighted denominator | ⚪ NOT SCORED |
| Aggregate indicator progress | No approved indicator denominator | ⚪ NOT SCORED |

## Complete indicator ledger
| Indicator / layer | Verified calculation foundation | Visible chart state | Status |
|---|---|---|---|
| SMA 20 | 20-close mean; first valid index 19; tests | No overlay/toggle/legend | 🟨 Foundation |
| EMA 20 | SMA-seeded; alpha 2/21; first valid index 19; tests | No overlay/toggle/legend | 🟨 Foundation |
| RSI 14 (Wilder) | Wilder smoothing; first valid index 14; tests | No pane, 0–100 scale, 30/70 guides or toggle | 🟨 Foundation |
| MACD 12/26/9 | MACD index 25; signal/histogram index 33; tests | No dedicated pane/visible histogram/zero guide | 🟨 Foundation |
| Bollinger 20,2 | Mean ± 2 population SD; first valid index 19; tests | No bands/fill/toggle | 🟨 Foundation |
| Shared indicator hook | Identity-bound validated backend snapshot; trust-state suppression | Hook only; not chart-integrated | 🟨 Foundation |
| Footprint | Deterministic synthetic/offline aggregation + fixtures | Wait for owner reference + scoped blueprint; OFF normal candles, ON spaced clusters | 🟧 Gated |
| Heatmap | No implementation verified | Not implemented; wait for owner reference | 🟥 Open |
| Liquidation Maps | No implementation verified | Not implemented; wait for owner reference | 🟥 Open |

No aggregate indicator percentage is invented. Calculation foundations are not finished visible features. Stage 4 remains parked; Footprint and Heatmap visual work waits for owner references and scoped blueprint review.

## WebSocket and retention blockers

WebSocket/OHLCV repository foundations include authenticated delivery boundaries, snapshot/replay recovery, durable SQLite source outbox, per-replica checkpoints and Redis Stream relay components. Owner-host WSS, actual Android/browser reconnect, cross-instance and platform-lifetime proof remain open.

SQLite source/outbox retention uses a 100,000-event bounded window and transactional monotonic floor advancement. Redis Stream retention remains NOT IMPLEMENTED pending durable gateway inventory, retirement semantics, authenticated snapshot receipts, per-gateway floor acknowledgements, PEL policy and crash-safe intent/commit/trim/reconcile tests. Runtime users must not receive destructive stream permissions.



## Indicator tracker

| Indicator / layer | Verified calculation foundation | Visible chart state | Status |
|---|---|---|---|
| SMA 20 | 20-close mean; first valid index 19; tests | No overlay/toggle/legend | 🟨 Foundation |
| EMA 20 | SMA-seeded; alpha 2/21; first valid index 19; tests | No overlay/toggle/legend | 🟨 Foundation |
| RSI 14 (Wilder) | Wilder smoothing; first valid index 14; tests | No pane, 0–100 scale, 30/70 guides or toggle | 🟨 Foundation |
| MACD 12/26/9 | MACD index 25; signal/histogram index 33; tests | No dedicated pane/visible histogram/zero guide | 🟨 Foundation |
| Bollinger 20,2 | Mean ± 2 population SD; first valid index 19; tests | No bands/fill/toggle | 🟨 Foundation |
| Shared indicator hook | Identity-bound validated backend snapshot; trust-state suppression | Hook only; not chart-integrated | 🟨 Foundation |
| Footprint | Deterministic synthetic/offline aggregation + fixtures | Wait for owner reference + scoped blueprint; OFF normal candles, ON spaced clusters | 🟧 Gated |
| Heatmap | No implementation verified | Not implemented; wait for owner reference | 🟥 Open |
| Liquidation Maps | No implementation verified | Not implemented; wait for owner reference | 🟥 Open |

## CI and external acceptance

Automated Tests completed 40/40 steps; CodeQL completed 2/2 analyses; OCI ARM64 and Full Git History Secret Audit passed. Ephemeral CI does not close owner-host/device criteria. Stage 1 remains 75% provisional; Gate 10 remains 0/10 closed. Redis relay remains disabled until owner-controlled snapshot transport and ACL credentials are ready. Redis Stream retention remains unimplemented pending the documented gateway inventory/receipt/floor/PEL/crash-safe protocol.

Detailed report: [Batch 62J-201](WORK_CYCLE_2026-11-24_BATCH62J201_REDIS_ACL_SELECTOR_FIX_AND_INDICATOR_RECONCILIATION.md).

---

# CURRENT INDICATOR AND PROJECT PROGRESS — 19 NOVEMBER 2026 (BATCH 53)

**Active branch:** `phase-2/market-data-foundation`  
**Exact-head CI:** Automated Tests [44468970676](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44468970676) SUCCESS • CodeQL [44468970595](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44468970595) SUCCESS • Secret Audit [44468970614](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44468970614) SUCCESS  
**Test totals:** Frontend 234/234 (28 files) • Backend 1,032/1,032 • npm audit 0 vulnerabilities • CI container/persistent-volume smoke PASS  
**Stage 1:** 30/40 criteria • 300/400 ticks • **75% provisional**  
**Gate 10:** 0/10 formally closed • open 8, 20, 25, 30, 31, 34, 35, 36, 38, 39  
**Overall project:** NOT ESTABLISHED; 20.9% remains historical only until M1–M8 ledger is approved and scored.

## Technical indicator implementation tracker — Batch 53

| Indicator / layer | Verified repository evidence | Visible chart status | Roadmap status |
|---|---|---|---|
| SMA 20 | Calculation + tests; warm-up alignment | Not integrated | Stage 4 parked |
| EMA 20 | Calculation + tests; seeded SMA warm-up | Not integrated | Stage 4 parked |
| RSI 14 (Wilder) | Calculation + tests; index 14 warm-up | Not integrated | Stage 4 parked |
| MACD 12/26/9 | Calculation + tests; line index 25, signal index 33 | Not integrated | Stage 4 parked |
| Bollinger Bands 20,2 | Calculation + tests; population deviation | Not integrated | Stage 4 parked |
| Shared `useMarketIndicators()` | Reads exact validated shared backend snapshot; suppresses DEMO/loading/unavailable/error values | Hook exists; no controls/panes | Stage 4 parked |
| Footprint | Deterministic offline simulated aggregation + fixtures | Visual implementation pending owner reference; OFF preserves normal candle spacing | Separately gated |
| Heatmap | No implementation verified | Not implemented | Wait for owner reference |
| Liquidation Maps | No implementation verified | Not implemented | Wait for owner reference |

**Exact-head indicator test evidence:** 7 indicator calculation tests passed within the 234 frontend tests. Tests cover all 18 configured chart timeframes, warm-up alignment, Wilder RSI, MACD signal warm-up, Bollinger population standard deviation and invalid-input rejection.

**No fabricated completion:** calculation helpers and a shared hook are groundwork, not finished visible indicators. Stage 4 is not opened; no indicator UI work is authorized during Stage 1. Footprint/Heatmap/Liquidation visual implementation remains gated on owner references and scoped review.

## Batch 53 Gate 10 evidence update

- **Gate 30:** integrated encrypted application backup → decrypt → fresh-path restore drill is CI-verified; owner target-host restore remains OPEN.
- **Gate 31:** AES-256-GCM/PBKDF2 implementation and tamper/wrong-key tests pass; off-host artifact and separate recovery-key custody remain OPEN.
- **Gate 34:** CI verifies mounted-volume ownership, SQLite integrity and restart persistence; actual owner-host volume/disk-pressure evidence remains OPEN.
- **Gate 36:** WSS preview READY and SSO-protected; no runtime logs/errors observed in the queried window, but no browser/Android WSS round-trip or 330-second platform-lifetime evidence. Effective Fluid Compute setting is not exposed by the current project read-back.
- **Gates 8, 20, 25, 35, 38, 39:** remain OPEN for external host/provider/operator acceptance.
- No Gate 10 closure, Stage 1 tick, or overall-project point awarded in Batch 53.

Detailed report: [WORK_CYCLE_2026-11-19_BATCH53_CI_GATE10_WSS_INDICATOR_AUDIT.md](WORK_CYCLE_2026-11-19_BATCH53_CI_GATE10_WSS_INDICATOR_AUDIT.md).

---

# CURRENT INDICATOR AND PROJECT PROGRESS — 19 NOVEMBER 2026 (BATCH 52)

**Active branch:** `phase-2/market-data-foundation`  
**Stage 1:** 30/40 criteria • 300/400 ticks • **75% provisional**  
**Gate 10:** 0/10 formally closed • open criteria 8, 20, 25, 30, 31, 34, 35, 36, 38, 39  
**Overall project:** NOT ESTABLISHED; 20.9% is historical only until the proposed M1–M8 ledger is approved and scored.

## Indicator implementation tracker

| Indicator / layer | Repository evidence | Visible chart status |
|---|---|---|
| SMA 20 | Calculation function and unit tests | Not integrated into visible chart UI |
| EMA 20 | Calculation function and unit tests | Not integrated into visible chart UI |
| RSI 14 (Wilder) | Calculation function and unit tests | Not integrated into visible chart UI |
| MACD | Calculation function and unit tests | Not integrated into visible chart UI |
| Bollinger Bands | Calculation function and unit tests | Not integrated into visible chart UI |
| Shared indicator hook | `useMarketIndicators()` consumes validated shared market-data state | Hook exists; no visible controls/panes |
| Footprint | Deterministic simulated aggregation engine and fixtures | Visual implementation pending owner reference; OFF must preserve standard candle spacing |
| Heatmap | No implementation verified | Pending owner reference and later scoped implementation |
| Liquidation Maps | No implementation verified | Pending owner reference and later scoped implementation |

**Indicator acceptance rule:** calculations must use the validated selected canonical instrument/timeframe series. DEMO, loading, unavailable and error states must not be represented as live values. Calculation helpers do not count as a finished visible indicator.

## Batch 52 Gate 10 audit

- Gate 36: isolated synthetic WSS preview READY and SSO protected; effective Fluid Compute and owner-browser/Android/330-second/cross-instance evidence still open.
- Gate 38: metrics hardened and bounded to 127 series; aggregation, retention, host collector and dashboard access acceptance still open.
- Gate 39: sanitized local alert transitions/recovery implemented and unit-tested; actual host collection, responsible adult operator, escalation and recovery drill still open.
- Existing POC regression suite contains 10 tests for configuration, health, browser probe, ping/pong, fresh session, auto-ping, oversize, invalid payload, rate limit and idle close.
- No Stage 1 ticks awarded for Batch 52 audit/documentation. No overall points awarded.

Detailed audit: [WORK_CYCLE_2026-11-19_BATCH52_WEBSOCKET_GATE10_EVIDENCE_AUDIT.md](WORK_CYCLE_2026-11-19_BATCH52_WEBSOCKET_GATE10_EVIDENCE_AUDIT.md).

---

# DEZZTA CHART — Progress Record

Last verified snapshot: 2026-11-05  
Repository: https://github.com/deszztagd377-pixel/dezzta-chart  
Working branch: `phase-2/market-data-foundation`  
Snapshot HEAD before this progress-history correction: `89a1738e29ad4291299a4552e7056886e0e5c4bf`  
Main HEAD: `e3841681bc69b73619058deaf939df82ae5116a1`



## Owner correction — historical conversational checkpoints (2026-11-05)

The owner clarifies the sequence of previously communicated conversational progress checkpoints: **20.3% first, then 20.9%**. The 20.9% checkpoint was celebrated as having crossed 20%; it must not be erased or silently replaced by the older 19.60% figure.

Interpretation and accounting safeguards:
- **20.3% → 20.9%** is the owner's correction of the historical conversation sequence. Preserve both values and their order.
- **19.60%** remains the older value formally recorded in PROJECT_STATUS.md; it is not evidence that the project later regressed.
- **19.9%** has no verified calculation in the current repository record and must not be presented as a valid current percentage.
- The exact milestone formula behind the conversational 20.3% and 20.9% checkpoints has not yet been recovered. Therefore 20.9% is the latest owner-confirmed conversational checkpoint, while a newly recalculated weighted percentage remains pending a reproducible ledger.
- Do not lower, raise, or average these values to manufacture a current percentage. Reconcile the milestone weights and verified deliverables first, then document any correction transparently.

## Current percentage record

| Record | Value | Meaning |
|---|---:|---|
| Last formally weighted estimate in `PROJECT_STATUS.md` | **19.60%** | Historical formal estimate; last documented increment was +0.20 percentage points from 19.40% |
| Owner-confirmed conversational sequence | **20.3% → 20.9%** | Earlier then later checkpoint, clarified by the owner; formula/evidence ledger still needs reconstruction |
| Freshly reconciled overall percentage | **Not yet established** | Do not present either historical value as a newly recalculated current percentage |

The project percentage is a weighted milestone estimate toward the intended full application. It is **not** the percentage of files written, lines of code, commits, or CI jobs completed. A documentation-only commit or a passing CI run does not automatically increase overall project completion.

## Proposed weighted ledger

A proposed eight-group, 100%-total milestone model is now available in [PROJECT_MILESTONE_LEDGER.md](PROJECT_MILESTONE_LEDGER.md). It separates visible chart capability, data contracts/persistence, security, interaction tools, educational indicators, responsive UX, settings/watchlist, and release quality. The weights are a proposal only; criterion-level scoring and owner review are still required before calculating a new overall percentage.

## Why the discrepancy remains open

The repository now contains a proposed consolidated ledger, but it has not yet been approved or scored. A reproducible final calculation still requires:
1. Defines the complete project milestone groups and their total weights (100%).
2. Defines objective acceptance criteria for each milestone.
3. Assigns completion credit only to verified deliverables, avoiding duplicate credit for the same capability across commits.
4. Separates implemented code, automated tests, user-visible behavior, deployment verification, and owner-approved design.
5. Records evidence links and the calculation used for each percentage change.

Until the proposed ledger is reviewed and scored, **19.60% and 20.9% remain historical references**, not competing freshly verified measurements. Do not choose one by guesswork and do not increase the percentage merely because more commits exist.

## Verified evidence at this snapshot

- Working branch HEAD: `8ae99f5c5a11cdfb8b5d52acc1455a47259f194b`.
- Main HEAD: `e3841681bc69b73619058deaf939df82ae5116a1`; main was not modified by the audited work.
- GitHub Actions run [42053572558](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42053572558) completed successfully on the exact working-branch HEAD.
- The CI job passed frontend dependency installation, frontend unit tests, frontend production build, backend dependency installation, backend pytest, and backend container-image build.
- The repository has no root `package-lock.json`; the current CI uses `npm install`. Reproducible frontend dependency installation remains an open quality task.
- The latest verified code audit confirms code-level authenticated frontend stream integration. It does not establish deployed backend operation, live provider delivery, synchronized exchange time, or production performance.

## Product expansion gate — owner clarification (2026-11-05)

The owner has clarified that major UI reconstruction and broad feature expansion may begin at **40% overall project progress**, rather than 50%.

At the 40% gate:
1. Reconcile and publish the weighted milestone ledger.
2. Prepare a scoped UI/feature blueprint using the owner's visual preferences.
3. Review scope and priorities with the owner before large implementation.
4. Implement incrementally with tests and acceptance checks.

Before 40%, prioritize foundation quality, reliability, documentation, secure configuration, dependency hygiene, accessibility, responsive behavior, and regression coverage. The 40% gate is a planning checkpoint, not a promise that all planned features will be complete.

## Next progress-accounting work

- Rebuild the milestone weight model from the actual product scope.
- Map each verified implementation to exactly one primary milestone to prevent double counting.
- Separate completed, partial, blocked, planned, and unverified work.
- Reconcile the historical 19.60% and owner-recalled 20.9% values with evidence.
- Publish a new percentage only after the calculation is reproducible and the owner has reviewed the model.

---

## Verified checkpoint — CME session-calendar foundation (2026-11-07)

Working branch: `phase-2/market-data-foundation`  
Audited HEAD: `001299360b038b1b85fdbf8c9e2cdda47afe7b5c`  
CI run: [#42340030836](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42340030836) — **success**.

### Verified completed in this checkpoint

- Added `backend/app/session_calendar.py` with immutable calendar/session records, Chicago timezone-aware boundaries, explicit provenance metadata, calendar/product-family validation, and integer nanosecond conversion.
- Added fail-closed lookup semantics: missing schedule coverage is `unknown`, not an assumed regular session or holiday.
- Added Sunday reopen / adjacent trading-date resolution, DST-aware timezone handling, regular maintenance classification, and special/early-close handling.
- Added daily, weekly, monthly, and quarterly session-bucket-bound resolution. A period is returned only when every trading-date record in its full date range is explicitly covered; closed dates must also be represented.
- Added calendar tests in `backend/tests/test_session_calendar.py` for DST, reopen, maintenance, missing dates, explicit closures, special sessions, validation, and higher-timeframe bounds.

### CI evidence

The exact HEAD above passed all steps in the single GitHub Actions job: frontend dependency installation, frontend unit tests, frontend production build, Python setup, backend dependency installation, backend tests, and backend container-image build.

### Current integration boundary — not yet complete

- `backend/app/aggregation.py` still deliberately skips UTC-fixed child bars when deriving `1d`, `1w`, `1M`, and `3M`.
- `backend/app/ohlcv.py` currently supports only `UTC_LEGACY` and `UTC_FIXED_V1` bucket policies; `OhlcvBar` rejects calendar metadata under those policies.
- Therefore the new calendar primitives are **not yet connected to production aggregation**, and no CME session-aligned OHLCV should be claimed as active.
- No authoritative CME schedule release has been loaded. Tests use constructed fixtures only; they are not exchange-calendar data.
- The SQLite OHLCV store has already been audited: schema version 2 persists `bucket_policy`, `calendar_id`, and `calendar_version`, and all three participate in the bar primary key and series index. No SQLite migration is currently indicated for this integration.
- Next implementation must enable and validate the session bucket identity in `OhlcvBar`, preserve it through adapters and derived bars, and gate aggregation on a matching, fully covered calendar release. Existing UTC intraday behavior must remain unchanged.

### Progress accounting

The prior owner-confirmed conversational checkpoints remain **20.3% then 20.9%**. A newly reconciled weighted overall percentage is still **not established** because the proposed milestone ledger has not been approved and scored criterion-by-criterion. This calendar work is recorded as verified foundation work, not converted into an invented percentage increase.

SQLite is considered complete for the current foundation scope. No SQLite rework is scheduled unless a concrete regression or missing acceptance criterion is found.


### Follow-up persistence audit — 2026-11-07

A targeted audit of `backend/app/ohlcv_store.py` and `backend/tests/test_ohlcv_store.py` confirmed that OHLCV SQLite schema version 2 already persists calendar identity fields (`bucket_policy`, `calendar_id`, `calendar_version`) and includes them in the composite primary key and series index. Existing policy-isolation and legacy migration tests are present. **No SQLite schema change is currently required for the next calendar integration step.** The remaining enablement work is in the OHLCV model/adapter/aggregation contract; this is not a reason to reopen completed SQLite work.


## Indicator progress tracker — audited 2026-11-07

This tracker is intentionally separate from the CME calendar work so indicator progress is never omitted from a project checkpoint.

| Indicator / layer | Verified repository state | User-visible completion |
|---|---|---|
| SMA 20 | Calculation function and unit tests exist | Not integrated into visible chart UI |
| EMA 20 | Calculation function and unit tests exist | Not integrated into visible chart UI |
| RSI 14 (Wilder) | Calculation function and unit tests exist | Not integrated into visible chart UI |
| MACD | Calculation function and unit tests exist | Not integrated into visible chart UI |
| Bollinger Bands | Calculation function and unit tests exist | Not integrated into visible chart UI |
| Shared indicator hook | `useMarketIndicators()` consumes only validated backend data from the shared market-data store; DEMO/loading/unavailable/error states yield no values | Hook exists; no visible indicator controls/panes |
| Footprint | Offline deterministic simulated aggregation engine and fixtures exist; buy/sell/unknown are kept separate and duplicate event IDs are rejected | Not visually implemented; must remain clearly SIMULATED; wait for owner's Footprint reference image |
| Heatmap | No implementation verified in this audit | Pending owner reference image and later scoped implementation |
| Liquidation Maps | No implementation verified in this audit | Pending owner reference image and later scoped implementation |

### Indicator constraints and next gates

- Every indicator must use the exact validated chart series for the currently selected canonical instrument and timeframe; no separate price source or sample-candle substitution.
- Calculation helpers and tests are groundwork only. They are not counted as visible, usable indicator features.
- Do not begin Footprint visual layout before the owner supplies its reference image. Ordinary candles and spacing must remain unchanged when Footprint is OFF; only explicit Footprint ON may activate the dedicated spaced cluster layout.
- Heatmap and Liquidation Maps visual work likewise waits for their respective owner reference images.
- The project expansion gate is 40% overall. Before that gate, retain the calculation/data-integrity foundations and tests; prepare a scoped blueprint and obtain owner review at the gate before major UI implementation.
- No indicator may be presented as predictive or as buy/sell advice. Simulated Footprint data must retain a visible SIMULATED label and must never be confused with market observations.


### CME session identity contract — 2026-11-07

Implemented a bounded first integration slice on the active foundation branch:

- Added the explicit `CME_SESSION_V1` bucket-policy identity to the OHLCV contract.
- CME session bars are structurally limited to `1d`, `1w`, `1M`, and `3M`, and require both `calendar_id` and `calendar_version`.
- Session starts are no longer incorrectly forced onto UTC midnight/fixed-interval boundaries; the exchange calendar must validate the actual session bounds before production ingestion.
- UTC policies still reject calendar metadata and retain their existing UTC alignment checks.
- Aggregation explicitly skips CME-session-policy bars until a verified calendar-bound resolver is connected. This is a fail-closed guard, not active CME aggregation.
- Added OHLCV model tests and an aggregation regression test for the new contract.

Files changed in this slice:
- `backend/app/ohlcv.py`
- `backend/tests/test_ohlcv.py`
- `backend/app/aggregation.py`
- `backend/tests/test_aggregation.py`

The earlier run `42352853145` was subsequently cancelled during frontend dependency installation; the next run `42353072145` completed successfully across all listed frontend/backend test and build steps. The latter run's exact head-SHA association was not independently exposed by the connector, so it is not used as CI proof for later commits.

The remaining integration is still substantial: authoritative versioned calendar loading, calendar selection by canonical instrument/product family, adapter/API identity propagation, and exact session-bound aggregation with complete schedule coverage. No CME production bars are enabled by this change.

Indicator tracker remains unchanged: SMA/EMA/RSI/MACD/Bollinger calculations and tests exist but are not chart-integrated; Footprint remains simulated-only; Heatmap and Liquidation Maps remain unimplemented pending visual references.


### CME calendar registry and explicit product-family selection — 2026-11-07

Second integration slice completed on the active foundation branch:

- Added `calendar_id_for_product_family()`; only explicit ES/NQ/GC product-family values select a calendar. Raw contract symbols such as `ESZ6` are deliberately not parsed or guessed.
- Added `SessionCalendarRegistry` for explicit (calendar_id, version) registration and lookup.
- When multiple releases exist for one calendar, an unversioned lookup returns no result rather than guessing which release is current.
- Registry selection validates the product-family/calendar pairing; e.g. an ES calendar release cannot be silently reused for NQ or GC.
- Calendar record mappings are copied and made read-only at construction so callers cannot mutate a registered release through the original dictionary or the calendar object.
- Added tests for ES/NQ/GC selection, unknown roots, ambiguous versions, conflicting release keys, product-family mismatch, and immutable record mappings.

Files changed in this slice:
- `backend/app/session_calendar.py`
- `backend/tests/test_session_calendar.py`

This is a deterministic in-memory registry only. It does not fetch, parse, certify, or activate any official CME schedule release. The adapter is not yet wired to this registry, and CME OHLCV ingestion/aggregation remains disabled until canonical product-family metadata and verified calendar source loading are connected.

Indicator tracker unchanged: SMA/EMA/RSI/MACD/Bollinger calculations exist but are not chart-integrated; Footprint is simulated-only; Heatmap and Liquidation Maps remain pending their visual references.


### Targeted CI regression repair — 2026-11-07

The CI run for commit `5d5b049` exposed two failures in the new CME session-bar tests. Both had the same cause: `OhlcvBar.__post_init__` correctly bypassed UTC alignment inside the policy-specific branch, but a second unconditional UTC-alignment check remained later in the method.

Only that duplicate check was removed in commit `8f559e9`. The policy-specific validation remains authoritative:
- UTC policies still require UTC bucket alignment.
- CME session policy still requires an allowed session timeframe and both calendar identity fields.
- Actual CME session-bound validation remains pending the calendar-aware ingestion integration.

No unrelated test or SQLite code was changed for this repair. CI for the repair commit must complete before the change is marked verified.


### Versioned CME calendar artifact loader — 2026-11-07

Implemented the next isolated loader slice on the active branch:

- Added `backend/app/session_calendar_loader.py` with a strict canonical JSON schema (unknown/missing fields and duplicate JSON keys are rejected).
- Requires a separately supplied 64-character SHA-256 pin and verifies the exact raw UTF-8 artifact bytes before parsing.
- Requires explicit calendar ID, version, product family, effective date range, Chicago timezone, publication timestamp, source ID, and HTTPS source URL on the `cmegroup.com` domain.
- Rejects duplicate trading dates, missing effective-range dates, out-of-range records, unsupported schema versions, non-UTC publication timestamps, and malformed/ambiguous/nonexistent Chicago local times.
- Produces an immutable `SessionCalendar` carrying the computed `sha256:<digest>` value. The loader does not fetch remote files, register calendars, or enable ingestion.

Tests added in `backend/tests/test_session_calendar_loader.py` cover valid loading, digest mismatch, incomplete coverage, duplicate dates/JSON keys, inconsistent metadata, non-CME URLs, DST-invalid local times, and unknown schema fields.

Important trust boundary: a matching SHA-256 digest proves byte identity only against the independently supplied pin. It does not, by itself, authenticate the publisher or prove that a schedule is an official CME release. No official calendar artifact has been loaded; the test fixture is synthetic and must never be used as production market data.

Files changed:
- `backend/app/session_calendar_loader.py`
- `backend/tests/test_session_calendar_loader.py`

Branch comparison confirms the branch advanced exactly two commits beyond `aae7bd331a34033548be4974bfe5198f273e57dd`; latest code commit is `61815630ad4ffce04e0bba661e31ce8068bce748`. CI for these new commits has not yet been verified. The current combined commit status exposes Vercel as pending; the Actions run for this exact head is not yet available through the connected GitHub action surface.

No integration into the adapter, registry, OHLCV ingestion, or aggregation is claimed. The next slice is to harden loader edge cases, execute its dedicated and full backend tests in CI, then wire only validated instrument metadata to explicit calendar version selection. SQLite remains unchanged.

Progress accounting: the owner-confirmed historical checkpoint remains 20.9%; no new overall percentage is calculated or awarded from this code addition. The proposed weighted ledger remains unapproved and unscored.


### Loader hardening follow-up — 2026-11-07

The loader was tightened after static review:

- Rejects malformed URL ports instead of allowing URL parsing errors to escape the loader's domain exception.
- Requires an actual local datetime value (not a date-only string) for session boundaries.
- Caps a single artifact's effective date range at 10 years to bound memory/CPU use during completeness validation.
- Added regression tests for malformed ports, date-only session boundaries, and excessive effective ranges.

Latest branch comparison against the handoff checkpoint `aae7bd331a34033548be4974bfe5198f273e57dd` reports exactly six commits ahead and zero behind. Latest branch HEAD at this documentation update: `8f4fb0c8e701054ff757f089e380aee37be96dc7`. The connected status surface exposes Vercel as pending and no Actions check result for this HEAD; no successful CI claim is made. Run the full Actions workflow and inspect the backend test result before treating this loader slice as verified.

This follow-up does not change the project percentage. The loader remains a parser/validator only; no official CME calendar release is supplied, authenticated, registered, or activated.


### CI-verified calendar artifact loader and canonical instrument resolver — 2026-11-07

#### CI verification of the loader slice

GitHub Actions run [42353541813](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42353541813) completed successfully on exact HEAD `e0b8c42ae58af296a27278f8857a3ce41ae501a6`. Its single `Test and Build` job passed all reported steps: frontend dependency installation, frontend unit tests, frontend production build, backend dependency installation, backend tests, and backend container-image build. The prior run for `8f4fb0c` was cancelled; it is not the verification source for the loader.

#### Canonical instrument calendar resolution slice

The canonical instrument model already carries an explicit `session_calendar_id`. The OHLCV adapter currently resolves provider records to canonical mapping data, but does not yet apply a CME calendar. Rather than infer a calendar from raw provider symbols or add a guessed product-family mapping, the registry now exposes a narrow explicit resolver:

- `SessionCalendarRegistry.for_instrument(instrument, version=...)` accepts only a `CanonicalInstrument` future.
- It reads `session_calendar_id` from canonical instrument metadata.
- It requires a non-empty explicit release version and performs an exact (calendar ID, version) lookup.
- Missing/unsupported calendar IDs, non-futures, and unavailable versions return no calendar (fail closed).
- It does not inspect the canonical symbol, raw symbol, provider instrument ID, or publisher ID to infer the calendar.
- No adapter, ingestion, OHLCV timestamp validation, or aggregation path has been enabled by this method.

Added regression tests for successful explicit resolution, symbol-independence, missing/unsupported calendar metadata, non-futures, required version, and no version fallback.

Files changed in this resolver slice:
- `backend/app/session_calendar.py`
- `backend/tests/test_session_calendar.py`

The latest code change has triggered a new CI run; its result must be checked against the exact resulting HEAD before this resolver slice is marked verified. The earlier loader is CI-verified on `e0b8c42`; the newly added resolver is not yet CI-verified.

#### Current integration boundary

- Canonical instrument metadata can explicitly identify a session calendar.
- Versioned schedule loading and digest validation exist and passed CI on `e0b8c42`.
- The in-memory registry can resolve an exact calendar release from canonical metadata.
- No authoritative CME schedule artifact has been supplied or independently authenticated.
- No Databento adapter currently validates each bar timestamp against a resolved calendar.
- Session-aligned OHLCV aggregation remains disabled. UTC aggregation behavior remains unchanged.
- SQLite remains unchanged; its existing schema already persists the CME bucket identity fields needed for future integration.

Progress remains at the owner-confirmed historical conversational checkpoint of **20.9%** for continuity. This is not a newly recalculated weighted score. The new resolver does not receive percentage credit until its acceptance tests pass and the weighted ledger has been reconciled and approved.


### CME intraday bar/session validation boundary — 2026-11-07

Added a pure, fail-closed validation component for intraday OHLCV bars:

- `backend/app/session_bar_validation.py` validates the complete half-open bar interval `[ts_start_ns, ts_start_ns + timeframe)` against an explicitly versioned calendar release.
- Calendar selection is performed only through `SessionCalendarRegistry.for_instrument()` using the supplied `CanonicalInstrument.session_calendar_id`; it never parses canonical/raw symbols or guesses from provider identifiers.
- Only active futures and `UTC_FIXED_V1` intraday bars are accepted by this validator. Daily/session-aligned bars remain outside this contract.
- Regular and explicit special sessions (including early-close schedules) may pass. Maintenance, explicit closure, unknown calendar coverage, unavailable release versions, inactive/non-futures instruments, and intervals extending past session close are rejected with stable reason keys.
- Timestamp conversion refuses sub-microsecond precision rather than silently rounding. Current Databento OHLCV schemas in this repository are second/minute/hour granularity; no precision truncation is performed.

Added `backend/tests/test_session_bar_validation.py` with 11 deterministic tests covering regular sessions, special/early-close sessions, a bar crossing the early close, maintenance, explicit closure, missing coverage, canonical calendar identity, explicit version selection, inactive/non-futures instruments, unsupported bucket policy/timeframe, and timestamp precision.

**Important integration boundary:** the pure validator is now callable through a durable provider-identity resolver and an optional ingestion validation hook. The production application does **not** configure that hook yet because no authenticated official CME schedule release/version has been supplied. Therefore no claim is made that production Databento bars are currently session-validated.

No production CME calendar artifact has been supplied or authenticated. Test records are synthetic fixtures only. No session-aligned aggregation is enabled. Existing UTC ingestion/aggregation and SQLite schema are unchanged.

Files added:
- `backend/app/session_bar_validation.py`
- `backend/tests/test_session_bar_validation.py`

Progress remains at the owner-confirmed historical checkpoint **20.9%**; no weighted percentage increase is awarded for this isolated validation component before CI and the project milestone ledger are reconciled.




## Stage 1 audit snapshot — provisional criterion scoring (2026-11-07)
The owner requested a fresh Stage 1 calculation. Since the six-stage acceptance ledger has not yet been formally approved, this is a transparent **provisional Stage 1 index**, not a change to the overall project percentage.

Scoring method for this audit only:
- Ten Stage 1 acceptance groups are treated equally (10% of Stage 1 each).
- Complete = 1.0 credit; partial = 0.5; unverified/blocked = 0.
- Five groups are complete and five are partial: (5 × 1.0 + 5 × 0.5) / 10 = **75.00% provisional Stage 1 completion**.
- This method and criterion boundaries require owner approval before being used as the official stage score.

| Stage 1 acceptance group | Audit result | Evidence / remaining boundary |
|---|---|---|
| Frontend shell and production build | Complete | React/Vite/Lightweight Charts shell; latest observed frontend test/build steps passed |
| Backend bootstrap and health endpoint | Complete | FastAPI application and health endpoint have tests |
| API contracts and data validation | Partial | Versioned OHLCV contracts, request validation, and data guards exist; full deployed end-to-end validation remains unverified |
| Canonical instrument identity | Complete | Immutable canonical identities and point-in-time provider mappings have registry tests |
| SQLite persistence foundation | Complete | Persistence, schema migration, restart, and coverage tests exist; no SQLite rework is indicated |
| Firebase client/server authentication | Partial | Firebase client provider and Admin token verifier exist; actual deployment configuration and operational token flow are not verified |
| Account/instrument authorization | Complete | Server derives subject from verified principal and uses deny-by-default canonical-instrument entitlements; API and store tests exist |
| Secret/configuration/CORS hygiene | Partial | Backend-only provider secrets, redacted settings repr, and restricted CORS baseline exist; comprehensive security scanning/review remains open |
| Resilience and observability | Partial | Bounded ingestion, overflow gap tracking, retries, and status counters exist; production fault/monitoring verification remains open |
| CI reproducibility and deployment validation | Partial | CI #790 verified clean npm install, dependency audits, 26 frontend test files / 197 tests, production build, bundle-secret scan, 517 backend tests, container build, isolated Redis/persistent-volume smoke, and Trivy report; deployed Android/web smoke remains open |

This 75.00% Stage 1 index is not an overall-project percentage and does not imply Stage 1 is complete. Historical overall checkpoints 20.3% then 20.9% remain preserved. The overall baseline stays **20.9%** pending owner approval of a full weighted six-stage model and a reproducible cross-stage scoring ledger.


## CME provider-to-session validation integration seam — 2026-11-07

Added the next Stage 2 integration slice:

- `validate_provider_bar_session()` now resolves the provider mapping through `SQLiteInstrumentRegistry.resolve_provider_mapping()` using provider, dataset, publisher ID, instrument ID, and the bar event timestamp.
- The resulting canonical ID is used to load the canonical instrument. Calendar selection still comes only from explicit canonical `session_calendar_id` plus an explicit calendar version.
- Raw symbol is never used to select the instrument or calendar; it is checked only for consistency against the durable mapping. A mismatch is rejected.
- Missing/expired point-in-time mappings and registry lookup failures fail closed with stable rejection reasons.
- `OhlcvIngestionService` now accepts an optional `bar_validator` callback and invokes it after OHLCV parsing but before persistence, pipeline mutation, aggregation, or broadcast. Rejections are counted as `rejected_validation_<reason>`; a validation exception cannot stop the consumer.
- Added four durable-mapping/session tests and two ingestion-hook tests, including a proof that rejected bars never reach persistence/pipeline.

**Not enabled in the production app:** `main.py` intentionally does not supply a bar-validator callback yet. No authenticated official CME schedule artifact is present, and no approved calendar version is configured. The optional hook is an integration boundary, not a claim of active session validation. Existing UTC ingestion behavior is unchanged until a verified release is supplied and explicitly enabled. Session-aligned aggregation remains disabled.

CI for the latest code commit is pending. Do not mark these tests as passing until the exact-head workflow completes.



## Stage 1 security hardening — WebSocket Origin fail-closed (2026-11-07)

A focused Stage 1 security review found that the WebSocket Origin guard previously skipped enforcement when `cors_allowed_origins` was empty. That behavior treated an empty allowlist as unrestricted for browser-originated WebSocket connections.

Changed behavior:
- Any request carrying an `Origin` header is now rejected with close code `4403` unless the exact origin is explicitly present in `cors_allowed_origins`.
- An empty allowlist therefore rejects all browser-originated WebSocket connections.
- Clients without an Origin header remain supported (for example, native/non-browser clients); they must still pass the existing Firebase token verification and subscription entitlement checks.
- HTTP CORS configuration and the Firebase authentication flow were not weakened or bypassed.

Added API tests for an unlisted origin, an empty allowlist, and a non-browser client without an Origin header. CI must pass on the exact resulting HEAD before this security criterion is counted as verified. This change does not by itself complete Stage 1's full security or deployment acceptance criteria.



## Stage 1 async authentication hardening — 2026-11-07

The REST Bearer-auth dependency previously called Firebase Admin token verification directly inside an async FastAPI dependency. Firebase Admin verification includes revocation checking and may perform blocking SDK/network work, which could occupy the ASGI event-loop thread and delay unrelated requests.

Changed behavior:
- REST token verification now runs through `asyncio.to_thread`, matching the existing WebSocket verification approach.
- Existing response semantics remain unchanged: unavailable identity provider returns 503; invalid/expired token returns 401; only a verified principal is accepted.
- Added a focused API test that spies on the thread-offload boundary and verifies that the verifier is invoked through `asyncio.to_thread`.
- No token, Firebase credential, or client identity is logged or exposed.

This is a targeted resilience/performance improvement, not proof of deployed Firebase configuration or full Stage 1 completion. Count it as verified only after the exact-head backend tests and full CI pass.


## Stage 1 WebSocket authorization lifecycle hardening — 2026-11-07

The authenticated OHLCV WebSocket already rechecked instrument entitlement on a monotonic deadline, including while the stream was busy. Review found that the Firebase ID token itself was only verified during the initial handshake. A long-lived connection could therefore outlive the token's validity or remain connected after token revocation until the socket closed.

Changed behavior:
- The periodic deadline is now named `WEBSOCKET_AUTHORIZATION_RECHECK_SECONDS` because it covers both identity and instrument authorization.
- At each deadline, the server re-verifies the exact Firebase ID token originally supplied at handshake, using the verifier's revocation check.
- The refreshed verified principal must exactly match the principal established at handshake. Identity verification failure closes with `4401`; identity-provider unavailability closes with retryable `1013`.
- Only after identity revalidation succeeds does the server recheck the canonical instrument mapping, active status, and account entitlement. Missing/revoked entitlement still closes with `4403`.
- Revalidation runs on a monotonic deadline independent of market update frequency. The configured 60-second interval is the maximum intended periodic recheck cadence; this is not instantaneous revocation.

Added regression coverage for Firebase token rejection during an idle subscription, identity-provider outage during recheck, entitlement revocation during an idle subscription, and the existing continuous-update revocation case.

This hardening does not prove deployed Firebase credentials, production revocation latency, or end-to-end mobile behavior. Exact-head CI must pass before counting this acceptance criterion as verified.


## Stage 1 backend credential-representation hardening — 2026-11-07

A focused secret-handling review found that `Settings.__repr__` already hid the Databento API key and Firebase project identifier, but the backend WebSocket shared token was still a normal dataclass field and therefore appeared in the generated representation.

Changed:
- Marked `market_data_ws_token` as `repr=False`, matching the existing treatment of other backend-sensitive configuration values.
- Added `backend/tests/test_config_security.py` to assert that the WebSocket token, Databento key, and Firebase project identifier never appear in `repr(Settings)`, while non-sensitive environment metadata remains available for diagnostics.

Verification boundary:
- The change is implemented on `phase-2/market-data-foundation`.
- Exact-HEAD CI must pass before this control is counted as verified.
- This prevents accidental exposure through the dataclass representation; it does not replace deployment secret-manager controls, log review, credential rotation, or production smoke tests.

## Stage 1 dependency update monitoring — 2026-11-07

Added `.github/dependabot.yml` to request weekly dependency update pull requests for:
- npm dependencies at the repository root;
- pip dependencies under `/backend`;
- GitHub Actions dependencies under `/`.

All update pull requests target `phase-2/market-data-foundation`; Dependabot is configured with a maximum of five open update pull requests per ecosystem and a `dependencies` label.

Verification and security boundary:
- This configuration schedules dependency update pull requests; it is not a vulnerability scan and does not itself prove that Dependabot security alerts or security updates are enabled in repository settings.
- The repository still has no committed root `package-lock.json`; the current workflow still uses `npm install`, so frontend dependency resolution is not yet reproducible.
- Backend requirements still use version ranges and no backend lockfile was added.
- No dependency was upgraded, and no dependency audit or application test was run in this configuration-only slice.
- The workflow file `.github/workflows/ci.yml` remains unchanged. Exact-HEAD CI and validation of Dependabot PR creation remain pending.
- No overall or Stage 1 percentage credit is claimed for this monitoring configuration alone.


## Stage 1 CI backend dependency audit — 2026-11-07

Extended the existing GitHub Actions test/build workflow with a backend dependency vulnerability audit:
- Installs `pip-audit` in the CI runner after backend test dependencies are installed.
- Runs `pip-audit -r backend/requirements-dev.txt`, covering the backend runtime requirements included by that file and its development/test requirements.
- A reported known vulnerability or audit execution failure will fail the CI job instead of being silently ignored.

Scope and limitations:
- This checks resolved Python dependency versions against the vulnerability data available to pip-audit at run time; it does not pin dependencies or make resolution reproducible.
- Frontend dependency auditing is now wired into CI with `npm audit --audit-level=high` after `npm install`. Because no `package-lock.json` is committed, the audit checks the dependency graph resolved during that workflow run; it does not make frontend dependency resolution reproducible.
- Immutable SHA pinning for the three GitHub Actions used by this workflow is implemented and passed CI on commit `d41f8cdee9be31172ce8440b239cb53764a57251`. Secret scanning, container image scanning, and repository-level Dependabot security-alert settings remain outstanding.
- The backend `pip-audit` step passed on commit `d41f8cdee9be31172ce8440b239cb53764a57251`. The newly added frontend audit must pass on its own exact HEAD before it is considered verified. No security-clean claim is made from a dependency audit alone.
- Overall progress remains unchanged pending exact-HEAD CI evidence and acceptance-ledger review.


## Stage 1 CI supply-chain hardening — immutable GitHub Actions references (2026-11-07)

Updated the three external GitHub Actions used by `.github/workflows/ci.yml` from movable major-version tags to immutable commit references:

- `actions/checkout` → `11bd71901bbe5b1630ceea73d27597364c9af683` (tag `v4.2.2`)
- `actions/setup-node` → `49933ea5288caeca8642d1e84afbd3f7d6820020` (tag `v4.4.0`)
- `actions/setup-python` → `a26af69be951a213d495a4c3e4e4022e16d87065` (tag `v5.6.0`)

Each SHA was resolved from the corresponding action repository's Git tag reference before being written to the workflow. The version comment is for human readability; GitHub Actions executes the immutable SHA.

Verification boundary:
- This removes automatic tag movement for these three action dependencies; future action updates must deliberately verify and change the commit SHA.
- This does not pin dependencies installed by npm/pip, does not add lockfiles, and does not replace action-code review or a broader supply-chain policy.
- The updated workflow must pass on its resulting exact HEAD before this CI hardening is counted as verified. No overall or Stage 1 percentage increase is claimed from the edit alone.


## Stage 1 frontend dependency vulnerability gate (2026-11-07)

Added an `npm audit --audit-level=high` CI step immediately after frontend dependency installation. The gate fails the workflow when npm reports a high- or critical-severity advisory (or when the audit command itself fails).

Verification and limitations:
- The repository does not currently contain a committed `package-lock.json`; the GitHub API returned 404 for that path. CI's preceding `npm install` resolves dependencies in the runner, and npm audit checks that run's generated dependency graph.
- This improves vulnerability visibility but does not provide reproducible dependency resolution. A committed lockfile plus `npm ci` remains a separate requirement.
- The new audit has not yet run on the resulting commit at the time of this documentation change. Do not claim it passed until exact-HEAD CI finishes.
- No overall or Stage 1 progress increase is claimed from adding a gate alone.


## Frontend dependency audit remediation (2026-11-07)

The first exact-HEAD run of the new frontend `npm audit --audit-level=high` gate failed and reported 8 findings (1 moderate, 5 high, 2 critical). The affected dependency groups in the audit output were:

- `@grpc/grpc-js`, reached transitively through Firebase/Firestore. The Firebase Firestore dependency range held the gRPC client on a vulnerable release line. A root npm override now selects `@grpc/grpc-js ^1.14.7`, which is beyond the patched `1.14.5` release identified in the upstream advisory.
- `vite` / `esbuild`. Vite is raised from the 4.x line to `^6.4.4`, the patched Vite 6 release for the advisory reported by CI.
- `vitest` / `tinypool`. Vitest is raised from 0.34.x to `^4.1.12`, whose dependency line includes patched Tinypool 2.1.2 or later.

Compatibility intent: Vite 6.4.4 remains within the Vite 6 major line supported by the existing React plugin 4; Vitest 4.1 requires Node 20 or newer, matching the workflow's Node 20 setup. The repository's test suite and production build must still pass on the resulting exact HEAD before these upgrades are accepted.

No lockfile was hand-authored. The repository still lacks a committed `package-lock.json`, so dependency resolution is not yet reproducible. The remediation is pending exact-HEAD CI, including a clean high/critical npm audit result, frontend tests/build, backend tests/audit, and container build. No overall or Stage 1 progress increase is claimed at this point.



## Frontend dependency audit remediation — exact-HEAD CI verified (2026-11-07)

The dependency remediation documented above is now verified by GitHub Actions run #638 on exact HEAD `82e43bed39297256b5caa2e6cb3fad59350e1718`:

- Frontend install completed and npm reported **0 vulnerabilities**; the explicit `npm audit --audit-level=high` gate also reported **0 vulnerabilities**.
- Frontend tests: **22 test files passed, 158 tests passed**.
- Frontend production build completed using Vite **6.4.5** (the compatible range selected by the manifest).
- Backend tests: **437 passed, 1 warning**.
- Backend `pip-audit`: **No known vulnerabilities found**.
- Backend Docker image build completed successfully.
- Every step in the single CI job completed successfully; workflow conclusion: **success**.

This closes the exact-HEAD verification gap for the dependency remediation and confirms the Vite/Vitest/gRPC override combination passes the current CI test/build pipeline. It does **not** make dependency resolution reproducible: no committed root `package-lock.json` exists, and CI still uses `npm install` rather than `npm ci`. Python dependency resolution also remains range-based rather than lockfile-pinned.

Non-blocking build observation: Vite emitted its existing warning that the minified JavaScript chunk exceeds 500 kB (reported bundle approximately 534.15 kB, gzip approximately 151.28 kB). This did not fail the build, but should be evaluated in a separately scoped bundle/code-splitting performance task; no speculative code splitting was introduced during this security remediation.

The backend test warning was present in the successful run and has not yet been attributed to a specific warning source in this checkpoint. Do not treat the test suite as warning-free.

Evidence:
- Workflow run: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42358624621
- Exact tested commit: `82e43bed39297256b5caa2e6cb3fad59350e1718`

No overall percentage increase is claimed in this note. The project-wide acceptance ledger and stage weighting have not been formally approved, and passing CI is verification evidence rather than a standalone measure of total project completion.


## Follow-up verification and warning attribution (2026-11-07)

The documentation-only HEAD `b8bd556826df52bef4152021669d0348e42513bb` was itself verified by GitHub Actions run #639:

- Workflow conclusion: **success** on the exact HEAD.
- Frontend: npm audit found **0 vulnerabilities**; **22 test files / 158 tests passed**; Vite 6.4.5 production build passed.
- Backend: **437 tests passed**; pip-audit reported **No known vulnerabilities found**.
- Backend Docker image build passed.

The single pytest warning is now attributed from the captured test output, rather than left unexplained: `StarletteDeprecationWarning` originates from `fastapi/testclient.py` and states that using `httpx` with `starlette.testclient` is deprecated, recommending `httpx2`. This is a test-client dependency compatibility warning, not a failed assertion. It remains open for a controlled compatibility review; no dependency substitution or warning suppression was made because the current suite passes and a blind switch could change test-client behavior.

Additional workflow-level warnings observed in the same job:
- GitHub reports the pinned checkout/setup-node/setup-python actions are being forced onto Node.js 24 because Node.js 20 action runtime is deprecated.
- The pinned actions have not yet been upgraded in this checkpoint. This is a CI-maintenance item; action SHA changes must be checked against official release tags and compatibility before editing.
- The container build emits expected environment/user notices (pip running as root and UID 10001 above the distro's SYS_UID_MAX); the image build still succeeds.

Dependency reproducibility remains unresolved. Root `package-lock.json` is absent and CI runs `npm install`. Do not hand-author integrity hashes or convert to `npm ci` until a lockfile is generated by npm itself and checked against the manifest/overrides. Python requirements also remain version ranges, so `pip-audit` passing does not establish a fully locked/reproducible environment.

Evidence:
- Exact-HEAD run #639: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42358903533
- Exact tested commit: `b8bd556826df52bef4152021669d0348e42513bb`

No overall or stage percentage increase is claimed. This checkpoint adds verification and accurately attributes an existing warning; it does not satisfy a new end-to-end acceptance criterion.


## Stage 1 CI runtime maintenance — immutable Node.js 24-compatible actions (2026-11-07)

After the previous exact-HEAD CI run completed successfully, the workflow's three pinned GitHub Actions were reviewed against their upstream release references. The old pinned releases generated GitHub's Node.js 20 action-runtime deprecation warning.

Updated `.github/workflows/ci.yml` to use immutable commit SHAs for the upstream Node.js 24-compatible releases:
- `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1)
- `actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1` (v7.1.0)
- `actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0` (v7.1.0)

The GitHub API resolved each immutable SHA from its named upstream tag, and the corresponding commit metadata reported verified signatures. The workflow's application runtime remains Node.js 20; this update concerns the JavaScript runtime used internally by the GitHub Actions themselves, not the Node version used to run the project.

Verification boundary:
- Previous workflow run #640 completed successfully on exact pre-change HEAD `b183968b0f76c0c682f4d9e0a843a665b277e5bc`, including frontend audit/tests/build, backend tests/audit, and Docker image build.
- The action upgrade is a new workflow change and is **not yet verified** until CI completes on the resulting exact HEAD.
- No application dependency, backend runtime, or application feature was changed in this slice.
- Root `package-lock.json` is still absent and frontend dependency resolution remains non-reproducible; backend requirements remain range-based.
- Vercel's separate build-rate-limit check is not the same as GitHub Actions CI and remains an external deployment limitation.

No overall or Stage 1 percentage increase is claimed from the workflow edit alone.

## Stage 1 static application security analysis — CodeQL workflow (2026-11-07)

Added `.github/workflows/codeql.yml` to run GitHub CodeQL analysis for both supported source-language groups:
- `javascript-typescript` for the React/Vite frontend.
- `python` for the FastAPI backend.

Workflow behavior:
- Runs on pushes to `main` and `phase-2/market-data-foundation`, pull requests targeting `main`, a weekly scheduled scan, and manual dispatch.
- Uses the interpreted-language `build-mode: none` for both language jobs; it does not run or execute application code as part of a build.
- Grants only the workflow permissions needed to read source/actions and upload code-scanning SARIF results (`security-events: write`).
- Pins CodeQL init/analyze to immutable commit `c793b717bc78562f491db7b0e93a3a178b099162` (release tag v4.32.5). The tag resolves to this commit; the commit metadata reports a valid verified signature. Checkout remains pinned to the previously verified immutable v7.0.1 SHA.

Verification boundary:
- The workflow file was committed to the project branch. A successful CodeQL run on this exact revision is still required before treating the scanner as operational.
- This workflow does not prove that repository-level secret scanning, push protection, Dependabot security alerts, or security configuration settings are enabled.
- CodeQL findings, if any, must be triaged; adding the workflow is not equivalent to a clean security audit.
- No application runtime behavior, market-data path, or SQLite schema was changed.
- No overall or Stage 1 percentage increase is claimed until the workflow has completed successfully and the security-analysis acceptance criterion is reviewed.


## CodeQL first successful run — exact HEAD verification (2026-11-07)

The new CodeQL workflow completed successfully on exact branch HEAD `f5a3a931e4bbaf70c53454f91811a915f13dc198`:
- Workflow run #2: `42363114204`
- JavaScript/TypeScript analysis job: success.
- Python analysis job: success.
- Both jobs completed initialization and analysis steps successfully.

This confirms the workflow is operational for both configured language groups on this revision. It does **not** establish that the repository has zero code-scanning findings; alert triage and repository security-setting verification remain separate tasks. No percentage increase is claimed from the successful workflow run alone.


## Frontend dependency lockfile and deterministic CI install — 2026-11-07

A root npm lockfile has now been generated by npm on the GitHub-hosted Node.js 20 runner (not hand-authored) and committed to the active foundation branch:
- `package-lock.json` uses lockfile format version 3 and contains 3,343 lines.
- The generated lock records registry tarball URLs and integrity hashes for resolved packages. Its root manifest records the current project dependencies and development dependencies, including Vite `^6.4.4`, Vitest `^4.1.12`, and the Firebase dependency.
- The lockfile-generation workflow completed successfully and ran `npm ls --package-lock-only --depth=0` to validate the root dependency tree before committing.

CI was then changed from `npm install` to `npm ci`, making the frontend CI install consume the committed lockfile without rewriting dependency resolution. The temporary workflow used to create the lockfile was removed after the lockfile commit landed.

Verification boundary at documentation time:
- Lockfile generation run [42363564698](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42363564698) succeeded on parent commit `e073ebac939d2a8b625dbc450b61b873971f0928` and committed the lockfile as `e872453bd7bd00a8c780e55b5243cc000f389288`.
- The CI run on the parent commit also succeeded, but it ran before `npm ci` was selected; it is not evidence that the new deterministic install has passed.
- CI run [42363908698](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42363908698) was started on the new `npm ci` workflow revision and was still in progress at this note. Its exact tested SHA is `bb1ddcac3ec694b6a54244bef4e5849b75111271`.
- CodeQL run [42363908709](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42363908709) was also in progress on that exact SHA.
- The temporary lockfile generator is no longer part of the branch. The `GITHUB_TOKEN`-pushed lockfile commit did not itself trigger CI, so a normal branch commit was used to trigger validation.

No overall or Stage 1 percentage increase is claimed by this dependency-hygiene task alone. The acceptance criterion for reproducible frontend dependency installation remains pending until `npm ci` and all downstream CI stages pass on the final branch HEAD. Python dependency ranges remain unlocked.


## Verified deterministic frontend install and security-doc reconciliation — 2026-11-07

The frontend dependency lockfile task is now verified on branch HEAD `033ec5f6865f2cae121ddab362674336d0e4649c`:
- CI run [42363936097](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42363936097) completed successfully on that exact SHA. The job completed the `npm ci` install, `npm audit --audit-level=high`, frontend unit tests, frontend build, Python dependency install, backend tests, `pip-audit`, and backend Docker image build.
- CodeQL run [42363936028](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42363936028) completed successfully on the same SHA for both JavaScript/TypeScript and Python analysis.
- Lockfile structural validation found 237 non-root package entries, each with a resolved registry location and integrity hash; root dependency declarations matched `package.json` without mismatch.

A stale security-baseline document was corrected so it no longer claims that the lockfile is absent or that dependency audits and CodeQL are missing. The documentation now distinguishes implemented CI checks from remaining repository secret scanning, container-image scanning, and runtime controls. This documentation correction does not itself increase the project progress score.

Verification scope: successful CI and CodeQL runs prove those configured jobs passed on the exact SHA above; they do not prove deployed Firebase configuration, production security, zero CodeQL alerts, or completion of all Stage 1 acceptance criteria.


## Strict environment CORS validation — 2026-11-07

A configuration-hardening slice was added on `phase-2/market-data-foundation`:
- Environment-loaded CORS values now accept only exact bare HTTP(S) origins. Wildcards, whitespace, URL paths, credentials, query strings, fragments, and malformed ports/URLs fail startup configuration parsing rather than being silently accepted.
- When `APP_ENV=production`, every configured CORS origin must use HTTPS. Exact local HTTP origins remain valid in development.
- Added focused tests for local development origin acceptance, wildcard rejection, path rejection, production HTTP rejection, and production HTTPS acceptance.

This closes a configuration-validation gap only. It does not prove the deployed allowlist is correct, does not add rate limiting, and does not replace live HTTPS/WSS, Origin, Firebase lifecycle, or abuse-control smoke tests. No overall or Stage 1 percentage is increased until CI verifies the new commit and the broader Stage 1 ledger is reconciled.


## Authenticated OHLCV request-boundary hardening — 2026-11-07

Added bounded query validation to `GET /v1/ohlcv`:
- Dataset, timeframe, raw symbol, provider, series type, bucket policy, calendar ID/version, and nanosecond query values now have explicit maximum lengths.
- Publisher and provider instrument identifiers are constrained to positive signed 32-bit values.
- Snapshot limit is constrained to 1–5,000 bars at the HTTP boundary. The effective server-side cap is also hard-limited to 5,000 even if the environment configuration is set higher; REST and WebSocket snapshots use the same effective cap.
- Added parameterized API tests for oversized strings, invalid identifier ranges, oversized nanosecond strings, and excessive response limits.

This does not implement per-account/IP rate limiting, proxy-aware abuse controls, HTTP body limits, or WebSocket frame-size configuration. CI on the resulting HEAD must pass before these changes are treated as verified acceptance evidence.


## WebSocket client-message and frame-boundary hardening — 2026-11-07

- Added a monotonic sliding-window guard for authenticated OHLCV WebSocket client pings: at most 20 pings per 10 seconds per connection; excess traffic closes with policy-violation code 1008.
- Unsupported post-subscription client messages now close with code 1008 instead of being silently ignored.
- The backend container starts Uvicorn with a 64 KiB WebSocket message-size cap and a 16-message inbound queue cap.
- Added unit tests for the ping-window limit and exact expiry boundary.

Scope limitation: these controls bound each connection's message behavior and frame/queue sizes. They do not provide a global per-IP/account connection limit or distributed HTTP rate limiting. Those require deployment-aware trusted-proxy and shared-state design; do not treat these per-connection controls as complete abuse protection. CI for the resulting HEAD is pending verification.


## WebSocket subscription identity bounds — 2026-11-07

- Audited the authenticated WebSocket subscription parser and added explicit maximum lengths before registry lookups: raw symbol 128 characters, timeframe 16 characters, canonical instrument ID 36 characters (UUID-width contract).
- Added parameterized API tests proving oversized raw-symbol, timeframe, and canonical-ID values close with protocol error 4400 before a subscription is established.
- Existing provider-mapping equality, canonical-instrument active-state, entitlement checks, Firebase revalidation, per-connection ping window, and bounded Uvicorn frame/queue settings remain in place.
- This is bounded input validation, not global HTTP rate limiting, per-IP/account connection limiting, or distributed abuse protection. Backend hosting provider/topology is not selected in the repository deployment guide, so a shared-state or edge rate limiter must not be guessed or represented as complete.
- Exact-HEAD CI and CodeQL verification are pending for the resulting commit.


## HTTP API response hardening — 2026-11-07

- Added response security headers to `/health` and `/v1/*`: content-type sniffing disabled, framing denied, restrictive referrer policy, and camera/microphone/geolocation disabled.
- Added explicit non-cache policy (`private, no-store, max-age=0`, `Pragma: no-cache`, `Expires: 0`) for API and health responses, including authentication failures and market-data responses.
- Added API tests for the full header set on health responses and no-store/security headers on unauthenticated API errors.
- These application headers do not provide TLS termination, frontend CSP, rate limiting, or deployment-edge protections. HSTS is intentionally not set here because TLS termination and trusted-proxy behavior are not yet confirmed for the backend deployment.
- CI and CodeQL verification are pending for the resulting HEAD.


## API cache-policy regression coverage — 2026-11-07

- Extended the successful authenticated OHLCV snapshot test to assert `Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache`, and `X-Content-Type-Options: nosniff` on a real populated snapshot response.
- This complements the existing health-response and unauthenticated-auth-error header tests, covering both successful market-data payloads and authentication failures.
- Exact-HEAD CI/CodeQL verification is pending; no project progress percentage is changed by adding test coverage alone.


## OHLCV nanosecond timestamp range enforcement — 2026-11-07

- The authenticated REST snapshot parser now rejects `start_ns` or `end_ns` values above `9223372036854775807` (signed 64-bit maximum), before those values reach pipeline/storage query operations. This closes the gap where a 19-digit decimal value could be syntactically accepted while exceeding the signed integer range used by backend persistence.
- Added API regression coverage for overflow on both query fields and for acceptance of the exact maximum signed 64-bit value on both lower/upper query bounds.
- Updated the security configuration reference with the timestamp range contract.
- This is bounded input/data-integrity validation; it is not HTTP rate limiting or a substitute for deployment-aware abuse controls. Existing SQLite implementation was not changed.
- Prior HEAD `3709a18` had CI and CodeQL success. Exact-HEAD validation for this change is pending; no project progress percentage is changed until the new acceptance evidence is verified.

- CI on intermediate commit `9cfce47` exposed a pytest collection error: the existing oversized-query parametrization decorator was temporarily attached to the new overflow test during insertion. The decorator was restored to its original test; exact-HEAD CI is rerunning on the corrected test file.


## Verified CI and security configuration checkpoint — 2026-11-07

Working branch: `phase-2/market-data-foundation`  
Verified HEAD before this documentation checkpoint: `01301eca926124cc7091a1269fbe4ede8bb3055a`  
Main HEAD at audit: `e3841681bc69b73619058deaf939df82ae5116a1` (unchanged).

### Exact-HEAD automated evidence

- CI run [42365951828](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42365951828) completed successfully on the exact HEAD.
- Frontend: 22 test files passed; npm audit reported 0 vulnerabilities; production build passed.
- Backend: 463 tests passed, 1 Starlette deprecation warning; pip-audit reported no known vulnerabilities; Docker image build passed.
- CodeQL run [42365951887](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42365951887) completed successfully for JavaScript/TypeScript and Python, and uploaded both analyses. Workflow success is not evidence that the alert inventory is empty; alert counts were not available in this audit.

### Repository security setting boundary

- GitHub repository metadata confirms the repository is public and user-owned, created on 2026-10-30.
- GitHub documents secret scanning and push protection as enabled by default for new public repositories owned by personal accounts. Administrators can disable them; this audit could not read the current repository-level setting or alert inventory. Do not mark the control fully verified until the Settings > Code security and analysis page and Security alert views have been inspected.
- Container image vulnerability scanning is not currently part of CI. The image is built successfully, but its OS/package vulnerability inventory is not yet scanned. Do not treat the successful Docker build as a security scan.
- No new scan action was added in this checkpoint: the available candidate scanner/action's supply-chain posture requires a separate review before adding a third-party CI dependency.

### Remaining Stage 1 security work

- Verify repository secret scanning and push-protection settings plus alert inventory.
- Add a reviewed, pinned container-image scanner and define severity/fixability policy.
- Reconcile backend dependency ranges and a reproducible lock strategy.
- Complete deployment-specific Firebase, HTTPS/WSS, Origin, rate-limit, and monitoring checks.

This verification does not change the owner-confirmed overall progress percentage. Passing CI validates only the configured checks on this commit.


## Configured provider dataset status consistency — 2026-11-07

- Corrected `GET /v1/market-data/status` to report the configured `databento_dataset` instead of a hard-coded `GLBX.MDP3` label. This keeps the unauthenticated status metadata aligned with the provider configuration actually used by ingestion and historical-source adapters.
- Added an API regression test that configures a non-default dataset (`GLBX.TEST`) and asserts that the status endpoint reports that exact value.
- This does not enable provider connectivity, certify a dataset entitlement, or change the current historical/educational-only development boundary.
- Exact-HEAD CI and CodeQL validation are required before treating this fix as verified. No progress percentage is changed by the code edit alone.


## Container image vulnerability scanning added to CI — 2026-11-07

- Added a Trivy image scan immediately after the backend Docker build. It scans both OS packages and application libraries in the locally built `dezzta-chart-backend:ci` image.
- The scan reports HIGH and CRITICAL vulnerabilities and fails the CI job when any matching finding is present; unfixed findings are not silently ignored.
- The third-party action is pinned to immutable commit `ed142fd0673e97e23eac54620cfb913e5ce36c25` (release v0.36.0). GitHub's tag object for v0.36.0 reported a valid verified signature. Its nested setup-trivy and actions/cache dependencies are also pinned to immutable SHAs in the inspected action metadata.
- Trivy scanner version is explicitly pinned to v0.76.2 rather than relying on the action's older default.
- This adds a repeatable container vulnerability check to CI. It does not prove the current image is vulnerability-free until the new exact-HEAD CI run completes, and it does not replace runtime/deployment scanning or a vulnerability remediation process.
- No progress percentage is increased before the scanner has run successfully and any findings have been triaged.



## Correction — preserve strict container vulnerability gate — 2026-11-07

A follow-up CI policy experiment on commit `1e09c5d` changed the image scan to block only findings with a reported fix. That relaxation was not sufficiently justified by exploitability, runtime exposure, or compensating-control analysis and therefore did not meet this project's fail-closed security standard.

The experiment was reverted on commit `1034d9f`:
- The original Trivy policy is restored: scan OS and application libraries at HIGH/CRITICAL severity, include unfixed findings, and fail CI on any matching finding.
- The full pre-existing progress history was restored after the experiment accidentally replaced rather than appended to this document.
- The 49 HIGH / 0 CRITICAL finding inventory from run `42367103349` remains an unresolved image-security issue. No claim is made that these findings are harmless or fixed.
- Next remediation work must inspect the exact base-image digest, package origins, fixed-version metadata, Debian security update availability, and whether a supported newer base image removes the findings. Any exception requires explicit risk acceptance; the CI gate must not be weakened merely to obtain a green run.

This correction is an incident record, not a progress increase. The strict scan will continue to block CI until findings are remediated or a separately reviewed, evidence-backed policy is approved.


## Container vulnerability diagnostic artifacts and base-image comparison — 2026-11-07

- Preserved the required Trivy gate unchanged: the production candidate image is still scanned for OS and library HIGH/CRITICAL findings, including unfixed findings, and any match still fails the CI job.
- Added an always-run JSON export of the current image scan so the full package/CVE/fixed-version metadata remains available even when the strict table scan fails.
- Added a feature-branch-only diagnostic build using the same backend Dockerfile and build context, changing only the Python base tag from `python:3.12-slim` to `python:3.12-slim-bookworm`. This candidate is diagnostic only and is not selected for deployment or production.
- Added a JSON scan for that candidate and a Markdown comparison summary. Diagnostic build/scan steps are explicitly non-gating; they cannot turn a failed strict scan green.
- Uploaded the reports as a 14-day GitHub Actions artifact using the immutable `actions/upload-artifact` v4 commit SHA `ea165f8d65b6e75b540449e92b4886f43607fa02`. Trivy remains pinned to the already reviewed action SHA and scanner version.
- The comparison counts unique vulnerability/package/installed-version tuples and separates HIGH from CRITICAL. A missing report is explicitly represented as unavailable rather than as zero findings.
- This is an observability and evidence-gathering improvement, not a vulnerability fix. The Bookworm image must still be built, scanned, checked for package compatibility, and reviewed before any base-image change. The strict current-image scan remains the required CI gate.
- Exact-HEAD CI and artifact contents are pending. No progress percentage is changed by adding diagnostics alone.


## Container scan findings and missing-report summary correction — 2026-11-07

- Inspected the completed CI run `42368580190` and downloaded its `container-vulnerability-reports` artifact (artifact ID `13572766556`). Frontend unit tests/build, backend tests, dependency audits, and Docker build passed; the strict Trivy image gate failed as configured.
- Exact Trivy report inventory for the current Debian 13.7 (Trixie) image: 49 HIGH package/version finding tuples, 13 distinct CVE IDs, 19 affected package names, and zero CRITICAL findings. The 49 count is not 49 distinct CVEs.
- Diagnostic Debian 12.15 (Bookworm) candidate: 40 HIGH plus 2 CRITICAL tuples (42 total), 17 distinct CVE IDs, and 19 affected package names. The two CRITICAL findings include `CVE-2025-7458` in `libsqlite3-0` and `CVE-2023-45853` in `zlib1g`. Bookworm is rejected as a safer replacement candidate; no production base-image change was made.
- Debian Security Tracker evidence confirms examples of unresolved stable-suite findings: Trixie `util-linux` `2.41.5-0+deb13u1` is listed vulnerable for CVE-2026-76642, while the fixed version is in newer testing/unstable; Trixie `acl` `2.3.2-2` is listed vulnerable for CVE-2026-54369; and Trixie `ncurses` `6.5+20250216-2` is listed vulnerable for CVE-2025-69720. See https://security-tracker.debian.org/tracker/CVE-2026-76642, https://security-tracker.debian.org/tracker/CVE-2026-54369, and https://security-tracker.debian.org/tracker/CVE-2025-69720. These records do not justify importing packages from unstable into the stable runtime.
- Fixed a real diagnostic-summary bug: when a JSON report was missing, the workflow previously converted it to an empty findings dictionary and displayed zero, which could falsely imply a clean scan. The summary now preserves missing as `NOT AVAILABLE`, while a present report with an empty `Results` list correctly reports zero. Inline assertions cover both cases.
- The strict Trivy gate is unchanged: HIGH/CRITICAL findings, including unfixed findings, still fail CI. No ignore rule, severity downgrade, or vulnerability suppression was introduced.
- This is a CI reporting correctness fix and security investigation evidence, not a remediation of the 49 Trixie findings. Overall progress remains unchanged until a new acceptance criterion is actually satisfied.


## Trixie security-update candidate diagnostic — 2026-11-07

The exact-HEAD Trivy artifact from run [42369053094](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42369053094) confirms:
- Current `python:3.12-slim` candidate: 49 HIGH, 0 CRITICAL unique vulnerability/package/version tuples.
- Bookworm comparison: 40 HIGH, 2 CRITICAL (42 total); it remains rejected as a replacement candidate.
- The strict Trivy gate failed as intended; frontend tests/build, backend tests, dependency audits, Docker build, and CodeQL passed on the same commit.

A further **diagnostic-only** candidate has been added to CI: retain the current Trixie base, apply Debian repository updates with `apt-get update && apt-get upgrade`, then build, runtime-smoke-test `/health`, and scan it with Trivy. The comparison report now includes this third candidate. This experiment does not alter `backend/Dockerfile`, does not change the strict required scan, and does not make any production base-image decision. It must pass the runtime smoke test and demonstrate a materially improved scan before it can be considered for a separately reviewed remediation.

The diagnostic workflow addition is not a completed security remediation or a Stage 1 acceptance. The exact final-HEAD CI result and artifact are pending. Overall progress remains unchanged.


## Alpine container base diagnostic — 2026-11-07

- The exact-HEAD diagnostic artifact from run [42369443589](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42369443589) shows that a Trixie image rebuilt with `apt-get update && apt-get upgrade` retains the same **49 HIGH / 0 CRITICAL** unique vulnerability/package/version tuples as the current image. The update-only candidate is therefore not a remediation and must not be promoted.
- The Debian Bookworm comparison remains worse at **40 HIGH / 2 CRITICAL** and is rejected.
- The current run's Trixie+upgrade candidate passed its `/health` runtime smoke test, but its vulnerability count did not improve. The strict current-image Trivy gate still fails as designed.
- Added a feature-branch-only diagnostic for `python:3.12-alpine`: build the same backend Dockerfile against Alpine, run an isolated `/health` smoke test, and export a Trivy JSON report for comparison. The candidate is diagnostic only; no production Dockerfile or base-image change is made. Build/runtime incompatibility or a missing report must remain visible as unavailable, not be treated as zero findings.
- This diagnostic experiment is not a security fix or Stage 1 acceptance. A production base-image change requires successful full dependency installation, backend test coverage, runtime smoke testing, vulnerability review, and a separate explicit decision.
- Overall progress remains unchanged; no Stage 1 acceptance criterion is awarded by adding a comparison job.



## Alpine diagnostic matcher correction — 2026-11-07

- Audited completed CI run [42369911702](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42369911702) on HEAD `7078a0ab4d0f44da80917da9ab34833f2ea9d5b5`. Frontend dependency audit, frontend tests/build, backend tests, backend dependency audit, Docker build, CodeQL, and all Debian diagnostic build/smoke/report steps completed successfully. The required strict Trivy scan failed with 49 HIGH / 0 CRITICAL findings, as intended.
- The exact-HEAD comparison summary showed current Trixie: 49 HIGH / 0 CRITICAL; Trixie plus `apt-get upgrade`: 49 HIGH / 0 CRITICAL; Bookworm: 40 HIGH / 2 CRITICAL. Neither Debian comparison is accepted as a production remediation.
- The Alpine report was unavailable. Source inspection found its AWK base-image matcher used a double-escaped dot (`\\\\.`) while the working Debian matchers use a single escaped dot (`\\.`). In an AWK ERE this does not match the literal dot in `3.12`, so the replacement guard can fail before the Alpine build.
- Corrected only the Alpine diagnostic matcher in `.github/workflows/ci.yml` to use the same single-escaped version pattern. This is a CI diagnostic correction, not a vulnerability remediation and not a production base-image change.
- The strict Trivy gate, severity thresholds, unfixed-finding policy, and production `backend/Dockerfile` remain unchanged. The corrected Alpine candidate must still build, pass its runtime smoke test, and produce a valid scan report before its findings can be compared.
- Follow-up CI triggered by this correction is pending at the time of this record. No overall progress or Stage 1 credit is awarded for this workflow-only fix.


### Strict container Trivy investigation — 2026-11-07

Latest audited branch HEAD before this investigation: `76e2e06f9afedfaeb5728caa0ac405c9e6dd5833`. Automated Tests run [42371490050](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42371490050) completed with failure at the required strict backend-image Trivy scan; CodeQL run [42371490129](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42371490129) passed. Frontend dependency audit, frontend tests/build, backend tests, backend dependency audit, and container build all passed.

The uploaded scan artifact was inspected (artifact `13573724056`):
- Current `python:3.12-slim` / Debian 13.7 image: **49 HIGH, 0 CRITICAL**, representing 13 distinct CVE IDs across OS packages. The report lists no fixed version for these findings; the dominant packages are util-linux family, acl, ncurses, SQLite, systemd, perl-base, and zlib.
- Debian Bookworm comparison: **40 HIGH, 2 CRITICAL**; therefore it is not an acceptable replacement.
- Trixie plus `apt-get upgrade`: **49 HIGH, 0 CRITICAL`; package versions/findings remained effectively unchanged.
- Alpine comparison did not produce a report because its diagnostic build failed: the Debian-specific `useradd` command is unavailable in Alpine (exit 127). The prior “Alpine not available” row was not a clean scan and must not be interpreted as zero findings.

No severity threshold was weakened, no Trivy ignore was added, and the production base image was not changed. This checkpoint updates only the Alpine *diagnostic candidate* to use Alpine's `addgroup`/`adduser` equivalents, preserving UID/GID 10001 and ownership, so CI can build, runtime-smoke-test, and scan that candidate. The result must be reviewed before any production base-image migration. If Alpine has no usable compatible build or still reports HIGH/CRITICAL findings, investigate a smaller hardened Debian-derived runtime image or other evidence-backed mitigation; do not hide findings.

Strict Trivy remains an active release blocker until the required scan passes without suppressing HIGH/CRITICAL findings. No overall progress credit is claimed for diagnostics or documentation.


## Strict Trivy remediation checkpoint (2026-11-07)

- Audited branch HEAD: `ae0d5f7db9bfd8b3dacba6abfce9724c17d43b11` on `phase-2/market-data-foundation`; `main` was not changed.
- Latest Automated Tests run `42372282172` completed with failure at the required production-image Strict Trivy scan. Frontend tests/build, backend tests, backend dependency audit, and production Docker build passed; CodeQL run `42372282139` passed.
- Downloaded and inspected the run's `container-vulnerability-reports` artifact. The current Debian-based production candidate had 49 HIGH and 0 CRITICAL findings. Debian Bookworm comparison had 40 HIGH and 2 CRITICAL; Trixie with apt upgrade still had 49 HIGH.
- The Alpine comparison image (Alpine 3.24.4) had 0 HIGH/CRITICAL findings across Trivy OS and Python library package results, and its runtime `/health` smoke test passed. This is a candidate backed by the exact CI artifact, not yet a production remediation claim.
- Applying the tested Alpine base and matching non-root user setup to the production Dockerfile. Removing obsolete Debian/Alpine comparison-image CI scaffolding so the required production scan remains the single authoritative gate; retaining the current-image JSON artifact.
- **Strict production Trivy status remains pending** until a new CI run builds the actual production Dockerfile, passes runtime checks, and passes the unchanged HIGH/CRITICAL scan with `ignore-unfixed: false` and `exit-code: 1`.
- No progress percentage is increased by this diagnostic or configuration change. Stage 1 remains provisional at 75%; overall checkpoint remains 20.90% pending verified acceptance-criteria reconciliation.


## Strict production Trivy remediation — verified (2026-11-07)

- Production remediation commit: `040cd7f6f905519255c8bfa7fc6f5fe85e2e2b14` (`security: switch backend image to verified Alpine base`).
- Exact-HEAD Automated Tests run [#42373092999](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42373092999) completed with **success**. Its required `Scan backend container image` step completed with **success**; the JSON export and artifact upload also succeeded.
- Exact-HEAD CodeQL run [#42373092954](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42373092954) completed with **success**.
- Downloaded and inspected artifact `container-vulnerability-reports` (artifact ID `13574522197`, SHA-256 `e876ff509d0ea312158bbcca44eb7702e67f183c469067f2eafd14a493d0bdfc`). Its Trivy JSON identifies Alpine `3.24.4`, image digest `sha256:2e6ffaf4681fc3e99deed9f2bc9efb4f08ef35e82cc1ac0c34fd0949460fbcc5`, and two result classes: Alpine OS packages and Python packages. Both report zero vulnerabilities; total HIGH/CRITICAL findings in the exported report: **0**.
- The required scan configuration remains unchanged: Trivy `v0.76.2`, vulnerability types `os,library`, severity `HIGH,CRITICAL`, `ignore-unfixed: false`, and `exit-code: 1`. No severity threshold was weakened and no findings were ignored.
- The production Dockerfile now uses `python:3.12-alpine3.24`; the image runs as UID/GID `10001:10001` and retains the `/health` Docker healthcheck. Frontend tests/build, backend tests, frontend/backend dependency audits, Docker build, strict Trivy scan, and CodeQL all passed on the remediation commit.
- **Disposition:** the Strict Trivy HIGH/CRITICAL vulnerability blocker is resolved for this exact image digest and CI run. This does not imply zero security risk, a complete security audit, or production release readiness. Future base-image/dependency changes must continue to pass the same strict gate.
- The next calendar task is an integration audit, not a new loader implementation: `backend/app/session_calendar_loader.py` and `backend/tests/test_session_calendar_loader.py` already exist. The loader validates schema, trusted SHA-256 pin, CME-domain HTTPS provenance, timezone, explicit effective-date coverage, duplicate/missing records, and ambiguous/nonexistent Chicago local times. Next inspect whether validated releases are connected to canonical instrument metadata and per-bar timestamp validation; do not duplicate the loader or claim any constructed fixture is an official CME schedule.
- No overall percentage or Stage 1 completion credit is assigned solely for clearing this CI blocker. The owner-confirmed overall checkpoint remains 20.90%; Stage 1 remains provisional at 75% pending a complete acceptance-criteria review.


## Calendar ingestion integration audit — 2026-11-07

### Verified current implementation
- `backend/app/session_calendar_loader.py` parses pinned versioned calendar artifacts and rejects digest mismatch, malformed/duplicate JSON keys, unknown schema fields, invalid CME provenance URL, timezone mismatch, incomplete effective-date coverage, duplicate dates, and ambiguous/nonexistent Chicago local timestamps.
- `SessionCalendarRegistry.for_instrument()` selects only the explicit `session_calendar_id` from `CanonicalInstrument` and requires an explicit release version.
- `backend/app/session_bar_validation.py` provides intraday session validation and a provider-bar entry point that resolves the point-in-time durable provider mapping before canonical instrument lookup. It checks raw symbol only after provider-ID mapping as a consistency assertion.
- `OhlcvIngestionService` already supports an optional `bar_validator` callback and calls it before persistence and in-memory pipeline mutation. Its rejection counters are observable.
- `Aggregator` deliberately skips deriving CME-session bars into higher timeframes until exact session bucket bounds are supplied. Existing tests cover this fail-closed behavior.
- Existing tests in `backend/tests/test_session_bar_validation.py` cover regular session, early close, maintenance, explicit closed date, missing coverage, metadata mismatch, required version, inactive/non-futures, unsupported policy/timeframe, sub-microsecond precision, point-in-time mapping, and symbol mismatch.

### Integration gap confirmed
- `backend/app/main.py` constructs `OhlcvIngestionService` with persistence and stream callback but does not pass `bar_validator`.
- `backend/app/config.py` currently has no trusted calendar artifact path, pinned SHA-256, calendar release version, or calendar-registry configuration.
- Therefore the validator exists and its isolated tests pass, but the application composition root does not yet activate it. Do not claim live application ingestion is session-validated.
- Do not wire a made-up calendar fixture or untrusted environment-only digest as an official schedule. A trusted release-manifest/pin and a verified calendar artifact are prerequisites for production activation. Until then, the integration must remain explicitly unavailable/fail-closed for any path that claims CME session validation.
- No session-aligned daily/weekly/monthly/quarterly aggregation was enabled. The current aggregator's CME skip is correct and must remain until the calendar resolver is integrated with exact session bucket bounds.

### Next implementation unit
Design the application-level calendar release source contract (trusted manifest/pin, immutable artifact bytes, explicit version) and dependency injection into `create_app()`; then wire `validate_provider_bar_session` into ingestion only when a complete trusted release is loaded. Add composition-root tests proving: no release means no CME session validation is claimed; a valid pinned release validates before persistence/pipeline mutation; mapping/calendar errors reject without mutating state. Keep synthetic test calendars labeled test fixtures only.

### Verification
- Latest exact-HEAD CI before this audit: Automated Tests [#42373445229](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42373445229) SUCCESS; CodeQL [#42373445285](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42373445285) SUCCESS.
- This audit changes no runtime behavior and earns no progress credit by itself.

## 2026-11-07 — Session calendar runtime ingestion integration

- Added explicit backend settings for a calendar artifact path, trusted SHA-256 pin, and exact release version. No calendar URL fetching or default/fabricated schedule is introduced.
- Added runtime loading that verifies the configured artifact through the existing strict loader, enforces a 16 MiB artifact size limit, and exposes only a sanitized availability state. Missing, partial, mismatched, or invalid configuration leaves an empty registry.
- Wired a provider-bar validator into the application composition root and exposed the ingestion service/runtime calendar state for operational inspection.
- The validator resolves provider identity through the durable point-in-time mapping first; it does not infer a canonical instrument from raw symbols. Active non-futures retain their non-CME path. Futures require an explicit loaded calendar version and session validation before persistence or pipeline mutation.
- Added composition/runtime tests for unconfigured fail-closed behavior, digest mismatch, release-version mismatch, successful pinned-fixture acceptance, and rejection before both persistence and pipeline writes.
- Test fixture source metadata is deliberately labelled test-only; it is not an official CME release and must not be configured in deployment.
- CME session-aligned higher-timeframe aggregation remains disabled pending an independently trusted, complete release with exact bucket-boundary semantics.
- This checkpoint records implementation scope only; progress credit remains pending until CI passes and the acceptance criteria are reviewed.


## 2026-11-07 — Calendar integration CI regression triage

- Automated Tests run [#42374317485](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42374317485) failed on commit `a9c8d035827af6b7b81d02fa58d7d49ecde86d05`: 458 passed, 11 failed. Frontend tests/build and CodeQL passed; backend dependency audit, container build, and Trivy were skipped because pytest failed.
- Root cause identified: existing API test helpers register ESZ6 as a futures canonical instrument but do not configure a matching pinned calendar release. The new application-level validator correctly fails closed, so those tests no longer ingest their fixture bars. Test harness now uses a clearly labelled, pinned test-only calendar artifact; it must never be deployed as an official CME schedule.
- A separate new runtime test incorrectly expected exactly one persisted row although the existing aggregator also writes derived intraday rows. Its assertion now verifies that the provider-sourced 1m bar was persisted; it does not enable CME session-aligned daily/weekly/monthly aggregation.
- No production calendar, synthetic market prices, or session schedule is added to runtime configuration. Progress remains unchanged pending a green exact-HEAD CI run.


## Stage 1 — Redis shared guard and container runtime verification (2026-11-08)

### Branch and CI checkpoint before this work
- Active branch: `phase-2/market-data-foundation`; HEAD before this unit: `c103cf98e4c8e1328415687f81e2dacadbe1a643`. Branch `main` was read for comparison only and was not modified.
- Automated Tests [#42377723802](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42377723802) and CodeQL [#42377723806](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42377723806) completed successfully on exact HEAD `c103cf9`.
- The backend test log reports 489 passed and one Starlette/httpx deprecation warning. Dependency audit, Docker build, and strict Trivy scan completed successfully; the exported image report showed zero HIGH/CRITICAL findings for that exact image digest. This is scoped scan evidence, not a claim of zero overall security risk.

### Verified Redis shared-guard implementation
- Added `backend/app/shared_guard.py` with atomic Redis Lua fixed-window HTTP limits and leased WebSocket connection caps shared across backend instances.
- Production configuration requires `REDIS_URL` with `rediss://`; the application pings Redis during lifespan startup and refuses to serve when the shared store is unavailable. HTTP Redis failures fail closed with 503; rejected limits return 429; WebSocket guard failures/capacity rejection close the connection.
- Redis key hash tags keep each multi-key Lua operation within a single Redis Cluster hash slot. Account subjects are SHA-256 digested before use in keys.
- Added Redis 7 as a CI service and real Lua integration tests. Exact-HEAD CI above exercised the scripts against Redis, rather than relying only on mocks.

### Runtime smoke-test gap and remediation
- The previous workflow built and scanned the backend image but did not start the image. The old local production smoke-test command in `docs/BACKEND_DEPLOYMENT.md` also omitted the now-mandatory Redis secret and would therefore fail startup.
- This change adds a container runtime smoke step using the CI Redis service, checks `/health`, then sends two requests through the Redis-protected `/v1/market-data/status` path with a one-request client limit and verifies 200 followed by 429. The test uses an unencrypted loopback Redis URL only inside the isolated CI network; production still requires managed Redis TLS.
- Updated deployment guidance to require a backend-only managed Redis secret, verify the `rediss://` scheme, and explain fail-closed startup. No provider credentials or real Redis credentials are added to source.

### Remaining boundaries
- No managed Redis provider or backend hosting platform has been selected or provisioned. Production DNS, TLS certificate validation, private networking, persistence/failover, and deployed smoke tests remain unverified.
- Proxy-aware client identity remains intentionally disabled; arbitrary `X-Forwarded-For` values are not trusted. Before public deployment, confirm the backend proxy topology and configure a narrowly trusted proxy policy if needed.
- Initial rate/connection defaults are not load-tested capacity guarantees. Redis Cluster client routing has not been verified; the key scheme is slot-compatible but the configured client is the standard Redis async client.
- Historical overall checkpoint remains **20.90%**; Stage 1 remains **75% provisional**. This CI/deployment-preparation work does not independently change the owner-confirmed overall percentage or establish Stage 1 completion.

### Files changed in this unit
- `.github/workflows/ci.yml`: start the built image and verify health plus real Redis-backed HTTP rate limiting.
- `docs/BACKEND_DEPLOYMENT.md`: correct production Redis requirements and remove the broken no-Redis production smoke command.
- `docs/PROJECT_PROGRESS.md`: record exact prior evidence, this validation scope, and remaining production boundaries.

### Exact-HEAD verification completed (2026-11-08)
- Automated Tests [#42432195466](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42432195466) completed with conclusion **success** on exact HEAD `a603d1f91e52a46b2eb23f8cc68eb7676b8097ca`.
- Frontend: 22 test files and 158 tests passed; production build succeeded; frontend bundle secret scan checked 3 files and passed.
- Backend: 489 tests passed, with one Starlette/httpx deprecation warning. Backend dependency audit and Docker image build passed.
- The new container smoke test passed: backend container became healthy, first Redis-protected status request returned HTTP 200, and the next request returned HTTP 429 under the one-request test limit.
- Strict Trivy image scan completed successfully; its report showed 0 HIGH/CRITICAL vulnerabilities for the scanned Alpine OS and Python package targets. This is scoped to this image and severity filter, not a claim of zero security risk.
- Vulnerability report artifact [container-vulnerability-reports](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42432195466/artifacts/13598435728) was uploaded successfully.
- CodeQL [#42432195494](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42432195494) completed successfully for both JavaScript/TypeScript and Python analysis jobs on the same exact HEAD.
- The CI smoke test validates container startup and shared Redis HTTP limiting in isolated CI only; it does not validate a managed production Redis endpoint, production proxy topology, persistent host volume, Firebase production identity, or deployed backend connectivity.
- The earlier “verification pending” note is superseded by this result. Overall progress remains **20.90%** and Stage 1 remains **75% provisional** because no new owner-approved acceptance-weight change or production deployment acceptance criterion was completed.


## 2026-11-08 — Stage 1 security configuration audit (five-work-package cycle)

### Baseline and branch safety
- Pre-change branch HEAD: `a4e391986ce28548546b386d35803d1396c9b04f` on `phase-2/market-data-foundation`.
- `main` was inspected and remained at `e3841681bc69b73619058deaf939df82ae5116a1`; no work was performed on `main`.
- Latest pre-change CodeQL run [#42433757134](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42433757134) completed successfully on the exact pre-change HEAD.
- Latest pre-change Automated Tests run [#42433757042](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42433757042) had frontend install/audit/tests/build/bundle-secret-scan and backend dependency installation/tests/dependency audit completed successfully; the Docker image build was still running at audit time. No final conclusion was available for that run.

### Five work packages handled
1. **Identity-path audit:** confirmed the backend verifies Firebase ID tokens with revocation checking and validates issuer, audience, subject, and authentication time. Real production Admin credentials and signed-token E2E behavior remain unverified.
2. **Production configuration audit:** found that production required TLS Redis but did not require `FIREBASE_PROJECT_ID`; the app could therefore start while authenticated routes had no project configured.
3. **Fail-fast configuration fix:** production settings now reject an empty Firebase project identifier. This is configuration validation only; it does not claim that Admin credentials are available.
4. **Deployment contract alignment:** documented `FIREBASE_PROJECT_ID` in the backend example environment and Fly template. The Fly template retains the selected `sin` region and a deliberate placeholder that must be replaced before deployment.
5. **Security/progress evidence:** updated deployment and security documentation, added a focused regression test for the missing-project rejection, and preserved all external production checks as open gates.

### Remaining Stage 1 / release gates
- Production Firebase Admin application credentials must be configured server-side and tested with valid, expired, revoked, and wrong-project tokens.
- Fly app name, actual Fly CLI validation, Machine/Volume provisioning, mounted-volume UID/GID permissions, SQLite restart persistence, and an application-consistent backup/restore drill remain unverified.
- Managed Redis TLS connectivity, Fly ingress client-IP trust policy, production CORS/HTTPS smoke tests, and deployment monitoring remain unverified.
- Public exposure of `/health`, `/v1/market-data/status`, and `/v1/instruments` still requires explicit owner approval.
- No resource was provisioned and no paid service was created.

### Progress accounting
- Historical owner-confirmed overall checkpoint remains **20.90%**; Stage 1 remains **75% provisional**.
- This work closes a code-level configuration gap but does not complete the external identity/deployment acceptance criteria. No progress increase is claimed pending exact-HEAD CI and criterion-level reconciliation.
- Indicator implementation state is unchanged: SMA/EMA/RSI/MACD/Bollinger calculation foundations and tests exist without visible chart integration; Footprint remains deterministic offline simulation; Heatmap and Liquidation Maps remain unverified and await owner visual references.


### CI regression follow-up — production configuration test isolation
- Exact-HEAD Automated Tests run [#42434126660](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42434126660) failed with **1 failed, 489 passed**; CodeQL [#42434126648](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42434126648) succeeded.
- Root cause: the existing TLS Redis negative test omitted the newly mandatory Firebase project identifier. It therefore failed earlier at the Firebase guard and never reached the Redis TLS assertion.
- Corrective change: the TLS-specific test now supplies a valid non-secret Firebase project ID, isolating the intended insecure-Redis condition. The dedicated missing-Firebase test continues to verify the new production requirement.
- No production validation was weakened; only the test fixture was corrected. Exact-HEAD CI must rerun before this correction is accepted.

## 2026-11-08 — Firebase Admin adapter verification tests

### Five-work-package cycle
1. Revalidated the active branch and exact HEAD before editing; the working branch was `phase-2/market-data-foundation` at `dc75cebe736d80ccb4a8ef2262b1ef4c43ca9093`. The `main` ref remained unchanged at `e3841681bc69b73619058deaf939df82ae5116a1`.
2. Confirmed both workflows on the exact baseline HEAD had completed successfully: Automated Tests [#42434289775](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42434289775) and CodeQL [#42434289748](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42434289748).
3. Audited `FirebaseIdentityVerifier` and found its Admin SDK adapter boundary had no direct tests for named-app reuse, initialization arguments, initialization failure normalization, or missing SDK behavior. Existing tests primarily exercised the injected verification callable.
4. Added focused tests with a fake Firebase Admin module to verify: the named project app is reused; a missing app is initialized with the configured project ID; every Admin verification call receives `check_revoked=True`; initialization exceptions are sanitized; and missing Admin SDK imports fail closed.
5. Recorded the new test scope and its production boundary here. These are deterministic adapter tests, **not** real signed-token tests and do not establish that production credentials, token expiry, revocation, or wrong-project behavior have been verified against Firebase.

### Files changed
- `backend/tests/test_identity.py`: Admin SDK adapter lifecycle and fail-closed regression tests.
- `docs/PROJECT_PROGRESS.md`: exact baseline, test scope, and remaining production validation boundary.

### Verification boundary and next actions
- The new tests have not yet run locally or in CI at the time of this record; accept them only after the exact-HEAD Automated Tests and CodeQL workflows complete successfully.
- Next, review whether the existing backend identity tests cover token claim mismatches, token expiry/revocation normalization, and route-level rejection consistently. Then strengthen frontend auth lifecycle tests without introducing a new test framework solely for superficial coverage.
- Production Firebase Admin credentials and real signed-token lifecycle remain an external deployment gate. No credentials or paid resources were created.

### Progress accounting
- Overall remains **20.90%**; Stage 1 remains **75% provisional**.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`
- Adding tests and documentation alone does not earn progress credit; the tests must pass and the milestone ledger must be reconciled before any percentage change.


## 2026-11-08 — Firebase Admin adapter tests: exact-HEAD CI reconciliation

- This entry supersedes the preceding note that said the new Admin SDK adapter tests were still awaiting CI. The branch remained `phase-2/market-data-foundation` at exact HEAD `6c8403464f5944b7b36b48cd33754fbb32166fbf` during this audit; the `main` ref remained `e3841681bc69b73619058deaf939df82ae5116a1` and was not modified.
- Automated Tests [#42434723776](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42434723776) completed successfully on that exact branch and SHA. The workflow log reports **22 frontend test files / 158 frontend tests passed**, **494 backend tests passed**, frontend production build passed, frontend bundle secret scan passed, backend dependency audit passed, Docker image build passed, and the Redis-backed container health/rate-limit smoke test passed. Pytest emitted one Starlette/httpx deprecation warning. The Trivy image scan and report-upload steps completed successfully; no broad claim of zero vulnerabilities or zero security risk is made here.
- CodeQL [#42434723800](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42434723800) completed successfully for both Python and JavaScript/TypeScript analysis jobs on the same exact SHA.
- The Firebase Admin adapter tests are therefore CI-verified. They validate named-app reuse, configured-project initialization, revocation-check argument enforcement, sanitized initialization failure, and missing-SDK fail-closed behavior. They are still mocked adapter tests, not real Firebase-signed-token production E2E tests.

### Frontend authentication lifecycle audit — five focused work packages
1. **Repository/CI integrity:** confirmed the active branch HEAD and exact-HEAD Automated Tests + CodeQL success; confirmed `main` was unchanged.
2. **Test harness:** inspected `package.json`, `package-lock.json`, and `vite.config.ts`. Vitest is configured through the `test` script, but no DOM renderer/test environment or React Testing Library package is installed in the lockfile.
3. **Existing frontend test quality:** current component tests use `renderToStaticMarkup`; this verifies static markup only and does not execute effects, event handlers, or Firebase observer callbacks.
4. **Auth implementation:** reviewed `AuthProvider.tsx`, `services/firebase.ts`, and `AuthPanel.tsx`. Firebase sign-in, registration, Google redirect, sign-out, auth-state observation, and ID-token retrieval are implemented. The auth provider lifecycle itself has no dedicated integration test file in the current source tree.
5. **Safe next implementation boundary:** do not pretend static rendering proves sign-in lifecycle. Add a real DOM-capable test harness and lockfile-consistent dependencies in a dedicated change, then cover initial observer state, signed-out/signed-in transitions, sign-in/register failures, token refresh, sign-out, and observer cleanup. Avoid hand-editing the lockfile or claiming lifecycle coverage before those tests run.

### Stage 1 acceptance boundary and progress accounting
- CI now verifies the repository-level frontend/backend test and build pipeline plus the isolated backend container/Redis smoke path. This closes the CI-pending note for commit `6c84034` but does not validate production Firebase Admin credentials, real valid/expired/revoked/wrong-project signed tokens, managed Redis TLS, Fly Machine/Volume permissions and restart persistence, off-host backup/restore, production ingress/CORS/HTTPS, or monitoring.
- Overall progress remains **20.90%**; Stage 1 remains **75% provisional**. No progress credit is assigned merely for CI completion or documentation reconciliation; a criterion-level weighting review and production-gate evidence are still required.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`


## 2026-11-08 — Firebase frontend configuration boundary and status semantics

### Five-work-package implementation cycle
1. **Exact branch/CI preflight:** started from branch HEAD `10a96951d18e71728e0d22128f174e2aa5170fd4`; `main` remained unchanged. CodeQL for this HEAD completed successfully; Automated Tests was still running when this unit began.
2. **Firebase app selection hardening:** `getFirebaseAuth()` now searches specifically for the Firebase default app rather than treating any named app as proof that a default app exists.
3. **Project-boundary enforcement:** a pre-existing default app is reused only when its API key, auth domain, project ID, and app ID exactly match the current `VITE_FIREBASE_*` configuration. A mismatch throws a sanitized configuration error before `getAuth()` is called; no credentials are logged.
4. **Service regression coverage:** added tests for incomplete environment configuration, default-app initialization and memoization, named-app-only initialization, reuse of a matching default app alongside named apps, wrong-project rejection, and Google account-selection parameters.
5. **Authentication status accuracy:** corrected `AuthPanel` so provider status `error` is displayed as `AUTH ERROR`, not the misleading `SIGNED OUT`; added static-render regression tests for error, unconfigured, and signed-in states.

### Files changed
- `src/services/firebase.ts`: select only the default Firebase app and enforce exact configured project/app identity before obtaining Auth.
- `src/services/firebase.test.ts`: focused Firebase configuration and app-selection tests.
- `src/components/AuthPanel.tsx`: accurately distinguish authentication errors from signed-out state.
- `src/components/AuthPanel.test.tsx`: static markup regressions for status presentation.
- `docs/PROJECT_PROGRESS.md`: record this security and test slice plus its verification boundary.

### Verification boundary
- These new tests are committed for CI execution; no local Vitest run is claimed from this GitHub-only editing session.
- The component tests use `renderToStaticMarkup`; they verify displayed status but do not execute browser events or React effects.
- Full `AuthProvider` lifecycle integration testing still requires a DOM-capable test environment and lockfile-consistent dependencies. The repository currently has neither jsdom/happy-dom nor React Testing Library in its package lock, so no dependency or lockfile was fabricated in this change.
- Production Firebase Admin credentials and real signed-token E2E (valid, expired, revoked, wrong-project) remain open external acceptance gates.

### Progress accounting
- Overall checkpoint remains **20.90%**; Stage 1 remains **75% provisional**.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`
- This implementation improves code-level Firebase app isolation and error-state accuracy; progress credit awaits exact-HEAD Automated Tests and CodeQL results plus the agreed acceptance ledger.


## 2026-11-08 — Firebase Auth initialization fails closed in React provider

### Five-work-package cycle
1. Rechecked active branch and exact HEAD before editing: `phase-2/market-data-foundation` at `faf171e5c0d53b90f96c17d475c3de365240afb3`; `main` remained unchanged.
2. Rechecked CI for that exact SHA: CodeQL completed successfully; Automated Tests had frontend tests/build, backend tests, and dependency audits successful while the backend image build was still running.
3. Reviewed the AuthProvider effect and action boundaries. `getFirebaseAuth()` could throw on a default-app/project mismatch before the provider installed its observer, and the same exception could escape a sign-in/register/sign-out action because initialization happened outside the action try/catch.
4. Added a single fail-closed resolution boundary. Initialization errors now become an explicit safe error state in the provider effect and user actions; they no longer escape as uncaught exceptions. Token retrieval also rejects with the sanitized provider-level message.
5. Added focused unit tests for successful resolution, initialization failure, and an unconfigured Firebase result.

### Files changed
- `src/auth/AuthProvider.tsx`: normalize Firebase initialization failures and prevent uncaught exceptions in effect/action boundaries.
- `src/auth/AuthProvider.test.tsx`: test the fail-closed resolver contract.
- `docs/PROJECT_PROGRESS.md`: record the implementation and exact verification boundary.

### Verification boundary
- This change is committed for exact-HEAD CI. No local test run is claimed.
- Resolver unit tests validate the initialization boundary but are not a full React DOM lifecycle test. Auth observer transitions, redirect completion, token refresh, and cleanup still need a DOM-capable integration harness.
- At the time of this edit, exact-HEAD Automated Tests was still in progress after frontend tests/build and backend tests had passed; backend image build and Redis smoke/security scan steps had not yet completed. CodeQL had completed successfully.
- No credentials, paid resources, Firebase production setup, or Fly resources were created.

### Progress accounting
- Overall checkpoint remains **20.90%**; Stage 1 remains **75% provisional**.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`
- This is a code-level fail-closed correction; no progress credit is assigned until exact-HEAD CI and criterion-level verification are complete.


## 2026-11-08 — Firebase Auth observer subscription boundary

### Five-work-package cycle
1. Rechecked the active branch HEAD (13526a0af359b8de060d10c767edc4295d7ef796) and current workflow state before editing. The branch remains phase-2/market-data-foundation; main remains untouched.
2. Confirmed exact-HEAD CodeQL success. Automated Tests had frontend tests/build, secret scans, backend tests, and dependency audits complete successfully; backend container image build was still in progress.
3. Identified a remaining exception boundary: observer registration itself was outside a try/catch. A synchronous SDK/setup failure could still escape the React effect. The observer error callback also left a potentially stale user in provider state.
4. Added subscribeToFirebaseAuth() as a narrow subscription boundary. It forwards signed-in/signed-out observer events, preserves the Firebase unsubscribe callback, forwards asynchronous observer errors, and converts synchronous registration failures into the provider's existing fail-closed error path. Observer errors now clear the user before setting error status.
5. Expanded AuthProvider unit coverage with three observer-contract tests: state-event forwarding and cleanup, asynchronous error forwarding, and synchronous registration failure handling.

### Files changed
- src/auth/AuthProvider.tsx: isolate observer registration, preserve cleanup, and clear stale user state on observer error.
- src/auth/AuthProvider.test.tsx: add observer contract and cleanup tests.
- docs/PROJECT_PROGRESS.md: record the change and verification limits.

### Verification boundary
- No local test run is claimed. The exact-HEAD CI run observed before this commit had not yet completed its backend container build, Redis smoke test, and image scan.
- The new tests exercise the observer subscription contract with mocked Firebase callbacks. They do not mount the React provider in a DOM, and do not prove real browser lifecycle, Firebase redirect completion, token refresh behavior, or production identity-token validation.
- A DOM-capable test harness remains a separate follow-up because the current dependency manifest/lockfile does not contain jsdom, happy-dom, or React Testing Library. No lockfile was hand-edited and no unverified dependency version was introduced.
- No production credentials or paid cloud resources were provisioned.

### Progress accounting
- Overall remains 20.90%; Stage 1 remains 75% provisional.
- Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.
- Code and mock-level test coverage improved, but exact-HEAD CI and end-to-end lifecycle acceptance remain outstanding.


## 2026-11-08 — Exact-HEAD CI closure and Stage 1 remaining-gates audit

### Five-work-package verification cycle
1. Revalidated the active branch ref and confirmed HEAD is `55eadd66d619accde6577b590f5f5b21b1d38270`; `main` remained at `e3841681bc69b73619058deaf939df82ae5116a1` and was not modified.
2. Re-polled the exact-HEAD Automated Tests workflow. Run [#42436063431](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42436063431) completed with conclusion **success**.
3. Inspected all job steps: frontend dependency install/audit, frontend unit tests, production build, frontend secret scans, backend dependency install/tests/audit, backend container build, Redis-backed container smoke test (health + 200 then 429 rate-limit behavior), Trivy HIGH/CRITICAL image scan, vulnerability report export/upload, and cleanup all completed successfully.
4. Confirmed exact-HEAD CodeQL run [#42436063369](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42436063369) completed with conclusion **success**.
5. Audited the remaining Stage 1 authentication and release evidence. Backend `FirebaseIdentityVerifier` has unit coverage for issuer/audience/subject/auth-time validation, revocation-check invocation, malformed/oversized tokens, SDK errors, project app initialization, and fail-closed behavior. HTTP and WebSocket authorization also check canonical instrument mapping and entitlement. The remaining gap is not the verifier unit layer: browser-level React AuthProvider lifecycle coverage and real deployment Firebase/Admin credential smoke tests remain outstanding.

### Verified status and boundaries
- Exact-HEAD Automated Tests and CodeQL are both green on `55eadd66d619accde6577b590f5f5b21b1d38270`.
- The CI Redis smoke test uses an ephemeral CI Redis service. It does not establish managed production Redis TLS, persistence, failover, or Fly network reachability.
- Trivy's CI step passed for the tested image at this commit; this is not a permanent guarantee against newly disclosed vulnerabilities after the scan.
- The AuthProvider tests remain mocked observer-contract tests. They do not mount/unmount the provider in a browser DOM or prove redirect completion, token refresh, or production session behavior.
- Production Firebase Admin credentials and signed-token E2E (valid, expired, revoked, wrong-project), Fly ingress trust, persistent-volume permissions, backup/restore, and deployed HTTPS/WSS smoke tests remain external release gates.
- No credentials, user data, paid cloud resources, or production services were provisioned.

### Next focused Stage 1 work
1. Add a DOM-capable frontend integration test environment with a dependency/lockfile update generated and verified consistently; do not hand-edit lockfile metadata.
2. Exercise AuthProvider mount, initial loading, signed-in/signed-out observer transitions, observer error, cleanup/unmount, sign-out, and token refresh behavior with controlled Firebase SDK mocks.
3. Re-run exact-HEAD frontend tests/build, full Automated Tests, and CodeQL.
4. Keep real Firebase Admin and deployment smoke checks explicitly external; do not mark them complete without real environment evidence.

### Progress accounting
- Overall remains **20.90%**; Stage 1 remains **75% provisional**.
- CI completion validates the current repository commit but does not by itself satisfy the outstanding browser lifecycle and production deployment acceptance criteria.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`



## 2026-11-08 — Auth lifecycle and release-gate evidence refresh (HEAD 70fdf42)

### Five-work-package audit
1. Re-read the active branch ref: `phase-2/market-data-foundation` is at `70fdf42e9cd9e6c79eae8d3a144a68f59d0ddd72`. `main` remains at `e3841681bc69b73619058deaf939df82ae5116a1`; no main ref was changed.
2. Verified the latest Automated Tests run `42436392709` and CodeQL run `42436392713` both target exact HEAD `70fdf42e9cd9e6c79eae8d3a144a68f59d0ddd72` and completed successfully. Vercel commit status is success.
3. Inspected `AuthProvider.tsx`, its tests, Firebase client initialization, Vite config, and the CI workflow. Firebase client initialization checks all required public config values and rejects a mismatched default Firebase app. The observer subscription boundary preserves unsubscribe and fails closed on synchronous or asynchronous observer errors.
4. Confirmed the frontend tests still only exercise the observer contract with mocked Firebase callbacks. There is no DOM environment in the dependency lockfile; actual provider mount/unmount, context transitions, and browser lifecycle are not yet tested. No dependency or lockfile change was attempted because a real package-manager environment to generate and verify the lockfile is not available through this repository connector.
5. Re-audited backend identity tests and deployment boundaries. Firebase Admin verifier tests use injected callables/fake SDK modules, not signed production Firebase tokens. Fly config remains a template; no production Fly Machine/Volume, managed Redis, credentials, encrypted off-host backup, or restore drill has been provisioned.

### Exact-HEAD CI evidence
- Automated Tests: [run 42436392709](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42436392709) — completed successfully; frontend tests/build, backend tests, image build, ephemeral Redis smoke test, and Trivy scan all succeeded.
- CodeQL: [run 42436392713](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42436392713) — JavaScript/TypeScript and Python analyses succeeded.
- Vercel commit status: success.
- The Redis service in CI is ephemeral; this is not evidence of production managed Redis TLS, persistence, failover, or Fly connectivity.
- Trivy success applies to the image scanned for this commit only.

### Corrections and remaining gates
- The preceding section's run evidence referred to commit `55eadd66d619accde6577b590f5f5b21b1d38270`, not the current documentation-only HEAD. This section records the separately verified exact-HEAD runs for `70fdf42`.
- Current AuthProvider integration gap: DOM mount/unmount and observable context lifecycle.
- Current identity integration gap: real signed-token checks for valid, expired, revoked, and wrong-project cases in an authorized test Firebase project.
- Current deployment gates: Fly UID/GID and volume permission/persistence checks, SQLite Online Backup API backup and restore drill, off-host encrypted backup/retention, trusted Fly proxy configuration, managed Redis network/reliability checks, deployed HTTPS/WSS smoke tests, and monitoring.
- Branch protection currently reports `protected: false`; changing repository governance settings requires explicit owner approval.
- No credentials, user data, or paid cloud resources were provisioned.

### Progress accounting
- Overall remains **20.90%**; Stage 1 remains **75% provisional**.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`
- This audit and documentation correction do not satisfy new implementation acceptance criteria and do not justify increasing the progress score.


## 2026-11-08 — Firebase ID-token observer coverage

### Authentication lifecycle hardening
- Switched the AuthProvider observer from `onAuthStateChanged` to Firebase `onIdTokenChanged`. The latter reports sign-in/sign-out state and ID-token refresh events, allowing the existing provider callback to receive updated Firebase User state after credential refresh.
- Retained the existing observer error handling and unsubscribe cleanup contract.
- Extended the mocked observer tests to assert that the subscription uses the ID-token observer and forwards an updated User instance for a same-account token refresh event.
- This is observer-contract coverage only. It does not replace the still-pending React DOM mount/unmount lifecycle test or a real Firebase signed-token E2E against an authorized test project.
- Exact-HEAD Automated Tests for parent commit `6c71eb3` were still running when this change was prepared; the new commit must receive its own full CI result before being considered validated.

### Progress accounting
- Overall remains **20.90%**; Stage 1 remains **75% provisional**.
- This implementation improves the authentication observer behavior, but acceptance criteria for actual browser lifecycle and production identity validation remain incomplete. Do not increase progress until the new tests pass and the broader criteria are met.


## 2026-11-08 — AuthProvider server-rendered context contract tests

### Verified repository test coverage added
- Added React server-rendered tests for the AuthProvider context boundary using the existing `react-dom/server` dependency; no new package or lockfile mutation was required.
- Tests cover the initial `loading` state when Firebase is configured, the explicit `unconfigured` state when Firebase configuration is absent, exposure of the expected auth action methods, and rejection of `useAuth` outside an AuthProvider.
- These tests intentionally do **not** claim browser DOM lifecycle coverage: server rendering does not run the provider effect, mount a browser DOM, exercise Firebase observer transitions, or verify unmount cleanup.
- The existing mocked observer tests remain responsible for the subscription callback, error forwarding, refresh callback, and unsubscribe contract.
- Exact-HEAD CI validation for this test addition is pending until the commit's Automated Tests and CodeQL runs complete.

### Remaining Stage 1 authentication gates
1. A DOM-capable test environment and real React mount/unmount lifecycle coverage.
2. Firebase Admin signed-token E2E for valid, expired, revoked, and wrong-project tokens against an authorized test Firebase project.
3. Production deployment and identity-boundary validation remain separate release gates.

### Progress accounting
- Overall remains **20.90%**; Stage 1 remains **75% provisional** pending exact-HEAD test results and outstanding integration/release acceptance criteria.
- Server-rendered context contract tests are additional unit coverage, not a substitute for DOM lifecycle or real signed-token E2E.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`


## 2026-11-08 — Firebase authentication error disclosure regression tests

### Security-focused test slice
- Exported the existing pure Firebase error-to-user-message mapper so it can be tested directly without mounting React or initializing Firebase.
- Added tests proving recognized Firebase error codes map to fixed Indonesian messages and unknown/provider-supplied error messages are not forwarded to the UI.
- Covered non-object/null error input and a synthetic sensitive-detail string to guard against accidental disclosure of provider internals or token-like text.
- This change does not alter authentication decisions, token verification, or Firebase SDK behavior; it makes the existing sanitization boundary directly regression-testable.

### Verification boundary
- Tests are committed for exact-HEAD CI execution; no local package-manager run is claimed.
- This is pure-function security regression coverage, not browser DOM lifecycle or signed-token E2E coverage.
- The existing DOM-capable React lifecycle and authorized Firebase signed-token E2E gates remain open.

### Progress accounting
- Overall remains **20.90%**; Stage 1 remains **75% provisional**.
- No progress credit is assigned until the exact-HEAD CI run passes and the Stage 1 acceptance ledger is reconciled.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`


## 2026-11-08 — Firebase Auth action contract regression coverage

### Implementation
- Expanded the existing Firebase SDK mocks so AuthProvider action methods can be asserted directly without changing production authentication behavior.
- Added six tests for email sign-in normalization, email registration normalization, Google redirect provider wiring, sign-out Auth-instance wiring, current-user ID-token retrieval, and rejection when no user is signed in.
- Tests obtain the AuthProvider context through React server rendering. They cover exposed action callbacks only; server rendering does not execute the provider effect, mount a browser DOM, or validate observer lifecycle/unmount cleanup.
- The lockfile does not contain installed package entries for jsdom, happy-dom, @testing-library/react, @testing-library/dom, or react-test-renderer. No dependency or lockfile changes were made.

### Verification boundary
- Exact-HEAD GitHub Actions validation is required for this test change; no local npm execution is claimed.
- Browser DOM lifecycle tests and real Firebase Admin signed-token E2E (valid, expired, revoked, wrong-project) remain open.
- Production Fly/Redis/backup/restore/deployed HTTPS-WSS gates remain external release requirements.

### Progress accounting
- Overall remains **20.90%**; Stage 1 remains **75% provisional**.
- The added tests cover AuthProvider action wiring but do not close browser lifecycle, real signed-token, or production deployment acceptance criteria.
- Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.


## 2026-11-08 — Firebase subject and UID consistency hardening

### Implementation
- Tightened the verified-principal claim boundary: when Firebase Admin returns both JWT `sub` and `uid`, the verifier now rejects a token payload if those identifiers disagree.
- Preserved the existing Firebase Admin signature, issuer, audience, expiry, and revocation verification path. This is an additional consistency check after SDK verification; it does not replace cryptographic token validation.
- Added a regression case to the invalid-claims matrix proving a mismatched `uid`/`sub` pair cannot produce a `VerifiedPrincipal`.
- Existing valid claim fixtures continue to represent matching identifiers. No SQLite, CME calendar, frontend behavior, dependency, or lockfile changes were made.

### Verification boundary
- The new regression test is committed for exact-HEAD CI execution; no local pytest run is claimed through the GitHub repository connector.
- This test exercises the decoded-claims validation boundary using the existing injected verifier seam. It is not a real Firebase signed-token E2E test.
- DOM lifecycle coverage and authorized Firebase signed-token E2E for valid, expired, revoked, and wrong-project cases remain open.

### Progress accounting
- Overall remains **20.90%**; Stage 1 remains **75% provisional** until exact-HEAD CI and the remaining integration/release acceptance criteria are satisfied.
- This targeted identity-consistency hardening does not by itself close the Stage 1 identity acceptance gate.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`


### Exact-HEAD CI verification — 2026-11-08

The Firebase subject/UID consistency hardening from commit `0e99dc039495a90abbea1649569e75eff7b864ee` is now verified by GitHub Actions on that exact HEAD:

- Workflow run [42439735705](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42439735705) completed with conclusion **success** for the push event on `phase-2/market-data-foundation`.
- The single `Test and Build` job passed all reported steps, including frontend dependency installation/audit, frontend unit tests and production build, frontend bundle secret scanning, backend dependency installation/tests/audit, container build, Redis-backed smoke test, and Trivy image scan.
- The combined commit status reports Vercel **success** for the same HEAD.
- The mismatched `uid`/`sub` regression case is therefore covered by the exact-HEAD backend test run. This remains a decoded-claims validation test using the injected verifier seam, not a real signed Firebase token E2E.

Remaining Stage 1 identity gates are unchanged: real Firebase signed-token E2E (valid, expired, revoked, wrong-project) and React DOM AuthProvider lifecycle coverage (mount/unmount, observer transitions/errors, token refresh, and cleanup). The existing frontend AuthProvider tests use helper-level mocks and server rendering; they do not execute browser effects.

Progress accounting remains unchanged: overall **20.90%**, Stage 1 **75% provisional**. Exact-HEAD CI verifies the targeted regression but does not close the outstanding lifecycle, signed-token, and production reliability acceptance criteria. No progress credit is inferred from CI completion alone.


### Auth observer lifecycle boundary hardening — 2026-11-08

Implemented a testable lifecycle boundary for the Firebase observer used by `AuthProvider`:

- Extracted the complete observer startup/state-transition path into `startFirebaseAuthObserver`; the React effect delegates to this boundary and returns its cleanup.
- Observer events are ignored after cleanup has deactivated the lifecycle, including callbacks already queued by the provider. Cleanup is idempotent and invokes the Firebase unsubscribe at most once.
- Initialization failure remains fail-closed; unconfigured Firebase does not manufacture a signed-out state; observer registration and asynchronous observer errors map to a sanitized error state.
- Added focused tests for signed-out/signed-in/error transitions, post-cleanup callback suppression, idempotent cleanup, initialization failure, unconfigured state, and synchronous registration failure.

Verification boundary: these tests exercise the complete extracted observer lifecycle boundary with Firebase observer mocks. They do **not** mount React into a browser DOM and do not replace the still-open React DOM mount/unmount integration test or authorized Firebase signed-token E2E. No dependency or lockfile was changed.


## 2026-11-08 — Firebase principal UID length validation

- Tightened the verified-principal boundary to reject a Firebase UID/subject longer than the documented 128-character maximum.
- Added regression coverage for an oversized matching `uid`/`sub` pair and for the supported `sub`-only fallback.
- Existing issuer, audience, auth-time, Firebase Admin signature verification, and revocation-check behavior are unchanged.
- Exact-HEAD verification completed on 2026-11-08 for commit `79ccd4c089f81be97dc831b4f86c9e64b37a84b3`: Automated Tests run #747 (`42441298097`) succeeded, including 25 frontend test files / 190 frontend tests, 497 backend tests, production build, Redis-backed container smoke test, dependency audits, and the Trivy HIGH/CRITICAL OS/library package scan. CodeQL run #105 (`42441298157`) also succeeded for JavaScript/TypeScript and Python, and the Vercel commit status was success. The Trivy report is scoped to HIGH/CRITICAL OS/library vulnerabilities; it is not a full secrets, misconfiguration, license, or all-severity audit. These CI results do not close the separate React DOM lifecycle, authorized Firebase signed-token E2E, or production infrastructure acceptance criteria.
- Overall progress remains **20.90%** and Stage 1 remains **75% provisional**; this targeted validation does not close the signed-token E2E or production release gates.



### WebSocket principal identity-drift regression — 2026-11-08

- Added a backend API regression test for a WebSocket session whose Firebase verifier initially returns one verified principal and returns a different principal at the scheduled authorization recheck.
- The test asserts the existing fail-closed behavior closes the socket with authentication failure (4401), rather than allowing the established subscription to continue under a changed account identity.
- This is test coverage for an existing identity revalidation branch; no production authentication behavior, Firebase configuration, token verification policy, SQLite schema, or market-data behavior was changed.
- Verification boundary: committed for exact-HEAD GitHub Actions execution. No local pytest run is claimed through the repository connector. This is not a real signed-token Firebase Admin E2E test.
- Overall remains **20.90%**; Stage 1 remains **75% provisional**. This additional regression test does not close the React DOM lifecycle, authorized Firebase signed-token E2E, or production reliability gates.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`

### Firebase principal claim-boundary regression coverage — 2026-11-08

- The first exact-HEAD CI run exposed two incorrect negative test expectations: the verifier intentionally accepts either a valid `uid` or, when `uid` is absent, a valid `sub`. Requiring each field independently contradicted the implemented fallback contract; this was a test defect, not a production verifier regression.
- Corrected the omission matrix to require the non-fallback claims (`iss`, `aud`, and `auth_time`) and added explicit positive coverage for both `sub`-only and `uid`-only principals, plus rejection when both subject identifiers are absent.
- Retained rejection of non-object claim payloads and existing issuer/audience mismatch, UID/subject drift, oversized identifiers, malformed/oversized tokens, SDK error normalization, named Firebase Admin app reuse/initialization, and `check_revoked=True` coverage.
- Verification boundary: correction is committed for exact-HEAD GitHub Actions validation; no local pytest run is claimed. These tests use an injected verifier/fake Admin SDK and are not real signed-token Firebase E2E coverage.
- Overall remains **20.90%** and Stage 1 remains **75% provisional**. This test correction does not close React DOM lifecycle, authorized Firebase signed-token E2E, or production reliability acceptance criteria.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`


### Exact-HEAD CI verification — Automated Tests #754 — 2026-11-08

- Workflow run [42446010425](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42446010425) completed with conclusion **success** for branch `phase-2/market-data-foundation` at exact HEAD `cf74d0eff49b1e642b226854468052f2506b565d`.
- The `Test and Build` job completed successfully, including frontend dependency installation and audit, frontend unit tests and production build, frontend bundle secret scanning, backend dependency installation and tests, backend dependency audit, backend container build, Redis-backed container smoke test, backend container Trivy scan, vulnerability report export, and report upload.
- The commit's combined status reports Vercel **success** for the same HEAD. CodeQL run [42446010422](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42446010422) was separately observed successful for JavaScript/TypeScript and Python.
- This confirms the repository's current automated CI and deployment status at this exact commit. It does not establish React DOM lifecycle coverage, real Firebase signed-token E2E, or production Fly Volume/backup/restore/Redis failover and deployed HTTPS/WSS acceptance.
- No source code or dependencies changed in this verification. Overall progress remains **20.90%** and Stage 1 remains **75% provisional**; CI success alone does not close the remaining Stage 1 integration and production reliability gates.
- `Perubahan progres: 0,00% — belum ada acceptance criteria baru yang terverifikasi.`


### Stage 1 evidence reconciliation — 2026-11-09

- The current working-branch tree at HEAD `d1e4a37169bf5c4f129db565bbf92a1a5eb0b72c` contains a root `package-lock.json` (lockfileVersion 3). The earlier Stage 1 audit text stating that no root lockfile exists is historical and must not be read as the current repository state.
- The exact-HEAD GitHub Actions workflow run [#784](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42618501125) succeeded at `d1e4a37169bf5c4f129db565bbf92a1a5eb0b72c`. Its job steps confirm `npm ci`, `npm audit --audit-level=high`, frontend tests, frontend production build, frontend bundle secret scanning, backend tests, backend dependency audit, container build, Redis/persistent-volume smoke test, and Trivy container scanning all completed successfully.
- This exact-HEAD CI evidence closes the automated clean-install/dependency-audit/CI portion of the CI reproducibility criterion. It does not close deployed Android/web smoke acceptance, Firebase signed-token E2E, Fly Volume production permissions/restart, off-host backup/restore drill, managed Redis TLS/failover/private networking, or production HTTPS/WSS and monitoring verification.
- React DOM lifecycle coverage remains unimplemented at this HEAD; no `jsdom` dependency or `src/auth/AuthProvider.dom.test.tsx` file is present in the audited tree.
- Stage 1 remains **75.00% provisional** under the historical equal-weight method. No percentage increase is awarded by this evidence reconciliation because the remaining partial acceptance groups are not fully closed and the scoring method remains unapproved. Do not describe Stage 1 as 100% complete.
- No production source, runtime configuration, or deployment resource was changed by this reconciliation.

### Exact-HEAD CI and Stage 1 reconciliation — 2026-11-09

Working branch: `phase-2/market-data-foundation`  
Audited HEAD: `f26c3d8421814796ed954b2a804eaeba5aeeca2c`

- Automated Tests [#787](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42628687958) completed successfully on this exact HEAD; all 25/25 job steps passed. The run verified `npm ci`, frontend dependency audit, frontend unit tests and production build, frontend bundle secret scanning, backend dependency installation/tests/audit, container build, Redis/persistent-volume smoke test, Trivy image scan/report export, and cleanup.
- CodeQL [#145](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42628687971) completed successfully on the same exact HEAD for Python and JavaScript/TypeScript. The combined commit status reported Vercel success.
- The root `package-lock.json` is present (lockfileVersion 3). Earlier statements in this file that describe a missing root lockfile are historical snapshots and must not be read as the current tree state.
- The frontend AuthProvider has a testable observer lifecycle boundary with helper-level tests for signed-in/signed-out/error transitions, callback suppression after cleanup, idempotent cleanup, initialization failure, unconfigured state, and synchronous observer-registration failure. It still lacks a React DOM mount/unmount integration test; no jsdom or equivalent DOM test dependency is present in the current package manifest.
- Firebase Admin verification code has unit coverage for issuer/audience, UID/subject consistency and length, malformed claims, and revocation checking via an injected verifier/fake SDK. Those tests are not real signed-token E2E using credentials and project configuration owned by the authorized production administrator.
- The SQLite backup helper creates an owner-restricted local consistent snapshot and checks SQLite integrity. It does not provide encryption, off-host transfer, retention, scheduling, or a restore drill.
- Production settings enforce Firebase project ID, TLS Redis URL, and HTTPS CORS constraints. Automated CI container smoke tests exercise Redis and a persistent volume, but they do not establish production Fly Volume permissions/restart behavior, managed Redis private networking/failover, deployed HTTPS/WSS, Android/web behavior, or production monitoring/recovery.
- Remaining Stage 1 acceptance gates therefore remain open: React DOM lifecycle test; real Firebase signed-token E2E; production Fly Volume verification; encrypted off-host backup/retention/restore; managed Redis TLS/private networking/failover; deployed HTTPS/WSS and Android/web smoke tests; production observability/fault recovery.
- Stage 1 remains **75.00% provisional** under the historical equal-weight ten-group model. No score increase is assigned from CI or documentation-only work. The scoring method and boundaries remain subject to owner approval.
- No application source, dependency manifest, lockfile, credentials, production configuration, or infrastructure was changed in this checkpoint.



### React DOM AuthProvider integration — 2026-11-09

- Added `jsdom@26.1.0` as a frontend development dependency and generated the root lockfile through the Node 20 CI runner. The generated `package-lock.json` was committed as `1826912f3e8b99ef242e19c8ac06dc5665a5f62a`; the final workflow is restored to clean `npm ci` with read-only repository permissions.
- Added `src/auth/AuthProvider.dom.test.tsx` with seven browser-DOM integration tests: initial mount/loading, signed-out and signed-in observer transitions, current-user rendering, safe observer error state, unmount unsubscribe and late-callback suppression, React StrictMode effect replay/cleanup, Firebase initialization failure, unconfigured state, and synchronous observer-registration failure.
- Initial run [#789](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42630725571) exposed one test-harness mistake: StrictMode wrapped only the child probe rather than the AuthProvider. The test was corrected so StrictMode wraps the provider itself; deprecated `react-dom/test-utils act` was replaced by `React.act`.
- Automated Tests [#790](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42631149393) completed successfully on source commit `55b7d4f8e86836500af0846ca7d89ab1f40cc3b8`. Frontend: 26 test files and 197 tests passed, including all seven DOM tests; npm audit reported zero vulnerabilities; production build and frontend bundle secret scan passed. Backend: all 517 tests passed; pip-audit reported no known vulnerabilities; container build, isolated Redis guard, non-root runtime, mounted-volume ownership, SQLite integrity/restart persistence, HTTP rate-limit rejection, Trivy scan, report export, and artifact upload passed.
- The same run generated the jsdom lockfile before `npm ci` and committed that generated file as the branch follow-up commit `1826912f3e8b99ef242e19c8ac06dc5665a5f62a`. The run therefore exercised the generated lockfile contents, although its checkout SHA was the parent source commit rather than the follow-up lockfile commit; the next clean workflow run is the exact-HEAD verification.
- CodeQL [#148](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42631149482) completed successfully for Python and JavaScript/TypeScript on source commit `55b7d4f8e86836500af0846ca7d89ab1f40cc3b8`; Vercel status was success for that commit.
- Trivy artifact [13681570393](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42631149393/artifacts/13681570393) was inspected. It covers the CI image `dezzta-chart-backend:ci`, digest `sha256:d0024931974be9799d5380f63d1a8a7394db5a43b7f34ca7ba7205d61dd9dab2`, Alpine 3.24.4 and Python package targets; it contains zero HIGH/CRITICAL findings in the configured OS/library scan. This is scoped to that CI image and scan configuration, not a production security certification.
- These changes close the React DOM lifecycle test sub-gate and remove the dependency-lockfile uncertainty. They do not close real Firebase signed-token E2E or any production deployment/backup/managed Redis/monitoring acceptance gate. Stage 1 remains **75.00% provisional** under the historical scoring method; no score increase is claimed until the remaining acceptance groups are fully closed and scoring criteria approved.
- Application runtime behavior, production credentials, database schema, and production infrastructure were not changed.


### Exact-HEAD validation after React DOM integration — 2026-11-09

- Working branch `phase-2/market-data-foundation` exact HEAD `0aaf2c7367aabc706e9b498eee1dafb95c81c986` passed Automated Tests [#791](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42632245788), all 25/25 workflow steps, after temporary lockfile-generation/push steps were removed and CI permissions returned to read-only.
- Frontend: `npm ci`, `npm audit --audit-level=high`, 26 test files / 197 tests, production build, bundle-secret scanner tests, and production bundle scan all passed.
- Backend: 517 pytest tests, pip-audit, Docker image build, isolated Redis shared-guard test, persistent-volume ownership/restart/SQLite integrity smoke test, Trivy scan, report export/upload, and cleanup all passed.
- CodeQL [#149](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42632245960) passed Python and JavaScript/TypeScript on the same exact HEAD; Vercel commit status was success.
- Manually inspected Trivy artifact [13682051497](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42632245788/artifacts/13682051497): CI image digest `sha256:54e829d9468ceef7349a124127e5f1529e445cef36a7b125e60784468c2d0963`, Alpine 3.24.4 and Python package targets, zero HIGH/CRITICAL findings in the configured OS/library scan. Scope limitations remain as documented above.
- Stage 1 remains **75.00% provisional**. Exact-HEAD CI and React DOM lifecycle gates are verified, but real Firebase signed-token E2E and production infrastructure acceptance remain open. No production resource or secret was modified.


### Stage 1 exact-HEAD validation and backup hardening — 2026-11-09

- Exact source HEAD validated: `7b6fa39ab0862e8ed8e436d95f64ff2207a78456` on `phase-2/market-data-foundation`.
- Hardened local SQLite backup publication: POSIX permission enforcement is now fail-closed when owner-only mode `0600` cannot be applied. Added regression tests for the mode and for preserving the previous destination on permission failure.
- Automated Tests [#794](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42636775435) passed on exact source HEAD. Frontend: 26 files / 197 tests. Backend: 519 tests. npm audit, pip-audit, production build, secret scanning, Docker build, isolated Redis and persistent-volume smoke tests, SQLite integrity/restart checks, Trivy scan, report export and upload all passed.
- Both new backup regression tests passed. CodeQL [#152](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42636775603) passed Python and JavaScript/TypeScript on the same source HEAD; Vercel status was success.
- Manually inspected Trivy artifact [13683362475](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42636775435/artifacts/13683362475). Alpine 3.24.4 OS and Python package targets each reported zero vulnerabilities in the configured scan. Scope is limited to the CI image and configured scanners.
- The React DOM AuthProvider integration gate is now closed by the seven committed DOM tests and exact-HEAD CI evidence. Do not carry forward older entries that say those tests are missing.
- Remaining Stage 1 production gates: authorized real Firebase signed-token E2E; actual Fly Volume permission/restart; encrypted off-host backup, retention and restore drill; managed Redis TLS/private networking/failover; deployed HTTPS/WSS and Android/web smoke; production monitoring/fault recovery.
- Stage 1 remains **75.00% provisional** under the historical equal-weight ten-group method. No percentage increase is assigned because the remaining production acceptance gates remain open and the scoring method still requires owner approval. No production resources or secrets were modified.


### 2026-11-09 follow-up — exact-HEAD CI #796 and authentication acceptance audit

- Active branch: `phase-2/market-data-foundation`; audited source HEAD: `855260b474c686e97b2ae2a744c77540a00c0f94`.
- CI [#796](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42637776798) is complete and successful on that exact HEAD; all job steps including cleanup passed. Frontend: 26 test files passed, clean install, npm audit, production build, and bundle secret checks passed. Backend: 519 tests passed and pip-audit found no known vulnerabilities. Docker, isolated Redis shared guard, non-root persistent-volume ownership, SQLite integrity/restart persistence, rate-limit smoke, Trivy scan and artifact export/upload passed.
- CodeQL [#154](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42637776819) passed Python and JavaScript/TypeScript; Vercel status passed.
- Inspected Trivy artifact [13682739863](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42637776798/artifacts/13682739863): configured OS (Alpine 3.24.4) and Python package targets reported zero vulnerabilities at HIGH/CRITICAL threshold. This is CI-image-only evidence.
- Auth integration review found `AuthPanel` exists but is not mounted in `src/App.tsx`; therefore the visible sign-in journey is not integrated into the app shell. The approved architecture direction calls for Firebase identity exchange into a short-lived, narrowly scoped WebSocket ticket, but issuance/signing-key lifecycle and real-provider E2E are not complete. Keep all of these within the open Firebase/auth production acceptance gate.
- Six production gates remain open: real Firebase signed-token and scoped-ticket E2E plus visible auth flow; actual Fly Volume permission/restart; encrypted off-host backup/retention/restore; managed Redis TLS/private networking/failover; deployed HTTPS/WSS and Android/web smoke; production monitoring/fault recovery.
- No Fly production app/Machine/volume, managed Redis, DNS, billing resource, production credential, or live provider feed was created or modified. These require authorized project-owner/admin access and secret-manager handling outside chat.
- Stage 1 remains **75.00% provisional**. No scoring change is justified by the CI run alone; production gates and scoring acceptance remain open. `main` was not changed.


### Stage 1 exact-HEAD follow-up — CI #799 and CodeQL #157 — 2026-11-09

- Exact branch HEAD: `7ce27502e1ef14ca65da79f366272778836ffe6d` on `phase-2/market-data-foundation`.
- Corrected `backend/README.md`: the WebSocket prototype authenticates using a Firebase Authentication ID token verified by Firebase Admin; it does not yet implement the separately approved short-lived, narrowly scoped WebSocket-ticket exchange. The documentation now explicitly blocks treating the prototype as the final production credential design.
- Automated Tests [#799](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42639532618) completed successfully on the exact HEAD. All 39 Test and Build job steps, including cleanup, completed successfully. Frontend clean install, audit, unit tests, production build and bundle-secret checks passed. Backend dependency install, 519 pytest tests, pip-audit, Docker build, Redis/persistent-volume smoke tests, Trivy scan/report export and upload passed.
- CodeQL [#157](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/42639533040) completed successfully for Python and JavaScript/TypeScript on the same exact HEAD. Vercel status was success.
- The open-PR/open-issue search returned no open pull requests or issues at the time of this audit.
- No runtime code, production credentials, production infrastructure, or deployment configuration changed. These CI results do not substitute for production acceptance.
- The six production gates remain open: authorized real Firebase signed-token E2E plus visible sign-in and scoped-ticket flow; actual Fly Volume permissions/restart; encrypted off-host backup/retention/restore; managed Redis TLS/private networking/failover; deployed HTTPS/WSS and Android/web smoke; production monitoring/fault recovery.
- Stage 1 remains **75.00% provisional**. No progress increase is justified by documentation-only changes or CI success alone. The scoring method remains subject to owner approval; `main` remains untouched.


---

## Indicator progress audit — 2026-11-13

Audit target before this documentation-only checkpoint: `600ff7ee7c5494ad894c762aa7e5644694de3175` on `phase-2/market-data-foundation`.
This section records repository evidence, not a claim that indicator features are complete or visible to users.

### Indicator status matrix

| Indicator / study | Verified implementation | Verified tests / safeguards | User-visible status |
|---|---|---|---|
| SMA 20 | `src/indicators/indicatorCalculations.ts`; rolling arithmetic mean of close values | Source-index alignment; null warm-up for first 19 bars; positive safe-integer period and finite input validation | Not integrated into chart controls or rendered overlay |
| EMA 20 | Same calculation module; SMA-seeded EMA with multiplier (2/(20+1)) | Source-index alignment; null warm-up for first 19 bars; invalid periods/non-finite values rejected | Not integrated into chart controls or rendered overlay |
| RSI 14 (Wilder) | Same module; average gains/losses use Wilder smoothing | First value appears at source index 14; flat-series edge case returns 50; rising-only edge case returns 100; finite input checks | Not integrated into a visible oscillator pane |
| MACD (12, 26, 9) | Same module; EMA(12) minus EMA(26), then EMA(9) signal and histogram | MACD line warm-up through index 24; signal warm-up through index 32; fast period must be smaller than slow | Not integrated into visible line/signal/histogram pane |
| Bollinger Bands (20, 2) | Same module; 20-close mean and population standard deviation × 2 | First complete band at index 19; non-negative finite deviation multiplier; finite values | Not integrated into visible chart overlay |
| Shared indicator hook | `src/indicators/useMarketIndicators.ts` | Reads `useMarketDataSnapshot()`; returns no indicator values unless source is backend, status is ready/degraded, and bars are non-empty; memoized by snapshot | Hook exists; no user-facing indicator selector or pane |
| Footprint (educational simulation only) | `src/education/simulatedFootprint.ts`; deterministic event-time bucketing into price cells | Buy/sell/unknown kept separate; delta = buy − sell; duplicate IDs rejected; invalid input and capacity overflow fail closed; bounded 10,000-event default ledger; reset and deterministic fixture tests | No chart rendering. Must display SIMULATED if later shown; not real trades/order flow |
| Heatmap | No implementation verified in source tree at this audit | No calculation/rendering test evidence found | Not implemented; await owner's reference image |
| Liquidation Maps | No implementation verified in source tree at this audit | No calculation/rendering test evidence found | Not implemented; await owner's reference image |

### Calculation and data-integrity details

- All five conventional indicators currently use the selected bar series' `close` values. They do not independently fetch market data.
- `calculateIndicators(bars)` returns arrays aligned one-to-one with the source bars. Warm-up entries are `null`, not synthetic or forward-filled values.
- The unit test file `src/indicators/indicatorCalculations.test.ts` covers SMA/EMA alignment and warm-up, RSI flat/rising cases, MACD line/signal warm-up, Bollinger population standard deviation, combined output lengths, invalid periods/non-finite values, and all 18 declared timeframe labels (`1s` through `3M`) using generated 40-bar test inputs.
- That timeframe test proves calculation helpers accept fixture bars labelled across those timeframe cases. It does **not** prove real backend data availability, timeframe selector enablement, exchange-session correctness, or deployed streaming support for every interval.
- The shared market-data architecture binds the hook to the exact validated backend snapshot identity and revision. DEMO/loading/unavailable/error states intentionally produce no indicator values.
- Footprint's fixture quantities are arbitrary simulation units. Unknown aggressor volume is never guessed into buy or sell. It has no provider/network adapter.

### UI and acceptance boundary

A source audit of `src/App.tsx` and `src/components/CandlestickChart.tsx` found the current app exposes chart, watchlist, settings, and timeframe navigation, but no indicator controls, indicator panes, or indicator overlay wiring. Therefore calculation foundations and tests are not equivalent to usable chart indicators.

No visual implementation is authorized by this audit. Keep the existing standard candlestick layout and spacing unchanged when Footprint is OFF. Only an explicitly enabled Footprint mode may later switch to the separately designed spaced-candle/cluster layout. Do not begin Footprint, Heatmap, or Liquidation Maps visual work until the owner supplies the relevant reference image(s) and the scoped blueprint is reviewed at the 40% project gate.

### Verification state and next actions

- Calculation and Footprint test files are present in the branch. Their presence is not a test-pass claim.
- At the time of this audit, Automated Tests run [43418208176](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43418208176) for `600ff7ee7c5494ad894c762aa7e5644694de3175` was pending with no jobs/results exposed yet.
- CodeQL run [43418208169](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43418208169) for the same SHA completed successfully.
- Next: obtain a completed exact-HEAD CI result; then add visible indicator controls/overlays/panes only under the approved scope, with interaction, timeframe-change, stale-series clearing, and rendering/performance tests.
- No overall project percentage is increased by this audit. Preserve the existing recorded progress accounting and the separate Stage 1 acceptance disposition.



---

## Android / Termux readiness audit — 2026-11-13

See [ANDROID_TERMUX_STATUS.md](./ANDROID_TERMUX_STATUS.md) for the full evidence matrix and acceptance gates.

- The read-only Android/Termux host preflight script exists and its automated CI test passed on the audited source HEAD.
- This only validates the inventory script and its safe behavior; it does not validate native backend execution on Android.
- The user's last reported Termux environment used Python 3.13; backend encryption test collection was blocked because `cryptography` was unavailable. OpenSSL 3.6.3 was reported, but that alone does not prove Python cryptography compatibility.
- Native Termux backend startup, complete backend tests on-device, SQLite restart persistence, Redis behavior, WebSocket/client connectivity, and Android background/recovery behavior remain unverified.
- **Termux support is incomplete and not accepted.** Docker CI on Python 3.12 Alpine is not a substitute for Android/Bionic validation.
- No percentage increase is awarded for this documentation audit. Stage 1 remains at its last recorded **75.00% provisional** and is not complete.


---

## Exact-HEAD verification follow-up — 2026-11-13

Audited documentation/source HEAD: `b4a9a742a2a34bcd621a5a1f87efea7bd3ab01cf` on `phase-2/market-data-foundation`.

- Automated Tests [#43419202810](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43419202810): **success** on this exact HEAD; all job steps and cleanup completed.
- Frontend: **26 test files / 211 tests passed**. The indicator calculation suite passed **7 tests**; simulated Footprint core passed **8 tests**, and Footprint fixture tests passed **4 tests**. These are calculation/simulation tests, not chart-rendering acceptance.
- Backend: **776 tests passed** on CI Python 3.12.16; backend dependency audit reported no known vulnerabilities; Docker image build, isolated Redis/shared-guard + persistent-volume smoke, container scan, and vulnerability-report export/upload all completed successfully.
- CodeQL [#43419202809](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43419202809): **success** on the same exact HEAD.
- No indicator UI was added by this verification. SMA/EMA/RSI/MACD/Bollinger calculations and Footprint simulation remain as recorded above; visible controls, overlays/panes, Heatmap, and Liquidation Maps remain incomplete.
- This exact-HEAD CI result closes the pending automated verification item for the recorded indicator calculation/simulation test files. It does not close live-data, UI, or visual acceptance.
- No progress percentage is increased from CI-only evidence. Stage 1 remains **75.00% provisional**; overall project progress remains at the last approved/historical **20.9%** checkpoint.

## Termux native test evidence update — 2026-11-13

The earlier Termux status entry is refined by later user-reported device results:

- Python 3.13.13 and pytest 9.2.0 were present in the latest reported test session.
- SQLite backup-focused tests passed **15/15**. Native backup/restore reported `INTEGRITY: ok`, `RESTORED_DATA: 6012.125`, `BACKUP_RESTORE_PASS`; file permission was `0o600`.
- The encrypted-backup tests remain blocked because the project interpreter cannot import `cryptography`. Do not describe SQLite-only backup tests as encryption tests.
- Official Termux package recipe `python-cryptography` version 50.0.2 satisfies the project's declared `cryptography>=50,<51` requirement and is the preferred native packaging route. Device repository availability and import under the project interpreter remain unverified.
- Native full backend startup, Redis/WebSocket, frontend connection, and Android process-restart/background validation remain open. Termux support is **not yet accepted**.
- No Stage 1 or overall percentage increase is assigned from these focused tests or documentation work.


## Exact-HEAD verification follow-up — 2026-11-13 (Termux documentation checkpoint)

Audited commit: `da7d000d789bdb445f0c551b7879beed89e5e7d4` on `phase-2/market-data-foundation`.

- Automated Tests [#43419736603](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43419736603): **success** on the exact audited SHA. Every step completed successfully, including frontend dependency install/audit, frontend unit tests/build, frontend bundle secret scanning, read-only Android host preflight test, backend dependency install/tests/audit, bounded synthetic SQLite outbox benchmark, backend container build, Redis shared-guard + persistent-volume smoke test, container scan, vulnerability report export/upload, and cleanup.
- CodeQL [#43419736562](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43419736562): **success** on the same exact SHA for JavaScript/TypeScript and Python.
- This closes the previously pending CI verification for the documentation checkpoint. It does not certify native Android/Bionic behavior or production deployment.
- Indicator calculation/simulation tests remain green on this exact HEAD through the full frontend test workflow. This confirms calculation/simulation regression coverage only; it does not add chart controls, overlays, oscillator panes, live Footprint data, Heatmap, or Liquidation Maps.
- Android host preflight remains a read-only inventory and its automated test passed. It does not install or prove `cryptography` on the user's Termux interpreter.
- No source code changed in this CI verification; no production infrastructure, credentials, or paid market-data provider was touched. `main` was not changed.
- Stage 1 remains **75.00% provisional** and overall project progress remains at the last historical **20.9%** checkpoint. CI success alone does not satisfy the outstanding production or native-device acceptance gates.


## Latest continuation checkpoint — 2026-11-13

Working branch: `phase-2/market-data-foundation` (do not modify `main`).

### Newly confirmed Termux blocker

The latest owner-reported Termux package query returns `python-cryptography` **48.0.1-1**, while `backend/requirements.txt` requires `cryptography>=50,<51`; the project interpreter still cannot import `cryptography`. This is a concrete repository-candidate mismatch, not an OpenSSL failure and not a SQLite backup failure. Installing 48.0.1 or lowering the dependency range is not accepted. The next safe action is to refresh package indexes and verify the configured mirror exposes a compatible 50.x package; if it does not, resolve the stale mirror/repository before installation. Full details and acceptance checks are recorded in `docs/ANDROID_TERMUX_STATUS.md`.

### Indicator progress documentation

`docs/INDICATOR_DATA_ARCHITECTURE.md` now contains the complete indicator acceptance matrix and latest available test evidence. The audited state remains:

- SMA 20, EMA 20, RSI 14 Wilder, MACD 12/26/9, and Bollinger Bands 20,2: calculation foundations implemented and unit-tested; visible chart controls/rendering/panes/legends/transition acceptance remain incomplete.
- Shared indicator hook: exact validated backend series only; no DEMO fallback; visible controls and rendering integration remain incomplete.
- Footprint: synthetic educational simulation only, marked SIMULATED; visual layout, owner reference image, approved blueprint, and live order-flow source remain unimplemented.
- Heatmap and Liquidation Maps: not implemented; owner reference images and reviewed blueprints remain prerequisites.

Latest inspected workflow evidence: frontend 26 files / 211 tests passed, including 7 indicator calculation tests, 8 Footprint core tests, and 4 Footprint fixture tests; backend 776 tests passed. These tests do not constitute visible indicator UI or Android-native acceptance.

### Progress percentages and release gate

- Stage 1 remains **75.00% provisional**, not complete, pending its remaining acceptance gates.
- Overall project progress remains the last owner-confirmed historical checkpoint **20.9%**; a freshly reconciled weighted percentage is still not established because the proposed milestone ledger has not been approved and scored criterion-by-criterion.
- No percentage increase is awarded for this documentation work, test-count totals, or commit count.
- The major UI expansion gate remains **40% overall**, with a scoped blueprint and owner review required before major implementation.

### Files updated in this continuation

- `docs/ANDROID_TERMUX_STATUS.md` — records the exact 48.0.1-1 package candidate and the safe corrective decision.
- `docs/INDICATOR_DATA_ARCHITECTURE.md` — records detailed acceptance states and latest inspected CI test totals.
- `docs/PROJECT_PROGRESS.md` — records the current blocker, indicator status, and unchanged progress accounting.

No source code, dependency constraints, encryption algorithm, production credentials, or production infrastructure were changed. `main` was not modified.

## Latest continuation checkpoint — 2026-11-13 (APK-first / ZERO COST)

Working branch: `phase-2/market-data-foundation`. Do not modify `main`.

### Owner's confirmed product direction

- Immediate delivery target is an Android APK installable and usable on the owner's Infinix GT20 (Android 15, aarch64).
- **ZERO COST** is a hard project constraint: prefer open-source/free tooling and avoid paid hosting, paid market-data subscriptions, paid APIs, paid build services, and paid publication. Disclose any unavoidable cost and seek a genuinely free alternative before proposing paid services.
- Google Play Store publication is explicitly deferred. Do not begin Play Store publishing, developer-account setup, or fee-related work unless the owner later asks.
- The owner is willing to consider a Termux distribution migration only if the project remains usable on the phone and a complete, verified backup/restore procedure exists. No uninstall, app-data clearing, or migration is authorized by this checkpoint.
- Preserve all existing features and do not trade away functionality to satisfy a zero-cost implementation. Clearly distinguish offline/demo behavior from real market data.

### Stage 1 and overall progress accounting

- Stage 1 remains **30/40 acceptance criteria = 75.00% provisional**. Ten external/operational acceptance gates remain open. This is the same 75% value recorded in earlier checkpoints, not a new increase.
- Overall project progress remains the latest owner-confirmed historical checkpoint **20.9%**. The newly proposed weighted ledger has not been approved/scored, so no freshly recalculated overall percentage is asserted.
- Do not increase either percentage for documentation commits, test counts, or APK workflow configuration alone.

### Android APK packaging audit

Verified workflow file: `.github/workflows/android-apk.yml`.

- Workflow supports manual dispatch and relevant source pushes on `phase-2/market-data-foundation`.
- Uses GitHub-hosted Ubuntu runner, Node 20, Java 21, Android SDK platform 35/build-tools 35.0.0, locked web dependency installation, Vite production build, and pinned Capacitor 7.4.3 tooling.
- Generates a temporary Android wrapper with application ID `com.dezzta.chart` and app name `DEZZTA CHART`.
- Runs Gradle `assembleDebug`, verifies the APK exists and is non-empty, calculates SHA-256, and uploads artifact `dezzta-chart-android-debug-apk` for seven days.
- This is a **zero-additional-build-fee CI route** using GitHub Actions; it does not establish a published APK artifact or successful installation on the owner's phone by itself.
- Current audit did not retrieve the exact successful Android APK workflow run, artifact ID, or APK SHA-256 for the APK previously downloaded by the owner. Do not invent or reuse an old APK download URL.
- **New owner-reported device evidence (2026-11-13):** the owner confirms that a trial DEZZTA CHART APK was successfully installed on the Infinix GT20. Record this as an owner-reported installation result, not as independently verified package identity or exact source-SHA provenance. The owner cannot resend the two previously seen images because of the app's upload limit; do not require them to proceed.
- Installation is now supported by owner report, but successful first launch, chart/navigation/touch behavior, persistence/restart, and correct offline/demo labelling remain unverified. The next APK acceptance step is to verify launch and core interactions on-device, then tie that result to a known APK artifact/checksum when available.
- The owner-reported installation result is not used to increase Stage 1's 30/40 provisional score because the historical acceptance ledger has not been reconciled to map this observation to a specific criterion and artifact.

### Indicator progress — complete tracker retained

The detailed acceptance matrix remains in `docs/INDICATOR_DATA_ARCHITECTURE.md` and the 2026-11-13 audit above. No indicator implementation status is upgraded by this checkpoint:

| Indicator / component | Verified calculation or engine | Visible feature status |
|---|---|---|
| SMA 20 | Implemented and covered by calculation tests; close-based, 20-bar warm-up | No chart toggle/overlay/legend integration |
| EMA 20 | Implemented and covered by calculation tests; SMA-seeded, 20-bar warm-up | No chart toggle/overlay/legend integration |
| RSI 14 Wilder | Implemented and covered by tests; first value at index 14 | No oscillator pane/scale/guides |
| MACD 12/26/9 | Implemented and covered by tests; line begins index 25, signal/histogram index 33 | No dedicated rendered pane |
| Bollinger Bands 20,2 | Implemented and covered by tests; population standard deviation, first band index 19 | No visible overlay/legend integration |
| Shared market-indicator hook | Exact validated backend snapshot only; no DEMO fallback | No user-facing controls/panes; stale-value transition acceptance remains |
| Footprint | Deterministic bounded synthetic educational simulation; buy/sell/unknown separated; SIMULATED provenance | No visual layout or live order-flow source; owner reference and reviewed blueprint required |
| Heatmap | No implementation verified | Not implemented; owner reference and reviewed blueprint required |
| Liquidation Maps | No implementation verified | Not implemented; owner reference and reviewed blueprint required |

Latest recorded CI evidence remains workflow #43420429575: frontend 26 files/211 tests, including 7 indicator calculation tests, 8 Footprint core tests, 4 Footprint fixture tests; backend 776 tests. This is regression evidence, not visible UI, live market-data, or Android acceptance. The normal candlestick layout and spacing must remain unchanged while Footprint is OFF; only explicit Footprint ON may activate the dedicated spaced-cluster layout. Do not begin Footprint/Heatmap/Liquidation Maps visual implementation before the respective owner reference image(s) and scoped blueprint review at the 40% overall gate.

### Termux blocker — corrected resolution

The authoritative current device evidence and corrected decision are in `docs/ANDROID_TERMUX_STATUS.md`. This supersedes older instructions elsewhere in this progress history that recommended switching to upstream `packages.termux.dev`:

- The owner's Termux is Google Play build `googleplay.2026.10.09`, `termux-tools 3.0.9`, `termux-keyring 3.15`, Android 15/aarch64.
- Its original `https://termux.net` source verifies successfully and offers only `python-cryptography 48.0.1-1`.
- Upstream `packages.termux.dev` requires a signing key absent from this Play build's keyring; APT rejected it with `NO_PUBKEY 5A897D96E57CF20C`. The original source was restored successfully.
- Keep the working Play build and its original source for now. Never bypass signature checks, install 48.0.1, weaken `cryptography>=50,<51`, or change AES-GCM/PBKDF2.
- SQLite backup tests previously passed 15/15, but encrypted-backup tests remain blocked until a compatible, authenticated package path is available. Any Termux migration requires a verified backup/restore plan and owner approval.

### Immediate next execution sequence

1. Reconcile and retrieve the exact APK workflow run/artifact the owner recalls, or dispatch a new workflow on the active branch if the connected GitHub Actions interface permits it. Do not claim an APK is ready until artifact and checksum are verified.
2. Verify the exact APK on the Infinix GT20; keep Google Play publication out of scope.
3. Continue closing Stage 1's remaining ten acceptance criteria with evidence, prioritizing no-cost paths and not claiming external production gates without owner-controlled credentials/resources.
4. Keep indicator progress documentation synchronized after each real implementation/test milestone.

No application source, dependency, encryption implementation, paid infrastructure, production credential, or `main` branch was changed by this documentation checkpoint.


## Latest continuation evidence — 2026-11-13 (APK owner report and exact-HEAD CI)

- Active branch HEAD verified as `f7728136a480925bca11feb51b56f3b59b67bbf6` on `phase-2/market-data-foundation`; `main` was not modified.
- Automated Tests run [#1029](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43441589186) completed successfully on that exact HEAD. Its `Test and Build` job completed successfully.
- CodeQL run [#387](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43441588920) completed successfully on the same exact HEAD. Vercel commit status is success.
- The CI artifacts on #1029 are the synthetic outbox benchmark and container vulnerability reports; **they are not Android APK artifacts**. No Android APK artifact/checksum was inferred from these CI results.
- Owner reports a trial APK was installed successfully on the Infinix GT20. This is useful device evidence, but exact APK workflow run, artifact identity, checksum, launch, and interaction evidence are not yet linked to it.
- Stage 1 remains `30/40 = 75.00% provisional`; overall progress remains the historical `20.9%`. No score uplift is assigned until the acceptance ledger maps the owner report to a specific criterion and the remaining operational gates are evidenced.
- Indicator status remains unchanged and is fully tracked in `docs/INDICATOR_DATA_ARCHITECTURE.md`: SMA 20, EMA 20, Wilder RSI 14, MACD 12/26/9, and Bollinger Bands 20,2 have tested calculation foundations but no visible chart controls/panes/overlays; the shared hook has no user-facing integration; Footprint is SIMULATED only; Heatmap and Liquidation Maps are not implemented. Do not claim visible/live indicator completion from CI tests.
- No source code, dependency constraints, production credentials, paid infrastructure, encryption design, or `main` branch were changed.


## Verified Android APK build — 2026-11-13

A fresh Android debug APK build completed successfully on the active branch.

- Workflow run: [#43442780935](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43442780935)
- Source branch: `phase-2/market-data-foundation`
- Source commit: `ba05d72d87a6c228fd6fb242ea37507636d5081e`
- Workflow job: `Build installable Android debug APK` — completed successfully.
- All 14 substantive steps completed, including locked web dependency installation, web production build, pinned Capacitor Android wrapper generation, Gradle `assembleDebug`, APK non-empty verification, and artifact upload.
- Artifact: `dezzta-chart-android-debug-apk`, artifact ID `14046691238`, 3,874,510-byte ZIP, expires 2026-11-20 14:28:37 UTC.
- GitHub artifact ZIP SHA-256: `bdc373a056bb2d4fe7d0e228e851a0e15e85575b91d5685f17e546e8a3dd30d7`.
- Artifact was downloaded and inspected in the audit environment. It contains `app-debug.apk` (4,233,778 bytes); ZIP integrity test passed.
- Extracted APK SHA-256: `d1203014fc16bbfd0a823ceb2fdae2bab0f855f554bec3393fad44d2b0e1de49`.
- APK file signature/container inspection identifies it as an Android package; the APK archive integrity test passed.
- Workflow commit `ba05d72...` only adds a clarifying comment to the existing Android APK workflow. No app source, package manifest, dependency lock, encryption, or production configuration changed in that trigger commit.
- Vercel status on the workflow source commit is success.
- The owner's earlier trial APK installation on the Infinix GT20 remains owner-reported evidence. It is not yet proven to be this exact artifact. First launch, package identity on-device, chart interactions, persistence/restart, and offline/demo labelling remain unverified.

### Acceptance and progress accounting after APK build

- Android APK build/package artifact gate: **passed for this workflow run**.
- APK installation/launch on target GT20 for this exact artifact: **not yet verified**.
- This build does not by itself close the remaining Stage 1 external/operational gates.
- Stage 1 remains **30/40 = 75.00% provisional** pending criterion-by-criterion ledger reconciliation. Do not award additional percentage solely for a successful CI APK build.
- Overall project remains at historical **20.9%**; no new weighted ledger calculation is asserted.
- Indicator status is unchanged. Refer to `docs/INDICATOR_DATA_ARCHITECTURE.md` for the full calculation definitions, test evidence, visual acceptance matrix, owner-reference prerequisites, and mode constraints. An APK package build is not evidence that visible indicators are implemented or accepted.


## Owner confirmation — installation of the 4.23 MB APK (2026-11-13)

The owner confirms they installed the **4.23 MB `app-debug.apk`** on the Infinix GT20. This matches the extracted APK file size (4,233,778 bytes) from the sole APK contained in workflow run [#43442780935](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43442780935), artifact ID `14046691238`.

Evidence boundary:
- The workflow run contains exactly one artifact, `dezzta-chart-android-debug-apk`, and the ZIP contains exactly one APK, `app-debug.apk`.
- The owner-reported 4.23 MB installation therefore matches the only APK produced by that run by filename/size context.
- File size alone is not a cryptographic identity check. Do not claim that the installed device package has been matched to SHA-256 `d1203014fc16bbfd0a823ceb2fdae2bab0f855f554bec3393fad44d2b0e1de49` unless an on-device digest/package inspection is later available.
- Record installation on the target device as **owner-confirmed for the matching-size APK**. First launch, package identity, chart interaction, navigation, persistence/restart, and offline/demo provenance remain separate acceptance checks.

No Stage 1 percentage uplift is applied automatically. The historical provisional Stage 1 score remains 30/40 (75.00%) until the ten-group scoring ledger is reconciled criterion by criterion. Overall progress remains the historical 20.9%.


## APK static security review — 2026-11-13

The exact Android artifact from workflow run [#43442780935](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43442780935) was downloaded again and inspected in the audit environment.

### Artifact identity

- Workflow artifact ID: `14046691238`; ZIP contains exactly one file, `app-debug.apk`.
- APK size: **4,233,778 bytes**.
- APK SHA-256: `d1203014fc16bbfd0a823ceb2fdae2bab0f855f554bec3393fad44d2b0e1de49`.
- Package: `com.dezzta.chart`; version name `1.0`; version code `1`.
- Android manifest: min SDK 23; target SDK 35.
- The APK archive was readable and its ZIP integrity check passed.

### Manifest and signing observations

- Declared permissions observed: `android.permission.INTERNET` and the app-specific AndroidX dynamic-receiver permission `com.dezzta.chart.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`.
- No camera, microphone, contacts, SMS, or location permission was present in the decoded manifest.
- The application manifest has `android:debuggable=true` and `android:allowBackup=true`.
- The embedded signer certificate identifies itself as **Android Debug** (self-issued), RSA 2048-bit, SHA256withRSA. Certificate SHA-256 fingerprint: `1E:01:30:B0:59:CE:8C:DE:F8:42:FC:7A:D0:90:4B:43:6A:2F:FE:FC:09:54:1B:08:1E:40:BD:94:C1:7E:42:5B`.
- This matches the workflow's explicit `assembleDebug` output. A debug certificate and debuggable application are expected characteristics of a debug APK, but they are not suitable as the final public-release signing/configuration.

### Antivirus-warning interpretation and limits

The owner reports that the phone's antivirus still flags the installed APK, while a manual scan reports no virus. The debug signing identity and `debuggable=true` setting are plausible reasons for a generic sideload/debug-build warning. They do **not** establish that the warning is a false positive, and this static audit does **not** prove the APK malware-free.

No third-party scanner upload was performed. The exact antivirus product, detection name, and detection category have not been supplied, so the specific warning cannot yet be attributed. Do not upload the APK to public scanning services without the owner's informed consent.

### Release-hardening actions before any public/release APK

1. Build a dedicated release variant with debugging disabled.
2. Define explicit Android backup/data-extraction rules and review what app data may be backed up.
3. Use a dedicated release signing key with a documented offline backup; never commit the key or passwords.
4. Rebuild and verify the release APK's manifest, certificate fingerprint, permissions, package identity, and artifact checksum.
5. Compare the exact antivirus detection label against the release artifact before drawing a conclusion.

This audit does not change the installed APK on the owner's device and does not certify it as malware-free. The current artifact remains a **debug/test APK**, not a production release.

### Progress and indicator accounting

- No Stage 1 or overall project percentage is awarded for this static audit.
- Stage 1 remains **30/40 = 75.00% provisional**; the ten zero-cost-constrained external acceptance gates remain open until their actual operational evidence exists.
- Overall project progress remains the historical **20.9%**; no new weighted calculation is asserted.
- Indicator acceptance is unchanged. The full current matrix, calculation definitions, test evidence, user-visible gaps, SIMULATED Footprint restrictions, and owner-reference prerequisites remain in `docs/INDICATOR_DATA_ARCHITECTURE.md`. No indicator receives credit from APK signing or antivirus analysis.
- No application runtime source, dependency, production credential, provider setting, paid service, or `main` branch was changed by this documentation record.


## Stage 1 blocker audit — ten external gates (2026-11-13)

A criterion-by-criterion review of `docs/STAGE_1_ACCEPTANCE_MATRIX.md` confirms that the remaining ten open criteria are **8, 20, 25, 30, 31, 34, 35, 36, 38, and 39**. They are not ten missing unit tests; each requires reproducible evidence from an actual owner-controlled operational environment.

| Criterion | Required operational evidence | Current blocker |
|---:|---|---|
| 8 | Host-side secret injection and leakage review | No production host configuration inspected |
| 20 | Real Firebase sign-in, expiry/revocation, entitlement, browser and Android flows | No authorized real-project E2E on a verified no-billing configuration |
| 25 | Self-hosted Redis TLS/ACL/private binding/persistence/failure test | No operational Redis host tested |
| 30 | Production-like backup restore with application records | Prior SQLite helper/isolated smoke evidence is not a complete production-like drill |
| 31 | Encrypted off-host backup, separate key custody, recovery and retention test | Termux Google Play package/keyring mismatch blocks the required `cryptography>=50,<51` dependency on-device; no verified second-device recovery drill |
| 34 | Host persistent-volume ownership, restart and disk-pressure test | No operational host volume inspected |
| 35 | HTTPS backend deployment and secret injection | No existing owner-controlled deployment endpoint verified |
| 36 | Browser and Android WSS through a reverse proxy | Depends on the unverified host/proxy deployment |
| 38 | Protected metrics/logs, bounded retention and dashboard | No self-hosted operational monitoring instance verified |
| 39 | Observed alert, acknowledgement, escalation and recovery exercise | No operational alert path demonstrated |

### Constraint resolution

- ZERO MONEY remains mandatory. Do not create paid/trial infrastructure or enable billing to force completion.
- Do not substitute local CI for production deployment evidence, or weaken authentication, TLS, backup encryption, or monitoring controls.
- The Termux blocker remains safely contained: keep the original working repository source; do not bypass APT signature checks, install the incompatible 48.0.1 package, lower the backend dependency, or change the AES-GCM/PBKDF2 design.
- This audit does not close any of the ten gates and awards no progress percentage. Stage 1 remains **30/40 = 75.00% provisional**; overall project progress remains the historical **20.9%**, not a new weighted calculation.

### Indicator progress

No indicator code or acceptance evidence changed in this audit. The complete indicator matrix, formulas, warm-up/index alignment, test evidence, UI acceptance gaps, Footprint SIMULATED-only boundary, and Heatmap/Liquidation Maps owner-reference gates remain in `docs/INDICATOR_DATA_ARCHITECTURE.md`. No indicator progress is awarded for Stage 1 blocker analysis.


## Owner-confirmed one-phone constraint — Stage 1 execution adjustment (2026-11-13)

The owner has one Infinix GT20 (Android 15) and no second phone, PC, or laptop. This was already stated; do not ask again. All execution plans must be phone-only and ZERO COST.

The ten external gates remain 8, 20, 25, 30, 31, 34, 35, 36, 38, and 39. Their revised phone-only feasibility is documented in docs/STAGE_1_ZERO_COST_GATE_PLAN.md and the matching acceptance-matrix addendum.

**Immediate attainable target:** criterion 30's same-device SQLite restore-to-fresh-path drill. The project already has:
- A standard-library SQLite Online Backup API helper with integrity checking, owner-only POSIX permissions, file fsync, atomic replacement, and parent-directory fsync.
- Device smoke evidence of SQLite integrity ok and a restored/read-back value.
- CI coverage that creates a consistent backup, encrypts/decrypts it, restores it, and verifies application-like instruments and bars records.

The remaining evidence gap is a consolidated owner-device restore report that verifies representative application records on the phone. This can be advanced without the cryptography package by testing the unencrypted SQLite restore path separately; it does not close criterion 31 or prove off-host disaster recovery.

**Hard limit:** criterion 31 cannot be accepted as encrypted off-host recovery with one device and no verified external destination. The Termux Play Store package/keyring mismatch continues to block the required cryptography>=50,<51 import on-device. Do not bypass signatures, lower the dependency, or weaken AES-GCM/PBKDF2.

The other local/CI subtests may advance, but they do not replace actual production host, public HTTPS/WSS, mounted volume, independent monitoring, or external alert/operator evidence. Do not change the 40-item production acceptance definition to force 100%.

Progress remains **30/40 = 75.00% provisional** and overall remains the historical **20.9%**; this constraint analysis awards no progress. Full indicator status remains in docs/INDICATOR_DATA_ARCHITECTURE.md and is unchanged: five calculation foundations tested but visible controls/rendering incomplete; shared hook UI incomplete; Footprint SIMULATED-only with visual reference/blueprint gate; Heatmap and Liquidation Maps unimplemented.


## Criterion 8 — repository-side secret leakage controls (2026-11-13)

Working branch: \`phase-2/market-data-foundation\`  
Implementation HEAD at this checkpoint: \`733663c73669c10b695e6b455794d2f8f1d2c3b8\`

### Changes recorded

- Extended \`scripts/check-frontend-bundle-secrets.mjs\` to inspect JavaScript, JSX, TypeScript, and TSX files as well as generated bundle formats.
- Added a CI scan of \`src/\` before the production frontend build. The existing post-build scan of \`dist/\` remains in place.
- Added a TSX regression fixture for a high-confidence GitHub token pattern. Findings contain only a relative path and pattern category; matched credential text is never returned.
- Extended backend settings representation tests to cover both \`repr()\` and \`str()\` for WebSocket token, provider key, Firebase project field, Redis URL/password, and session-calendar hash fields.
- Updated \`docs/SECURITY_CONFIGURATION.md\` to distinguish automated source/bundle checks from the remaining operational checks.

### CI evidence status

- Previous baseline commit \`4d1a3c5a79f02e248bd54afb1acbe80e92815ca5\` passed Automated Tests run [#43447996526](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43447996526) and CodeQL run [#43447996417](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43447996417).
- New exact-HEAD Automated Tests run [#43449331315](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43449331315) and CodeQL run [#43449331425](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43449331425) were in progress when this record was prepared. Do not treat their results as passed until the final conclusion is checked.

### Explicitly still open

- No owner-controlled production host or runtime secret-injection mechanism has been inspected.
- No runtime production logs/build-host logs have been reviewed from a real deployment.
- GitHub secret-scanning/push-protection settings, alert inventory, and full reachable repository-history scan have not been independently verified.
- The regex scanner covers selected high-confidence patterns only; it cannot prove absence of every credential format or obfuscated secret.
- CI and settings-representation tests do not prove that production secrets are injected securely or never logged by a host/runtime.

**Criterion 8 remains open / external verification required.** This work strengthens repository-side defense in depth only. It does not close Stage 1 criterion 8 or award Stage 1/overall project progress. Keep Stage 1 at **30/40 = 75.00% provisional** and overall progress at the historical **20.9%**; no fresh weighted percentage is calculated.


### Criterion 8 — exact implementation CI result (2026-11-13 correction)

The implementation commit \`733663c73669c10b695e6b455794d2f8f1d2c3b8\` was re-run after an earlier concurrency cancellation. The final attempt completed successfully:

- Automated Tests & Build [run #43449331315, attempt 2](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43449331315): **success**.
- CodeQL [run #43449331425](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43449331425): **success** for JavaScript/TypeScript and Python.
- Frontend source scan: **74 files checked**, passed before bundling.
- Production bundle scan: **3 files checked**, passed after bundling.
- Frontend scanner regression tests and Android host preflight tests passed.
- Backend suite: **780 passed in 24.40s**, including the expanded sensitive-settings representation test.
- Frontend build, dependency audits, synthetic SQLite outbox benchmark, backend container build, Redis/persistent-volume smoke test, and HIGH/CRITICAL container vulnerability scan all passed.

The CI run was executed against the exact implementation/test/workflow commit above. Later commits in the same branch only appended acceptance/progress/indicator documentation; they did not alter the tested application or scanner source.

**Acceptance boundary unchanged:** green CI and CodeQL establish repository-side checks only. They do not verify production host secret injection, runtime/build logs from a deployed host, GitHub secret-scanning settings/alert inventory, or the full reachable Git history. Criterion 8 therefore remains **open / external verification required**. No Stage 1 or overall progress credit is awarded.


### CI build-output / workflow-log spot audit — 2026-11-13

After successful CI attempt 2, the complete available workflow-job log for job \`131968105353\` (308,410 characters) was checked for high-confidence private-key PEM, AWS access-key, GitHub token, Stripe live-secret, credential-bearing Redis URL, and service-account private-key patterns. **Zero matches** were found. This is a bounded audit of this CI job's output only; it is not a scan of deployed runtime logs or every possible secret format.


## Criterion 8 — full reachable Git history audit (2026-11-13)

Implementation/workflow commit: `efdf9a9ecfa68647586cd89f819e76469e11d3df`

- CI now checks out full Git history (`fetch-depth: 0`) and runs the standalone Gitleaks CLI against all fetched refs using `--log-opts="--all"`.
- Gitleaks version: `8.30.1`; the Linux x64 release archive is SHA-256 verified before execution.
- A narrowly scoped Gitleaks allowlist excludes only the exact synthetic GitHub-token fixture in `scripts/check-frontend-bundle-secrets.node-test.mjs`; it does not exclude the whole file, directory, or commit.
- Dedicated full-history audit [run #43451610210](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43451610210): **1,133 commits scanned**, approximately **2.57 MB**, result **no leaks found**.
- Integrated CI [run #43451610297](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43451610297): **success** on the implementation/workflow commit; the full-history scan, frontend scans, backend tests, dependency audits, container build, persistent-volume/Redis smoke test, and container vulnerability scan all passed.
- CodeQL [run #43451610192](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43451610192): **success** on the same commit.

### Remaining Criterion 8 acceptance gates

- No owner-controlled production host has been inspected; runtime secret injection remains unverified.
- Production runtime/build-host logs have not been reviewed.
- GitHub's native secret-scanning/push-protection settings and alert inventory remain unverified.
- The scan covers reachable Git refs fetched by CI; it cannot establish the state of unreachable Git objects, external clones, or secrets previously rotated outside this repository.
- The automated regex/source scans are defense-in-depth, not proof that every possible credential format is absent.

**Criterion 8 remains open / external verification required.** No Stage 1 or overall project progress credit is awarded by the repository-side scan.

Stage 1 remains **30/40 = 75.00% provisional**. Overall project progress remains **20.9% historical**.

## Exact branch-head checkpoint — 2026-11-14

- Working branch: `phase-2/market-data-foundation`
- Indicator documentation commit: `b1823004006aa58c332589563fa85c14bd7004ac`
- Indicator architecture record: `docs/INDICATOR_DATA_ARCHITECTURE.md` now contains the complete calculation foundation/acceptance ledger for SMA 20, EMA 20, Wilder RSI 14, MACD 12/26/9, Bollinger Bands 20/2, shared indicator hook, simulated Footprint, Heatmap and Liquidation Maps. It also records warm-up indices, data-source restrictions, visual acceptance requirements and the owner-reference/blueprint gate.
- Automated Tests & Build [run #43537645757](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43537645757): **success** on the exact documentation commit. Frontend: **26 test files / 211 tests passed**. Backend: **795 tests passed in 27.85s**.
- The same exact-HEAD run completed frontend source/bundle secret scans, frontend production build, Android host preflight, backend dependency audit, synthetic SQLite outbox benchmark, backend container build, isolated Redis + persistent-volume smoke test, and HIGH/CRITICAL Trivy image scan. Trivy reported **0 HIGH/CRITICAL findings** for the scanned image.
- CodeQL [run #43537645698](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43537645698): **success** for JavaScript/TypeScript and Python.
- Full reachable Git-history Gitleaks [run #43537645629](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43537645629): **success**; the job log explicitly reports `no leaks found`.
- The 795-test backend run includes the full Digest Authorization redaction regression. The frontend suite includes the indicator calculation and simulated Footprint regression tests. No indicator UI, live provider feed, or owner-device indicator rendering was introduced by these documentation/security changes.

### Acceptance and progress accounting

- Stage 1 remains **30/40 = 75.00% provisional**; external production/operational gates **8, 20, 25, 30, 31, 34, 35, 36, 38, 39** remain open.
- Overall progress remains the **20.9% owner-confirmed historical checkpoint**, not a freshly recalculated weighted result. The proposed milestone ledger still requires reproducible scoring and owner review.
- No progress credit is awarded for documentation-only changes, green CI by itself, test-count growth, or security scans alone.
- Criterion 8 remains **open / external verification required**: production host secret injection, deployed runtime/build logs, and GitHub native secret-scanning/push-protection settings and alert inventory have not been independently verified.
- Criteria 30/31 remain distinct: CI and previous Android SQLite smoke evidence do not replace a consolidated owner-device application restore report (30), and do not establish encrypted off-host backup/key recovery (31).
- ZERO COST and one-phone/no-PC constraints remain binding. No Termux package/keyring workaround, billing activation, paid infrastructure, or extra hardware is authorized by this checkpoint.

## Criterion 25 repository-side Redis ACL hardening — 2026-11-14

- Working branch: `phase-2/market-data-foundation`
- Exact tested commit: `ed62578eafad89b0d27ec233c06e5503c9f00123`
- Production settings now fail closed unless `REDIS_URL` uses `rediss://` and contains both a non-empty ACL username and password. Development/test environments retain their existing local configuration flexibility.
- Redis TLS client configuration explicitly requires CA-chain validation and hostname verification. Redis URL credentials remain excluded from Settings `repr()` and `str()`.
- Added regression coverage for missing ACL username, missing ACL password, and missing both credentials. The exact tested run confirms all three rejection cases pass.
- Automated Tests & Build [run #43538598583](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43538598583): **success**. Frontend: **26 test files / 211 tests passed**. Backend: **798 tests passed in 26.48s**.
- CodeQL [run #43538598765](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43538598765): **success** for Python and JavaScript/TypeScript.
- Full reachable Git-history Gitleaks [run #43538598582](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43538598582): **success**; **1,150 commits / ~2.59 MB scanned**, with `no leaks found`.
- Trivy HIGH/CRITICAL scan in the same automated run reported **0 findings** for the backend CI image. The isolated Redis + persistent-volume container smoke test also passed.

### Criterion 25 acceptance boundary

This closes the missing **repository configuration guard** for production Redis ACL credentials; it does **not** close criterion 25. The actual production Redis host, private-interface binding, firewall restriction, least-privilege ACL permissions, persistence configuration, restart/recovery, failover, and production TLS endpoint have not been independently observed. Keep criterion 25 **OPEN / EXTERNAL VERIFICATION REQUIRED**.

### Progress accounting

- Stage 1 remains **30/40 = 75.00% provisional**; the ten external gates remain open.
- Overall project progress remains **20.9% historical**; no percentage is awarded for configuration hardening, tests, CI, or documentation alone.
- No paid Redis, hosting, billing activation, cloud trial, extra hardware, or Termux trust bypass was introduced.



## Exact branch-head verification — Redis ACL smoke-test correction — 2026-11-14

- Branch: `phase-2/market-data-foundation`
- Exact tested commit: `290dd2a812ef9068fce82b9dd78bbfdb2d990d1e`
- Automated Tests & Build [run #43542532632](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43542532632): **success**.
- Frontend: **26 test files / 211 tests passed**. Frontend dependency audit, source/bundle secret scans, production build, scanner regression tests, and Android host preflight passed.
- Backend: **803 tests passed in 19.85s**. The previously failing synthetic SQLite outbox benchmark concurrency test passed on this exact commit.
- Bounded synthetic outbox benchmark: **1,000 bars inserted and 1,000 events replayed**; two concurrent in-process reader threads each replayed 1,000 events. Report explicitly limits its scope: this is not a provider/WebSocket/reconnect-storm/production-host benchmark and is not a multi-process test.
- Backend dependency audit reported no known vulnerabilities.
- Redis ACL + persistent-volume container smoke test: **success** on this exact commit. The workflow now uses `redis-cli -e` for authentication-denial assertions and generates a random CI-only ACL password at runtime.
- CodeQL [run #43542532635](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43542532635): **success** for JavaScript/TypeScript and Python.
- Full reachable Git-history Gitleaks [run #43542532618](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43542532618): **success**; **1,158 commits / ~2.60 MB scanned**, with `no leaks found`.
- Container image vulnerability scan and report export completed successfully in the automated workflow. This checkpoint does not claim a zero-finding count unless the report is separately inspected.
- The run validates repository/CI behavior only. It does not establish production Redis hosting, production secrets, production volume, external backup, HTTPS/WSS, external monitoring, or operator alert delivery.

### Acceptance and progress accounting

- The ten external acceptance gates **8, 20, 25, 30, 31, 34, 35, 36, 38, 39 remain OPEN / EXTERNAL VERIFICATION REQUIRED**. This CI run improves repository evidence for gates 8, 25, 30 and 34 but does not substitute for owner-host/device/production evidence.
- Stage 1 remains **30/40 = 75.00% provisional**. Overall progress remains **20.9% owner-confirmed historical checkpoint**; neither percentage is recalculated or increased by this CI run.
- ZERO COST, no paid services, no billing activation, no new hardware, no weakening of TLS/ACL/security, and no Termux trust bypass remain binding.
- No user action or shell command is required for this repository CI result.
## Stage 1 project progress tick meter — owner clarification (2026-11-14)

The owner clarified that the requested “tick” value refers to the **project progress indicator**, not to technical indicators rendered inside the DEZZTA CHART application. This section defines a more granular, auditable display for Stage 1 only. It does not add or change any in-app chart feature.

### Fixed scale and formula

- Stage 1 contains 40 acceptance criteria.
- Each criterion is represented by exactly 10 progress ticks.
- Total Stage 1 scale: **400 ticks**.
- One tick represents 0.25 percentage points of Stage 1 completion.
- One fully accepted criterion contributes 10 ticks (2.5 percentage points of Stage 1).
- Formula: Stage 1 ticks = accepted criteria × 10; Stage 1 percentage = earned ticks ÷ 400 × 100.
- A criterion earns its 10 ticks only when its own acceptance condition and required evidence are satisfied. No fractional ticks are awarded merely for partial code, documentation, a passing unrelated CI job, or work-in-progress.
- If a criterion is split into smaller evidence checks in a future revision, those checks must be explicitly listed and owner-reviewed before fractional ticks are used. Do not infer sub-ticks.

### Current Stage 1 tick snapshot

| Measure | Value |
|---|---:|
| Accepted/provisionally implemented checklist criteria | 30 / 40 |
| Earned Stage 1 ticks | **300 / 400** |
| Outstanding external criteria | 10 / 40 |
| Outstanding Stage 1 ticks | **100 / 400** |
| Stage 1 completion | **75% (provisional)** |
| Production acceptance | **Not accepted** |

The ten outstanding criteria are **8, 20, 25, 30, 31, 34, 35, 36, 38, and 39**. Each currently contributes 0/10 ticks because its required external evidence has not been demonstrated. The other 30 criteria account for the provisional 300/400 checklist ticks; this does not mean Stage 1 is production-ready.

### Counting safeguards

1. The tick meter is a finer display of the existing 30/40 Stage 1 checklist; it does not create additional acceptance criteria or inflate the score.
2. Ten ticks per criterion are a display scale, **not ten assumed sub-tasks**. A criterion is either accepted for 10 ticks or remains at 0 until its acceptance boundary is met.
3. Repository-side remediation can improve evidence for an external criterion but cannot earn its ticks until the external acceptance requirement is proven.
4. CI success, documentation changes, commit count, APK size, or a local smoke test never automatically increase Stage 1 ticks.
5. A tick update must identify the changed criterion, exact evidence, tested commit, and calculation. Preserve previous snapshots rather than silently rewriting history.
6. Stage 1 ticks must never be converted into the overall project percentage. The proposed weighted project milestone ledger remains unapproved/unscored; 20.9% remains a historical owner-confirmed conversational checkpoint, not a newly recalculated overall score.

### Relationship to technical indicator progress

The Stage 1 tick meter is a **project-management progress display only**. It is not an SMA/EMA/RSI/MACD/Bollinger/Footprint/Heatmap/Liquidation Maps value, data tick, price tick, market-data update, or in-app indicator feature. The detailed technical indicator acceptance matrix remains separately maintained in docs/INDICATOR_DATA_ARCHITECTURE.md and is not awarded completion credit by this project tick scale.

### Current audit reference

- Working branch: phase-2/market-data-foundation.
- Baseline code checkpoint for this tick-accounting clarification: fa99fb7f4af1cfebfdc983124ddf7bc6ae3234b9.
- Exact-head follow-ups on commits `5a5f12dd33b1409f3072b0b396a82b273d456b5e` and `6ec37c2b75c017832c636aad6adb737469042cb5` are fully green: Automated Tests & Build, CodeQL, and Gitleaks all completed successfully. See the verified 2026-11-14 audit sections below.

## Exact branch-head CI verification — 2026-11-14

- Branch: `phase-2/market-data-foundation`
- Exact HEAD: `aa5d4ef70b234ae75ceb07909a61609e512211cb`
- Automated Tests & Build: [run #43543969282](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43543969282) — **success**.
- Frontend: 26 test files passed; build and production-bundle secret scan passed.
- Backend: **803 tests passed in 33.19s**.
- Backend dependency audit: **no known vulnerabilities found**.
- Gitleaks reachable-history scan: **no leaks found**.
- Redis ACL correction verified: the scoped ACL user now has the required `SELECT` permission for configured database 15. Smoke test confirms unauthenticated, wrong-password, and unrelated `SET` access are rejected; backend health, non-root runtime identity, persistent-volume ownership, SQLite integrity/restart persistence, and HTTP rate-limit rejection passed.
- CodeQL [run #43543969220](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43543969220) — **success**.
- Gitleaks [run #43543969222](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43543969222) — **success**.
- The earlier Trivy report was superseded by the inspected latest-HEAD scan documented below; do not infer findings for the earlier artifact from the later scan.
- This is repository/CI evidence only. It does not close any of the ten external production gates, and does not establish a production host, managed Redis failover, public HTTPS/WSS, real Firebase project flow, off-host encrypted backup, external monitoring, or alert delivery.
- Stage 1 accounting remains **30/40 criteria = 300/400 ticks = 75% provisional**; the ten external gates **8, 20, 25, 30, 31, 34, 35, 36, 38, 39** remain open. No progress ticks are awarded from this CI pass alone.


## Exact latest-HEAD verification — 2026-11-14

- Branch: `phase-2/market-data-foundation`
- Exact tested commit: `5a5f12dd33b1409f3072b0b396a82b273d456b5e`
- Automated Tests & Build: [run #43544575936](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43544575936) — **success**.
- CodeQL Python and JavaScript/TypeScript: [run #43544576006](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43544576006) — **success**.
- Full reachable Git-history Gitleaks: [run #43544575920](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43544575920) — **success**, 1,166 commits / approximately 2.62 MB scanned, no leaks found.
- Frontend: 26 test files passed; dependency audit, source credential scan, production build, and production-bundle credential scan passed.
- Backend regression suite: **803 passed in 17.32s**.
- Backend dependency audit: **no known vulnerabilities found**.
- Synthetic SQLite outbox benchmark: 1,000 bars inserted and 1,000 events replayed; two in-process reader threads each replayed 1,000 events. This is a bounded, single-process synthetic benchmark, not a provider/WebSocket/reconnect-storm, multi-process, or production-host benchmark.
- Redis/container smoke test: **passed**. The scoped ACL user has the required `SELECT` permission for configured Redis database 15; unauthenticated, wrong-password, and unrelated `SET` access were rejected. Backend health, non-root UID/GID 10001, mounted-volume and SQLite ownership, SQLite integrity, restart persistence, and HTTP rate-limit rejection passed.
- Trivy report artifact: [container-vulnerability-reports](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43544575936/artifacts/14093542877). The downloaded JSON report for image digest `sha256:b398511affbe93b1a0cdd59daf9429ddd9bcf9b0e1fb973c5479f166c9069526` reports **0 OS-package vulnerabilities, 0 Python-package vulnerabilities, 0 secrets, and 0 misconfigurations** in the scanned image.
- These results are CI/repository evidence. They do not prove production deployment, a managed Redis service, live Firebase, public HTTPS/WSS, off-host encrypted backup, independent monitoring, or external alert delivery.
- Stage 1 accounting remains **30/40 criteria = 300/400 ticks = 75% provisional**. External criteria **8, 20, 25, 30, 31, 34, 35, 36, 38, 39** remain open. No ticks are awarded from CI/documentation success alone.


## Latest documentation-head validation — 2026-11-14

- Exact tested documentation HEAD: `6ec37c2b75c017832c636aad6adb737469042cb5`.
- Automated Tests & Build [run #43550752630](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43550752630): **success**.
- CodeQL [run #43550752411](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43550752411): **success**.
- Gitleaks [run #43550752447](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43550752447): **success**, 1,167 commits / approximately 2.63 MB scanned, no leaks found.
- Frontend: 26 test files passed; dependency audit, source scan, build, and production-bundle credential scan passed.
- Backend: **803 tests passed in 22.79s**; backend dependency audit reported no known vulnerabilities.
- Synthetic SQLite outbox benchmark: 1,000 synthetic bars inserted and 1,000 events replayed; two same-process reader threads each replayed 1,000 events. Not a provider/WebSocket, reconnect-storm, multi-process, or production-host benchmark.
- Redis/container smoke test passed: ACL authentication and scoped command rejection, health, non-root UID/GID 10001, mounted-volume and SQLite ownership, SQLite integrity, restart persistence, and HTTP rate-limit rejection.
- Latest Trivy report [artifact](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43550752630/artifacts/14096650758), for image digest `sha256:17579dc8eb2f5fc1677af5ca576b0420e7f1dd810dccd1391dc9196c8613bbe9`, was downloaded and inspected: **0 OS-package vulnerabilities, 0 Python-package vulnerabilities, 0 secrets, and 0 misconfigurations** in that scanned image.
- This is repository/CI evidence only; it does not close any external production gate or prove production deployment.
- Stage 1 remains **300/400 ticks (75% provisional)**. The ten external gates remain open: **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**.


## Exact branch-head CI checkpoint — 2026-11-14 — `00ac447`

- Active branch: `phase-2/market-data-foundation`; exact tested HEAD: `00ac44791345f714f1a9f4a0f8d3dce75d99075e`.
- Automated Tests & Build [#43565730118](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43565730118): **success**. Frontend unit tests/build and dependency audit; frontend source and production-bundle credential scans; backend tests; bounded synthetic SQLite outbox benchmark; backend dependency audit; backend container build; Redis + persistent-volume smoke test; Trivy image scan and report export/upload all completed successfully.
- CodeQL [#43565730126](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43565730126): **success** for Python and JavaScript/TypeScript.
- Gitleaks [#43565730158](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43565730158): **success** for reachable Git history.
- The benchmark concurrency regression is now verified passing on this exact HEAD. This supersedes earlier interim notes that described verification as pending.
- This is repository/CI evidence only. It does not prove production Firebase, managed Redis, host volume, encrypted offsite backup, deployed HTTPS/WSS, monitoring or external alert delivery.
- Stage 1 remains **300/400 ticks = 75% provisional**. Open external criteria remain **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**. No tick is awarded by CI alone.
- Indicator status is unchanged: five calculation foundations (SMA20, EMA20, Wilder RSI14, MACD12/26/9, Bollinger20,2) remain tested but user-facing chart controls/rendering are incomplete; shared-hook UI integration remains incomplete; Footprint remains SIMULATED and visually gated; Heatmap and Liquidation Maps remain unimplemented. See `docs/INDICATOR_DATA_ARCHITECTURE.md` for the full acceptance ledger.
- No runtime or indicator source was changed in this checkpoint. `main` was not modified.


## Ten-gate remediation cycle — 2026-11-14 — source HEAD `4ab3579`

- Re-audited the complete 40-point Stage 1 acceptance matrix and the zero-cost/single-phone gate plan rather than treating the ten open items as a single generic blocker.
- Criterion 30 gap identified: existing fresh-database restore test covered OHLCV/outbox but not every durable adapter wired to the same `INSTRUMENT_REGISTRY_DB_PATH`.
- Added a regression test to restore one shared application database and reopen/verify instrument registry, entitlements, alert zones, coverage intervals and gaps, OHLCV, outbox cursor/event identity, SQLite integrity, and post-restore write continuity. Exact-commit CI is pending.
- Criterion 8: latest reachable-history Gitleaks scan passed on source HEAD; owner-host secret injection and GitHub native settings remain external.
- Criterion 25: repository TLS/ACL/fail-closed protections and CI Redis smoke tests are present; owner-host network/persistence/restart proof remains external.
- Criteria 20, 31, 34, 35, 36, 38 and 39 remain constrained by the verified single-phone/no-PC/no-second-device and ZERO MONEY conditions. No paid account, trial, host, storage, domain, notification provider, or hardware was introduced.
- No Stage 1 tick change: **300/400 = 75% provisional**; all ten criteria remain open pending their complete acceptance evidence.


## Criterion 20 source audit correction — 2026-11-14

- Corrected stale project notes: Firebase client integration is already mounted in `src/main.tsx`; email registration/sign-in, Google redirect, ID-token observer and token retrieval are implemented in `src/auth/AuthProvider.tsx`.
- The authenticated WebSocket supervisor requests a fresh token on each reconnect. Backend Firebase Admin verification requests revocation checking; API tests cover entitlement denial/revocation, token revalidation, identity drift and reconnect/resnapshot paths.
- Owner context records an existing registered Firebase Web App, Spark/no-billing choice, and enabled Google Sign-In + Email/Password methods. This is not a substitute for checking the live billing state or a real deployed end-to-end run.
- Criterion 20 remains OPEN until the actual project/runtime configuration, backend Admin credential injection, real sign-in, expired/revoked-token behavior, entitlement denial, and browser/Android WSS flows are exercised. No billing upgrade.
- Criterion 30 test fixture correction: CI run #43566514902 caught an invalid `OhlcvBar.series_type="instrument"`; the accepted contract values are `contract` and `continuous`. The fixture was corrected to `contract` in commit `e599b45d`; the full Automated Tests workflow #43566762952 subsequently passed, including backend tests and the shared-database restore regression.


## Exact-commit CI evidence — 2026-11-14 — `e599b45d480c29f195d53047cf9b301182a74de0`

- Automated Tests workflow #43566762952: **completed successfully**. Frontend dependency audit, unit tests, production build and bundle secret scans passed; backend tests passed including the expanded shared-application-database restore test; bounded SQLite outbox benchmark passed; backend dependency audit passed; container image build passed; Redis shared-guard + persistent-volume smoke test passed; Trivy image scan/report completed; workflow cleanup completed.
- CodeQL workflow #43566763073: **completed successfully** (Python and JavaScript/TypeScript).
- Full Git History Secret Audit #43566762971: **completed successfully**.
- Exact branch HEAD at this checkpoint: `e599b45d480c29f195d53047cf9b301182a74de0`.
- The restore regression now passes in CI. It strengthens criterion 30 repository-side evidence only; it does not substitute for an owner-device/production restore report.
- The Redis and persistent-volume CI smoke tests strengthen criteria 25 and 34 repository-side evidence only; they do not prove owner-host production network, TLS, ACL, mount or restart behavior.
- No external gate was closed and no Stage 1 ticks were awarded by CI alone. Stage 1 remains **300/400 = 75% provisional**.

Workflow evidence:
- Automated Tests: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43566762952
- CodeQL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43566763073
- Gitleaks: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43566762971


## Project-process progress indicator clarification and latest-head audit — 2026-11-14

The owner clarified that the requested progress indicator is a **project-management indicator**, not an indicator feature rendered inside the DEZZTA CHART APK. It tracks delivery progress across the official six-stage roadmap and Stage 1 acceptance evidence. It does not add UI, chart overlays, market-price ticks, or technical-indicator controls.

### Official stage position

- Current official stage: **Stage 1 — Foundation, Security & Data Integrity**.
- The branch name `phase-2/market-data-foundation` is a technical workstream label and does not advance the official roadmap to Stage 2.
- Stage 2: Market Data Infrastructure.
- Stage 3: Chart Engine & Timeframe.
- Stage 4: Indicators & Analytics.
- Stage 5: Professional UI & Interactive Tools.
- Stage 6: Hardening, Validation & APK Release.
- No stage transition is inferred from branch naming, commits, documentation, or unrelated CI success.

### Project progress indicator — current Stage 1 meter

| Measure | Current value | Calculation / interpretation |
|---|---:|---|
| Stage 1 acceptance criteria | 40 | Fixed acceptance scope |
| Display ticks per criterion | 10 | Awarded only when the full criterion and its evidence are accepted |
| Total Stage 1 scale | 400 ticks | 40 × 10 |
| Provisionally accepted criteria | 30 / 40 | Existing provisional checklist tally |
| Earned display ticks | **300 / 400** | 30 × 10 |
| Stage 1 progress | **75% provisional** | 300 ÷ 400 × 100 |
| Open external-verification criteria | **10 / 40** | 8, 20, 25, 30, 31, 34, 35, 36, 38, 39 |
| Remaining ticks | **100 / 400** | 10 × 10 |
| Stage 1 production acceptance | **Not accepted** | External acceptance evidence is still missing |

One display tick equals 0.25 percentage points of Stage 1 progress. A criterion receives either 10 accepted ticks or 0 until its complete acceptance boundary is evidenced. No fractional ticks are inferred.

### Overall project percentage — accounting guardrail

- **20.3% → 20.9%** remains the owner-confirmed historical conversational sequence.
- A freshly reconciled overall percentage is **not established** because the proposed M1–M8 weighted milestone ledger remains unapproved and unscored criterion-by-criterion.
- Do not convert Stage 1's 75% into the overall project percentage.
- Do not award overall progress for commits, file count, documentation volume, or passing CI alone.
- The proposed overall ledger weights total 100%, but require owner review and verified criterion-level scoring before a new overall figure can be published.
- Major UI/feature expansion remains gated at **40% overall project progress**, followed by a scoped blueprint and owner review. This does not waive the six-stage order.

### Exact latest branch-head verification — 2026-11-14

- Repository: `deszztagd377-pixel/dezzta-chart`.
- Working branch: `phase-2/market-data-foundation`.
- Exact branch HEAD: `10046851065e41fa73bdcf757eb87b02e5a12b6d`.
- Commit message: `fix: restore shared database test and Firebase evaluation history`.
- Automated Tests [run #43567126816](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43567126816): **success** on the exact HEAD.
- CodeQL [run #43567126843](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43567126843): **success** on the exact HEAD.
- Full Git History Secret Audit [run #43567126815](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43567126815): **success** on the exact HEAD.
- The combined commit status also reports Vercel **success**.
- The immediately preceding duplicate runs on parent commit `347b58296751b9fdafb2096600594ed32de13730` were cancelled when the new commit superseded them; the exact-HEAD runs above completed successfully and are the evidence used here.
- The latest source commit adds the shared-application-database restore regression and updates Firebase evaluation history. This is repository/CI evidence, not a target-device or production restore report.
- CI success does **not** close any of the ten external Stage 1 criteria and awards **zero additional Stage 1 ticks**.
- Therefore Stage 1 remains **300/400 ticks = 75% provisional**; the ten external criteria remain open.
- No new overall project percentage is calculated from this CI run.

### Work-cycle reporting contract

Every subsequent project work cycle must report:
1. Official stage and active branch/HEAD.
2. The project-process progress meter (Stage 1 ticks and provisional percentage).
3. Overall historical percentage separately from any newly approved/recalculated score.
4. Completed, in-progress, blocked, and unverified acceptance criteria.
5. Evidence links and exact tested commit for each acceptance claim.
6. Problems found and the concrete remediation applied or the exact external dependency that prevents closure.
7. Files changed, validation results, CI status, and commit SHA.
8. Termux/device action only when required by a specific acceptance test; never provide an unverified or error-prone command.

This progress indicator is documentation/accounting only. Technical indicators inside the application remain governed by the six-stage roadmap and their separate indicator acceptance documentation.


## Project-process indicator specification

The complete six-stage **project-process progress indicator** is maintained in [PROJECT_PROGRESS_INDICATOR.md](PROJECT_PROGRESS_INDICATOR.md). It is explicitly separate from technical indicators inside the APK. The specification includes the six-stage dashboard, Stage 1 tick formula, ten external acceptance blockers, overall-percentage accounting safeguards, work-cycle evidence contract, and Termux/zero-cost rules.


## Permanent six-stage visual dashboard (2026-11-14)

The project-process indicator now has a fixed, colorful six-card visual reference at [project-progress-dashboard.svg](assets/project-progress-dashboard.svg), embedded in [PROJECT_PROGRESS_INDICATOR.md](PROJECT_PROGRESS_INDICATOR.md). Keep this same layout, stage order, and stage-specific colors in progress reports through Stage 6. Unopened stages remain **NOT SCORED** until evidence-backed criteria and a scoring model exist. This is project documentation only, not APK UI.


## Work-cycle checkpoint — 2026-11-14 (restore coverage + Termux + CI)

- Active branch: `phase-2/market-data-foundation`.
- Exact audited HEAD: `21eabf46bf51f076f074e8fc6c2eb55723111956`.
- Dashboard presentation remains fixed: six colored cards, fixed stage order and color mapping, numeric progress only when evidence-backed; project-process tracker only, not APK UI.
- Stage 1 remains 30/40 criteria = 300/400 ticks = 75% provisional. No acceptance tick was added.
- Criterion 30 audit found the existing full shared-database restore regression test in `backend/tests/test_sqlite_backup.py`. It covers registry, entitlement, alerts, coverage, OHLCV, outbox/replay continuity, and a post-restore write. This is repository/CI evidence; a timestamped owner-device restore report remains outstanding.
- Exact-HEAD CI: Full Git History Secret Audit and CodeQL passed. Automated Tests had passed frontend tests/build, backend tests, synthetic outbox benchmark, dependency audit, container build and Redis/persistent-volume smoke test; backend image scanning was still running at the last check. Do not mark the run fully green until its final conclusion.
- Termux: current Google Play signing-key mismatch reports remain open upstream (#1642 and #1648). No safe compatible package path was verified; no device commands were needed or issued. Do not switch repository, bypass APT verification, install cryptography 48.0.1, or weaken the dependency.
- No source code, application behavior, dependencies, credentials, paid services, or `main` branch were changed in this audit cycle.


### CI status correction — 2026-11-14

- Prior Automated Tests run `43568430935` on `21eabf46bf51f076f074e8fc6c2eb55723111956` ultimately concluded **cancelled**. The individual core test/build/security steps, Docker/Redis persistent-volume smoke test, Trivy image scan, report export and upload all recorded success, but a cancelled workflow is not a green acceptance run.
- New documentation-only HEAD at the time of this entry: `c63560ebf16bd16ab3de482df35c35b381fa009e`. Its Automated Tests and CodeQL workflows were in progress and Full Git History Secret Audit was pending. Verify final status against the latest branch HEAD.


## Gate 10 authorization — execution batch 1 — 2026-11-14

The owner formally authorized execution of the ten external Stage 1 gates. The authorization permits beginning evidence collection and remediation; it does not mark any gate accepted and does not authorize a stage transition.

First implementation target: criterion 30. Repository restore support now includes a dedicated fresh-destination restore function that:
- refuses destination overwrite, including a concurrent create race through atomic hard-link publication;
- verifies SQLite integrity and foreign-key consistency;
- applies owner-only POSIX permissions and flushes the restored file;
- cleans temporary files and fails closed if safe publication is unavailable.

Regression tests cover success, destination preservation, invalid foreign keys, path validation and permissions. Exact-HEAD CI is required before the code change is accepted. Actual owner-device restore and application readback remain necessary to close criterion 30.

Stage 1 accounting is unchanged: 30/40 criteria, 300/400 ticks, 75% provisional; 10 external gates open. Overall 20.9% remains a historical checkpoint, not a new weighted calculation. No Stage 2 transition.


## Gate 10 execution batch 2 — exact-HEAD CI reconciliation — 2026-11-14

**Authoritative exact HEAD:** `13f489aebffa193affcb8eae619503e78e512b29` on `phase-2/market-data-foundation`.

All three workflows completed successfully on this exact commit:
- Automated Tests #43569886961 — SUCCESS (frontend checks/build, backend tests including the new restore helper tests, benchmark, dependency audit, backend image build, Redis/persistent-volume smoke, Trivy scan/report and cleanup).
- CodeQL #43569886954 — SUCCESS (Python and JavaScript/TypeScript).
- Full Git History Secret Audit #43569886911 — SUCCESS.

This clears the repository CI prerequisite for the restore implementation. It is not an owner-device restore drill and does not close criterion 30.

### Batch 2 additional hardening

Three further restore failure-path tests are now being added:
- POSIX owner-only permission failure must not publish a destination and must clean the temporary file.
- Restored-file flush failure must not publish a destination and must clean the temporary file.
- Atomic hard-link publication failure must fail closed, preserve absence of the destination, and clean the temporary file.

These tests are not accepted until the next exact-HEAD Automated Tests workflow succeeds.

### Current acceptance boundary

Criterion 30 remains OPEN until the actual application database on the target device/environment is backed up and restored to a fresh path, then validated with SQLite integrity/foreign-key checks, durable-domain readback and a post-restore write on the restored copy. The original database must remain untouched.

### Stage accounting

- Stage 1: 30/40 criteria; 300/400 ticks; 75% provisional.
- External gates: 10 open; no gate tick awarded by CI or documentation alone.
- Stage 2–6: NOT SCORED.
- Overall project: 20.9% historical checkpoint only; no new weighted calculation.


## Gate 10 batch 2 — exact-HEAD progress checkpoint — 2026-11-14

- Official stage: **Stage 1 — Foundation, Security & Data Integrity**.
- Working branch: `phase-2/market-data-foundation`.
- Exact source HEAD audited: `4e741f10d5c27dba7994742a45d08f2d1c590415`.
- Automated Tests [#43570345495](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43570345495): **SUCCESS**.
- CodeQL [#43570345625](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43570345625): **SUCCESS**.
- Full Git History Secret Audit [#43570345516](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43570345516): **SUCCESS**.
- Repository-side restore hardening adds regression coverage for permission-setting, file-flush and atomic-publication failures. The full exact-HEAD workflow passed.
- Stage 1 remains **300/400 = 75% provisional**. The ten open criteria are **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39**. No external gate or tick was closed by CI alone.
- Stages 2–6 remain **NOT SCORED / not officially opened**.
- Overall project progress remains at the historical owner-confirmed **20.90% checkpoint**; a fresh weighted score is not established because the M1–M8 model remains unapproved and unscored.
- Termux remains on its known-good Google Play repository configuration. No device command or package operation is required by this repository-side cycle.


## Gate 10 batch 3 — restore validation refinement — 2026-11-14

The shared application database restore regression now uses the production restore helper directly and checks both SQLite integrity and foreign-key consistency before validating all durable domains. Two additional tests cover post-publication directory-flush failure and a competing destination race. The exact-HEAD CI run is pending.

No progress percentage or Stage 1 tick is awarded by this code/test change alone. Stage 1 remains **300/400 = 75% provisional** with criteria **8, 20, 25, 30, 31, 34, 35, 36, 38 and 39** open. Stages 2–6 remain NOT SCORED. The overall project remains at the historical owner-confirmed **20.90%** checkpoint; no new weighted score is established.


## Gate 10 batch 3 — exact-HEAD status — 2026-11-14

Latest branch HEAD: `ba01807b043de1f446b0630002ff607ac48a069a`.

| Workflow | Run | Exact-HEAD result |
|---|---:|---|
| Automated Tests | [#43571145976](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43571145976) | **SUCCESS** |
| CodeQL | [#43571145954](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43571145954) | **SUCCESS** |
| Full Git History Secret Audit | [#43571145944](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43571145944) | **SUCCESS** |

Batch 3 directly integrates the safe restore helper into the shared-application-database regression and adds directory-flush failure and competing-destination race tests. This completes the repository-side batch; it does not close criterion 30 without the actual owner-device application database report.

Stage 1 remains 300/400 = 75% provisional. Criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain open. Stages 2–6 remain NOT SCORED. Historical overall checkpoint remains 20.9%; no fresh weighted total is approved.


## Latest CI completion and visible project indicator — 2026-11-14

The previously pending CI for documentation HEAD `cf7044922df3cac0d2e9a52679509ea0aa957a81` has now completed: Automated Tests #43571570406, CodeQL #43571570477, and Full Git History Secret Audit #43571570418 are all **SUCCESS** on the exact same commit. The project progress dashboard SVG and indicator documentation have been refreshed to show this result. This documentation refresh does not award acceptance ticks.

Official Stage 1 meter: **300/400 = 75% provisional** (30/40 criteria). Open external criteria: **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**. Stage 2–6: **NOT SCORED**. Overall project: historical owner-confirmed **20.90%** only; no new weighted score. Termux requires no action and remains on the known-good configuration.


## Gate 10 batch 4 — exact-HEAD CI and database-path audit — 2026-11-14

**Audited branch HEAD:** `38309c377dc8ff9f800461a7890965ac7c46b958` (`phase-2/market-data-foundation`; `main` untouched).

All three workflows for this exact HEAD are now complete:
- Automated Tests [#43571964355](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43571964355) — **SUCCESS**.
- CodeQL [#43571964368](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43571964368) — **SUCCESS**.
- Full Git History Secret Audit [#43571964397](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43571964397) — **SUCCESS**.

The repository audit confirmed that the backend's shared SQLite path is configured by `INSTRUMENT_REGISTRY_DB_PATH`, defaulting to `./data/instrument_registry.sqlite3`. `create_app()` passes that same configured path to the instrument registry, price-alert store, entitlement store, OHLCV store, coverage tracker, and provider-definition synchronizer. This is the backend process's configured path, not proof of the resolved path of a running Android service.

The installable APK workflow generates a temporary Capacitor wrapper and packages the frontend. The repository has no checked-in Android host project that bundles or supervises the Python backend/Redis. Therefore, the APK installation does not by itself establish that this backend database exists on the phone. Criterion 30 still requires identifying the actual running backend process and its effective working directory/environment before any owner-device restore drill.

### Repository regression added in this batch

- `backend/tests/test_api.py`: verifies the five durable adapters exposed by `create_app()` share the exact configured SQLite path and that the database file is initialized.
- `backend/tests/test_config_security.py`: verifies `INSTRUMENT_REGISTRY_DB_PATH` is read from the backend environment.

These tests make the repository's path contract explicit. They do not prove a live Android database location and award no Stage 1 ticks by themselves.

### Acceptance and safety disposition

- Criterion 30: **OPEN** — target-device/live-backend restore report not yet available.
- Criterion 31: **OPEN / BLOCKED** — Termux Google Play repository signing-key mismatch and no verified off-host target/key-custody path.
- Termux: keep the existing working repository configuration; no package command, repository switch, key import, signature bypass, crypto downgrade, or app migration is authorized or required.
- Stage 1: **300/400 ticks = 75% provisional**; 30/40 criteria provisionally accepted; open criteria remain **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**.
- Stage 2–6: **NOT SCORED**. Overall project: historical owner-confirmed **20.90%** only; no newly approved weighted calculation.

No external acceptance gate is closed by this repository work or green CI alone.


## Gate 10 work-cycle checkpoint — 2026-11-14

Starting branch HEAD: `cabf637bf2e48cb54983a98bd854416975272df5`.

All three exact-HEAD workflows completed successfully:
- Automated Tests [#43572423301](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43572423301).
- CodeQL [#43572423236](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43572423236).
- Full Git History Secret Audit [#43572423268](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43572423268).

The next repository regression batch adds a corrupt SQLite restore-source case and asserts fail-closed behavior, no destination publication, and temporary-file cleanup. This is supporting test coverage, not external restore acceptance.

Progress accounting remains unchanged: Stage 1 is 30/40 provisional criteria (300/400 ticks, 75%); criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain external gates. The overall 20.9% value remains a historical owner-confirmed checkpoint, not a newly calculated figure. Stages 2–6 remain unopened and unscored.


## Gate 10 batch 6 — exact-HEAD CI reconciliation and documentation link repair (2026-11-14)

**Exact source/test HEAD:** `8a159274eaa35339b8f68a1948f0bab002bc998c` on `phase-2/market-data-foundation`.

All three workflows completed successfully against this exact commit:
- Automated Tests [#43582913692](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43582913692) — **SUCCESS**.
- CodeQL [#43582913713](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43582913713) — **SUCCESS**.
- Full Git History Secret Audit [#43582913733](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43582913733) — **SUCCESS**.

Automated Tests passed frontend tests/build and secret scanning, Android host preflight, backend tests (including corrupt SQLite restore rejection), synthetic outbox benchmark, dependency audits, backend container build, Redis/persistent-volume smoke test, backend image scan and vulnerability-report export. No workflow failure was reported.

Documentation repair: corrected the malformed CodeQL run URL in this batch's earlier Gate 10 references. This is a documentation integrity correction, not a change to application behavior.

Acceptance accounting is unchanged:
- Stage 1: **30/40 provisional criteria = 300/400 ticks = 75% provisional**.
- External criteria still open: **8, 20, 25, 30, 31, 34, 35, 36, 38, 39**.
- Criteria 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 are not closed by CI alone. Criterion 30 still needs an owner-device restore report; criterion 31 remains blocked by the unverified Termux-compatible encrypted off-host/key-custody path.
- Stages 2–6 remain **NOT SCORED** and officially unopened.
- Overall project remains the historical **20.90%** checkpoint; no new weighted score is approved.

Termux disposition: no action required in this batch. Keep the known-good Google Play repository and signature verification unchanged. No device command, repository switch, key import, or crypto downgrade is authorized or needed.



## Owner-confirmed Android delivery target (2026-11-14)

The near-term release target is a directly installable APK for the owner's Infinix GT20 via manual sideload. Google Play Store publication is deferred and is not part of the current work plan or cost model. The existing debug APK workflow packages the frontend only; actual phone installation/launch and backend-connected operation remain separate acceptance checks.


## Gate 10 batch 8 — APK download hardening and actual SQLite restore-drill procedure (2026-11-14)

The Android release workflow's GitHub expressions were corrected and are now covered by a regression test. The manually dispatched preview release remains opt-in and creates a commit-specific GitHub prerelease with APK and checksum assets; ordinary pushes do not publish releases.

The read-only Termux preflight now reports exact Python, SQLite, OpenSSL, and installed package versions. A reusable actual-database SQLite restore-drill module was added. It refuses pre-existing output paths, uses a consistent snapshot and fresh-path restore, verifies required application tables, integrity/foreign keys, row counts, durable adapter reads, outbox identities, and a post-restore write/read/cleanup probe. It emits only redacted aggregate evidence and never writes to the live source.

The drill has not been run on the owner's phone because the live backend runtime and effective DB path have not yet been established. Criterion 30 remains OPEN. APK is still frontend-only and not published. Stage 1 remains 300/400 ticks (75% provisional), with ten external gates open. Stages 2–6 remain NOT SCORED; overall remains the historical 20.90% checkpoint. No progress ticks are awarded.


## Gate 10 batch 9 — restore report hash and exact-HEAD CI reconciliation (2026-11-14)

- The restore drill now assigns a unique drill ID and a SHA-256 hash to its canonical redacted JSON report. It records passed checks and an empty failed-check list; no application row values, account identifiers, or absolute paths are included.
- The earlier CI ordering issue was corrected: the restore drill is discovered by the full backend pytest run after backend dependencies are installed.
- Exact HEAD: 86cc42f8d67d7ed808dc65008e7c191dd2fa2a76. Automated Tests [#43586542356](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43586542356), CodeQL [#43586542325](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43586542325), and Full Git History Secret Audit [#43586542296](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43586542296) all completed SUCCESS.
- Automated Tests recorded 211 frontend tests and 819 backend tests passing, including both owner-device restore-drill tests; backend container build, Redis ACL/persistent-volume smoke, dependency audit, and Trivy scan also passed.
- The latest APK build remains run [#43585923763](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43585923763) on commit 89239fd009a43924cc64762b48ed6f76ec690633. Its frontend-only APK artifact is available until 2026-11-21. It is not a permanent download release and has not been installed/verified on the actual phone.
- No GitHub preview/final release has been published. Final official download link remains gated on device installation and backend integration acceptance.
- Criterion 30 remains OPEN pending the actual owner-controlled Android database drill. Termux preflight remains unexecuted; no package or repository change is requested.
- Stage 1 remains 300/400 ticks = 75% provisional; open criteria remain 8, 20, 25, 30, 31, 34, 35, 36, 38, 39. Stages 2–6 remain NOT SCORED. Overall 20.90% remains historical only. No progress ticks are awarded.

## Gate 10 batch 10 — content-addressed SQLite restore verification (2026-11-14)

- Updated `backend/app/sqlite_restore_drill.py` to calculate deterministic SHA-256 digests for every application table's typed row content, independent of physical row order, and a separate schema digest covering tables, indexes, triggers and views.
- The restore drill now requires backup and fresh-restore row digests and schema digests to match; its redacted report records aggregate content identity without exposing row values or account identifiers.
- Added regressions proving the inventory detects a same-row-count record mutation and a schema-only change.
- Exact HEAD `06532f8e40bd73b4e909d78a098366dd7774af5b`: Automated Tests [#43587550807](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43587550807), CodeQL [#43587550837](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43587550837), and Full Git History Secret Audit [#43587550748](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43587550748) all completed SUCCESS.
- Validation: 211 frontend tests and 821 backend tests passed; frontend production build, dependency audits, backend container build, Redis ACL/shared-guard and persistent-volume smoke, backend health checks, image scan, and full-history secret audit passed. Trivy reported zero HIGH/CRITICAL vulnerabilities in the scanned backend image.
- This remains repository/CI evidence only. Criterion 30 stays OPEN until the actual owner-controlled Android backend database is identified and the restore drill is run and reviewed on that environment. Do not infer a live database path from the repository default.
- No Termux packages, repositories, signing keys, or cryptography versions were changed. No APK preview/final release was published.
- Stage 1 remains `300/400 ticks = 75% provisional`; open criteria remain `8, 20, 25, 30, 31, 34, 35, 36, 38, 39`. Stages 2–6 remain NOT SCORED. Overall `20.90%` remains a historical checkpoint only. No Stage 1 ticks are awarded by this repository work.

## Gate 10 batch 11 — atomic no-overwrite SQLite backup publication (2026-11-14)

- Identified a time-of-check/time-of-use race in the restore-drill backup path: the drill checked that the backup destination did not exist, but the generic backup helper published with `os.replace()`, which could overwrite a file created by another process between the check and publication.
- Added an explicit `overwrite` option to `create_consistent_sqlite_backup`. The default remains `True` to preserve existing helper behavior for current callers. The owner-device restore drill now explicitly uses `overwrite=False`.
- No-overwrite publication uses a same-directory atomic hard link. If a competing destination appears, link publication fails with `FileExistsError`; it never replaces the competing file. Unsupported hard-link filesystems fail closed. Temporary files are cleaned up.
- Added regression tests for an already-existing destination and a simulated concurrent destination creation. The first CI run exposed a missing `Path` import in the new test; it was corrected in follow-up commit `5ca037f4ef95e9b576ddfa180251a781678c11fe`. No user action was required.
- Exact tested HEAD: `5ca037f4ef95e9b576ddfa180251a781678c11fe`. Automated Tests [#43588568079](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43588568079), CodeQL [#43588568068](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43588568068), and Full Git History Secret Audit [#43588568078](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43588568078) all completed SUCCESS.
- Validation: 211 frontend tests and 823 backend tests passed; frontend production build, backend container build, Redis ACL/shared-guard and persistent-volume smoke, backend health checks, dependency audits, and full-history secret scan passed. Trivy reported zero vulnerabilities in the scanned backend image.
- This is repository/CI evidence only. Criterion 30 remains OPEN until the actual owner-controlled Android backend database is identified and the restore drill is run and reviewed on that environment.
- No Termux packages, repositories, signing keys, or cryptography versions were changed. No APK preview/final release was published.
- Stage 1 remains `300/400 ticks = 75% provisional`; open criteria remain `8, 20, 25, 30, 31, 34, 35, 36, 38, 39`. Stages 2–6 remain NOT SCORED. Overall `20.90%` remains a historical checkpoint only. No Stage 1 ticks are awarded by this batch.


## Gate 10 batch 12 — Android backend host architecture audit (2026-11-14)

- Audited the temporary Capacitor APK workflow, FastAPI packaging, frontend backend-origin configuration, authenticated WebSocket transport, production Redis/Firebase requirements, SQLite paths, and single-device Termux proposal.
- Confirmed the APK packages frontend `dist` only; it does not bundle, start, supervise, or persist FastAPI or Redis. APK packaging, device installation, and backend-connected acceptance are separate proofs.
- A manually started loopback-only Termux backend is the only candidate consistent with the one-phone/ZERO COST constraint, but remains unapproved and unproven: Python/Bionic imports, required cryptography, Redis TLS/ACL/persistence, Android TLS trust, Firebase lifecycle, SQLite durability, and Android process recovery need actual-device evidence.
- Existing Termux signature/keyring mismatch remains a hard stop. No package/repository/key changes, dependency downgrade, encryption change, or Termux command was performed.
- Added [Android Backend Host Architecture Audit](ANDROID_BACKEND_HOST_AUDIT.md) with blocker matrix and safe proof sequence. Documentation-only; no backend URL, secret, host, APK integration, or production security setting changed.
- Criteria 8, 20, 25, 30, 31, 34, 35, 36, 38, and 39 remain OPEN. Stage 1 remains 300/400 ticks = 75% provisional; no tick awarded. Stages 2–6 NOT SCORED; overall 20.90% historical only.


---

## Verified exact-HEAD CI checkpoint — 2026-11-16

Branch: `phase-2/market-data-foundation`  
Code HEAD tested: `251ab3c0e4fa77fa6fd7057cc8ce586ca54291e8`

- Automated Tests workflow [43873948272](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43873948272): success; **969 backend tests passed**; frontend unit tests/build, frontend secret scans, Android preflight/publisher tests, dependency audit, container build, Redis + persistent-volume smoke test, Trivy scan/report and synthetic outbox benchmark all passed.
- CodeQL [43873948379](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43873948379): Python and JavaScript/TypeScript passed.
- Full Git History Secret Audit [43873948423](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43873948423): passed.

This is a verified CI checkpoint for the code HEAD. Subsequent commits in this progress record are documentation-only and do not modify application code.

### Gate 10 correction — alerting and observability

The alert delivery implementation is not absent: the repository contains a durable SQLite trigger outbox, lease-safe bounded batches, capped retries, terminal failure handling, owner-scoped FCM fan-out capped at ten devices, and an opt-in lifespan worker requiring encrypted device-token storage and Firebase application credentials. Criterion 39 remains open pending proof of zero incremental cost, operator receipt/acknowledgement, escalation and recovery drills. The worker must not be enabled by default.

The `/health` endpoint is liveness-only. Worker status is in-memory. A complete authenticated metrics/logging/retention/dashboard system is not evidenced, so Criterion 38 remains open.

### Current progress accounting

Stage 1 remains 30/40 provisional = 300/400 ticks = 75% provisional. Gate 10 remains 0/10 officially closed. Stage 2–6 remain NOT SCORED. The owner-confirmed 20.90% overall value remains historical; no fresh weighted overall value is asserted. No ticks were awarded by CI or documentation updates.


---

## 2026-11-16 — Gate 38 implementation slice

Added bounded process-local HTTP metrics and privacy-preserving structured request logs. The private `/internal/metrics` endpoint is disabled by default and appears only when an owner-injected `OBSERVABILITY_METRICS_TOKEN` is configured. The token must be 32–256 non-whitespace characters, is excluded from Settings repr/str, and is checked with constant-time comparison.

Metrics contain method, static route template, status class and latency buckets only. Route cardinality is capped and excess routes aggregated. Raw URLs, query strings, path parameters, client IPs, headers and credentials are excluded from structured request logs. Scrape requests are excluded from their own telemetry.

This is not Gate 38 closure. Metrics reset on restart and do not aggregate across replicas. Durable retention, log rotation, multi-process aggregation, dashboard, threshold alerting and production host access/network policy remain unverified. Endpoint remains disabled unless explicitly configured. No paid dependency or Termux operation was used. No ticks awarded pending exact-HEAD CI and external acceptance.


---

## Exact-HEAD verification — 2026-11-16

**Code HEAD:** `140cbead825d8550524728e121d7a5320356490d`

- Automated Tests [43876109415](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43876109415): success; **974 backend tests passed in 43.46 seconds**; frontend tests/build, frontend secret scans, Android preflight and preview-publisher tests, backend dependency audit, container build, Redis ACL/persistent-volume smoke, Trivy and synthetic outbox benchmark passed.
- CodeQL [43876108946](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43876108946): Python and JavaScript/TypeScript analyses passed.
- Full Git History Secret Audit [43876109163](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43876109163): passed.
- Trivy report artifact [14229468472](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43876109415): parsed `trivy-current.json` shows zero vulnerabilities, including zero HIGH/CRITICAL.

The Vercel status remains an external build-rate-limit/upgrade prompt. No paid plan was selected. No live provider feed or paid service was enabled.

### Gate 38 implementation evidence

The exact tested commit contains the bounded process-local HTTP metrics collector, opt-in authenticated `/internal/metrics` endpoint, request IDs, and privacy-preserving structured request log events. Endpoint remains disabled unless the host injects `OBSERVABILITY_METRICS_TOKEN`. CI passed tests for default-off behavior, unauthorized access, authenticated scrape, response privacy, token strength and token redaction.

Still open for Criterion 38: metrics reset on process restart; no cross-process aggregation, durable retention, log rotation, operator dashboard, threshold alerting or production host access/network acceptance has been demonstrated. Therefore Gate 38 remains open and no Stage 1 ticks are awarded.


---

## Gate 38 follow-up — authenticated alert-worker status and deployment recovery — 2026-11-16

### Code change

At exact code HEAD `4c10d71b414630c234eca97fe3b18d2f2d757b2b`, added `GET /internal/alert-delivery` beside the existing opt-in `/internal/metrics` route.

- Both routes are absent unless `OBSERVABILITY_METRICS_TOKEN` is injected.
- Both require the matching bearer token and use constant-time comparison.
- Alert status is restricted to enabled/state, last batch counters and a sanitized error class; no device token, Firebase credential, owner identifier or raw exception payload is returned.
- Responses are private/no-store.
- Regression tests cover route absence, unauthorized access and authorized sanitized status.

### Exact-HEAD CI and Vercel evidence

Branch: `phase-2/market-data-foundation`  
Exact code HEAD: `4c10d71b414630c234eca97fe3b18d2f2d757b2b`

- Automated Tests [#43878724911](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43878724911): **SUCCESS**; **976 backend tests passed in 18.79 seconds**. Frontend tests/build, frontend secret scans, Android preflight/publisher tests, dependency audits, synthetic outbox benchmark, container build, Redis ACL/persistent-volume smoke test, Trivy image scan and report uploads passed.
- CodeQL [#43878724803](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43878724803): **SUCCESS**.
- Full Git History Secret Audit [#43878725073](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/43878725073): **SUCCESS**.
- Vercel commit status: **SUCCESS**, description: “Deployment has completed”. The earlier build-rate-limit status is no longer blocking this commit's deployment. This status alone does not prove that the production alias, backend, Firebase identity, Redis, HTTPS/WSS proxy or owner-device client flow are fully accepted.

### WebSocket and provider lifecycle boundary

The provider-aware downstream WebSocket consumer fix remains in the branch and is covered by the current backend suite: exact provider/dataset/publisher/instrument identity is used for authorization, snapshot, subscription fan-out and durable replay, with cross-provider isolation.

The upstream `ProviderManager` remains Databento-oriented. The documented bounded multi-provider pool is still design-only; no second provider adapter or upstream socket is active. The next safe implementation prerequisite is a concrete candidate with independently verified recurring-$0 cost, intended display/cache/redistribution rights, venue and data-family coverage, quota/capacity limits and freshness evidence. No paid or unlicensed feed is activated.

### Gate 10 and project meter

| Gate | Current repository evidence | Remaining acceptance |
|---:|---|---|
| 8 | History/source/bundle secret scans pass | Owner-controlled host secret injection and no-billing configuration |
| 20 | Firebase client/server verification code and tests exist | Real production sign-in, expiry/revocation and entitlement-denial flow |
| 25 | Redis ACL, authentication and CI persistence smoke pass | Owner-host TLS/private binding, restart persistence and failure behavior |
| 30 | Full shared-SQLite restore helper and CI restore regression pass | Actual target-device/host restore report and application-level verification |
| 31 | Authenticated AES-256-GCM/PBKDF2 helper and tamper/wrong-key tests pass | Safe Termux dependency path, separate key custody, off-host destination and recovery drill |
| 34 | Container persistent-volume and ownership smoke pass | Target-host/device restart durability, permissions and disk-pressure recovery |
| 35 | Backend container build and liveness endpoint pass | Actual HTTPS termination and external health verification |
| 36 | Authenticated provider-aware downstream WebSocket tests pass | Real WSS through reverse proxy and supported clients |
| 38 | Bounded metrics, privacy-preserving request logs and token-gated worker-status endpoint exist | Durable retention, multi-process aggregation, dashboard, alert thresholds and host access controls |
| 39 | Durable trigger outbox, lease/retry worker, encrypted device-token store and owner-scoped FCM adapter exist | Zero-incremental-cost proof, operator receipt/acknowledgement, escalation and recovery drill |

**No gate is officially closed by this CI/deployment result.** Stage 1 remains 30/40 provisional = 300/400 ticks = **75% provisional**; Gate 10 remains **0/10 officially closed**. Stages 2–6 remain **NOT SCORED**. Overall 20.90% remains a historical checkpoint; no fresh weighted total is asserted.

No Termux action was required or performed. No paid hosting, provider, monitoring service or publication fee was introduced.


## Gate 10 batch 13 — WebSocket probe panel correction and exact-head acceptance (2026-11-17)

- Fixed the isolated synthetic WebSocket probe panel's event-log separator so messages render on separate lines; added a regression assertion in backend/tests/test_vercel_ws_poc.py.
- Exact code HEAD f372e3ff6fb68e9747bc6b4069be120e7a5213f1: Automated Tests [#44070243153](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44070243153), CodeQL [#44070243169](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44070243169), and Full Git History Secret Audit [#44070243157](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44070243157) all completed SUCCESS.
- Validation: 211 frontend tests and 993 backend tests passed; frontend build/source/bundle scans, backend dependency audit, synthetic SQLite outbox benchmark, backend container build, Redis shared-guard + persistent-volume smoke test, Trivy HIGH/CRITICAL scan and report upload passed. Trivy reported zero HIGH/CRITICAL findings across the scanned OS and Python package targets.
- Dedicated SSO-protected FastAPI POC preview dpl_GXoAVpfXF7raiWJCVZrmf4PyPLmw from the exact commit reached READY. No bypass/share URL or custom domain was created. The latest 30-minute runtime-log query returned no records; live protected HTTP/WSS acceptance has not yet been observed.
- Owner-reported Android debug APK installation and launch succeeded. This is only a local install/startup smoke test; UI rendering, backend connection, Firebase identity and market-data acceptance remain unverified. APK app-code source remains ce079f8402a08b2d3bcdf64c3c80f41b8230fffd; the newer POC-only change does not alter APK app code.
- Gate 36 remains OPEN. Stage 1 remains 300/400 = 75% provisional; Gate 10 remains 0/10 formally closed. Gates 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39 remain open pending their distinct external acceptance. Stages 2–6 remain NOT SCORED; overall 20.90% remains historical only.
- Zero-cost preserved. No paid services or Termux changes.


## Gate 36 follow-up — explicit Fluid Compute config

- Added version-controlled `poc/vercel_ws/vercel.json` with `fluid: true` for the dedicated FastAPI POC Root Directory.
- Added a regression test to assert the deployment config continues to enable Fluid Compute.
- Vercel documents Fluid Compute as required for Python WebSocket serving on Functions; per-deployment `fluid` config is supported. This improves reproducibility but does not replace protected live HTTP/WSS acceptance.
- No changes to the main Vite project, app runtime, production data flows, or deployment protection. Gate 36 remains OPEN pending actual handshake and lifecycle checks.


## 2026-11-17 — latest Gate 10 evidence refresh (exact HEAD ad2abeba3f6372eee97e23dc1fd738e9d2578fd0)

- Automated Tests & Build [44071698421](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44071698421): **SUCCESS**. Frontend/backend tests, frontend build and secret scans, synthetic outbox benchmark, backend container build, Redis shared-guard/persistent-volume smoke test, image scan, report export and upload passed.
- CodeQL [44071698260](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44071698260): **SUCCESS**; Full Git History Secret Audit [44071698322](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44071698322): **SUCCESS**.
- Isolated Vercel FastAPI preview `dpl_7xdoEjEo1sWdeusHTse8Zp3rzDnD` is READY from this exact SHA. SSO remains enabled; no bypass link or custom domain.
- Explicit `fluid: true` config and regression test are present. Live HTTP/WSS acceptance and runtime Fluid read-back remain pending.
- No Gate closure or ticks awarded. Stage 1 remains 300/400 = 75% provisional; Gate 10 0/10 formally closed; all ten external criteria remain open. Stages 2–6 NOT SCORED; overall 20.90% historical only.
- Zero-cost maintained; no Termux action needed.


## 2026-11-17 — owner-device WebSocket smoke evidence

The owner reports opening the SSO-protected FastAPI preview and seeing **Connected**, a server `ready` handshake in `synthetic-only` mode, then a successful synthetic ping/pong (ID `browser-1`, sequence `1`) in the same session. This confirms the basic browser-to-server and server-to-browser path for one synthetic session. It is not production market-data or cross-instance evidence. Disconnect/reconnect with a fresh session, connection lifetime/close behavior, authenticated health endpoint, and cross-instance fan-out remain unverified. Gate 36 stays OPEN; no formal gate or Stage 1 tick is awarded.


---

## 2026-11-17 — Owner-reported WebSocket reconnect/idle-timeout evidence

On the SSO-protected synthetic WebSocket browser panel, the owner reported that the prior session closed with code `1000`; a subsequent connection emitted a fresh `ready` event with session ID `47f6768472b44268a51cb8caec4f65a5`, different from the first observed session `bcb292945f444cf79f593fa65027ce56`. The new session then emitted `idle_timeout` for the same session ID and returned to a closed state.

This supports manual disconnect/reconnect creating a distinct session and the server idle-timeout close path operating. No second-session ping/pong was reported, so no second-session pong or sequence-reset claim is made. The exact deployment URL used for this follow-up was not included in the owner report.

Exact latest documentation HEAD before this record: `9fee5bd53c661a6fecb3e7191b055f8f332bc611`. Its Automated Tests & Build [44073208476](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44073208476), CodeQL [44073208283](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44073208283), and Full Git History Secret Audit [44073208375](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/44073208375) all completed **SUCCESS**. Dedicated Vercel POC deployment `dpl_5UqXmPcPha4ySMs6mMfQWaMiHseT` is **READY** from that exact HEAD.

Gate 36 remains OPEN. Stage 1 remains 300/400 ticks = 75% provisional; Gate 10 remains 0/10 formally closed. No progress ticks are awarded for this partial external smoke test. The remaining checks include protected `/health`, ping/pong on the fresh session, measured maximum-duration behavior, repeatability, Android-native acceptance, independent Fluid Compute runtime confirmation, and production cross-instance fan-out.


## Gate 36 — fresh-session round-trip automation — 2026-11-17

The isolated browser probe panel now automatically sends one synthetic ping after every server ready event. The ping identifier resets to browser-1 for each session, allowing the owner to see whether each reconnect receives a matching pong with sequence 1 without needing a separate manual button press. The manual ping button remains available and continues the sequence.

Added backend regression coverage for two independent WebSocket sessions: each must receive a distinct session ID, and each session's first pong must have sequence 1 and carry its own session ID. Added a browser-panel source assertion for automatic ping-on-ready behavior.

This improves the test harness and CI evidence only. It does not substitute for owner-device evidence on the deployed preview, protected /health, Vercel maximum-duration behavior, Android-native WSS, or cross-instance production fan-out. Gate 36 remains OPEN. No Stage 1 ticks are awarded; the official Stage 1 meter remains 300/400 = 75% provisional and Gate 10 remains 0/10 formally closed.


## Gate 36 — same-session protected HTTP health probe — 2026-11-17

The isolated browser panel now performs a same-origin GET to /health on page load, with no-store caching and same-origin credentials. It logs the response status, success flag and JSON payload in the same event stream as WebSocket events. The request reuses the authenticated SSO browser session; no public bypass, token exposure or SSO relaxation is introduced. A regression assertion protects the request configuration and event type.

This is a harness improvement only. A live /health response is not yet claimed until the protected deployed panel reports HTTP 200 and the expected synthetic-only payload. Gate 36 remains OPEN; Stage 1 remains 300/400 = 75% provisional and Gate 10 remains 0/10 formally closed. No ticks are added.


## Gate 36 — owner-device protected HTTP and fresh WSS round-trip — 2026-11-17

The owner supplied a live browser event sequence from the latest protected POC preview:

- Same-origin protected /health returned HTTP **200**, ok=true, with the expected dezzta-ws-poc / synthetic-only response and production_data_connected=false.
- WebSocket emitted ready for session d576d71e45684042adcca47624a86c4b.
- The browser's automatic synthetic ping returned pong, ID browser-1, sequence **1**, carrying the matching session ID.
- The same session emitted idle_timeout, confirming the bounded idle-close path.

This upgrades Gate 36 evidence from harness-only to owner-device live HTTP and WSS smoke evidence. It does not connect production market data, Firebase, Redis, or a production worker.

Exact-head CI for 07530d74c43b98de7b9a3f44b1c05eec5db9987e completed:
- Automated Tests & Build 44076533920: **SUCCESS**, all listed test, audit, container, Redis/persistent-volume and image-scan/report steps completed.
- CodeQL 44076533946: **SUCCESS**.
- Full Git History Secret Audit 44076533891: **SUCCESS**.

Still open for Gate 36: one explicit manual close-to-reconnect trace showing a fresh session and first pong; Vercel maximum-duration close; independent Fluid Compute runtime read-back; native Android WSS acceptance; and production cross-instance fan-out. Gate 36 remains OPEN; Stage 1 remains 300/400 = 75% provisional; Gate 10 remains 0/10 formally closed. No ticks are added for this smoke test or CI result.


---

## Batch 62J-225 — exact-head reconciliation and current production blockers (24 November 2026)

**Audited branch:** `phase-2/market-data-foundation`  
**Pre-documentation HEAD:** `2d56e8c079801bcbaa1c47963844c31736476589`  
**Exact-HEAD CI:** 4/4 configured workflows terminal SUCCESS  
**Scope:** documentation reconciliation only; no runtime source, tests, dependencies, secrets, deployment, or paid services changed.

### Exact-HEAD workflow evidence

All four workflow runs report the exact SHA `2d56e8c079801bcbaa1c47963844c31736476589` and terminal `completed / success`:

| Workflow | Run ID | Result |
|---|---:|---|
| Automated Tests | [45417603350](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45417603350) | 🟩 SUCCESS |
| CodeQL Security Analysis | [45417602448](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45417602448) | 🟩 SUCCESS |
| OCI ARM64 Image Readiness | [45417606609](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45417606609) | 🟩 SUCCESS |
| Full Git History Secret Audit | [45417602216](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45417602216) | 🟩 SUCCESS |

No workflow was queued or in progress in the exact-SHA query. This is GitHub CI evidence, not public production WSS, live market-data, owner-host or Android physical-device acceptance.

### WebSocket / Gate 25 / infrastructure status

- 🟩 Repository foundations: protocol validation, ticket/authentication enforcement, reconnect/sequence/replay and Redis replica/recovery logic; Batch 223 shared-series owner consistency has exact-head CI acceptance.
- 🟩 Gate 25 repository-side checks: owner-pinned Ed25519 allow-list, persisted receipt signature re-verification, identity/key binding, durable checkpoint digest comparison and fail-closed validation before Redis client construction.
- 🟥 Gate 25 external acceptance remains OPEN: owner private-key custody, authenticated owner-host callback transport, actual signed snapshot transfer, retrieval of each gateway's persisted immutable receipt, restart-time re-verification and multi-gateway durable high-water acknowledgement.
- 🟥 Gate 36 remains OPEN: public HTTPS/WSS and reverse proxy/TLS, independent runtime/Fluid Compute read-back, Android-native WSS lifecycle and production multi-instance fan-out.
- 🟥 Firebase production sign-in/revocation/entitlement E2E remains OPEN.
- 🟥 Redis destructive retention remains BLOCKED until gateway inventory/retirement, pending-entry policy, per-gateway durable floor acknowledgements, separate retention authority and crash-safe trim/reconcile are accepted. XTRIM/XDEL and consumer-group destruction remain unauthorized.
- No external host credentials, private keys, production endpoint or second device were available to verify. Do not convert repository tests or synthetic preview evidence into production acceptance.

### Indicator ledger — no score inflation

| Indicator | Verified foundation | Visible chart integration | Status |
|---|---|---|---|
| SMA20 | 20-close mean; first valid index 19 | Not integrated | 🟨 Foundation |
| EMA20 | SMA-seeded; alpha 2/21; first valid index 19 | Not integrated | 🟨 Foundation |
| RSI14 Wilder | 14-change seed and Wilder recurrence; first valid index 14 | No 0–100 pane/30–70 guides | 🟨 Foundation |
| MACD12/26/9 | EMA12−EMA26; signal EMA9; histogram identity; MACD index 25, signal/histogram 33 | No pane/lines/histogram | 🟨 Foundation |
| Bollinger20,2 | Population standard deviation; mean ± 2σ; first valid index 19 | No three-line overlay/fill | 🟨 Foundation |
| Shared Indicator Hook | Exact keyed immutable snapshot, shared cache, trust gating, stale-output clearing | Not integrated into CandlestickChart | 🟨 Foundation |
| Footprint PRO 2GD | Synthetic/offline accumulator only | Owner references recorded; renderer gated | 🟧 Gated |
| Volume Profile / Complete VP / movable-range VP tool | No complete production implementation verified | Not integrated | 🟥 Open |
| Heatmap | No accepted depth/liquidity engine and renderer | Not integrated; owner reference/data contract required | 🟥 Open |
| Liquidation Maps | No accepted methodology/provenance/renderer | Not integrated | 🟥 Open |

Focused test inventory remains 17 calculation-engine + 7 shared-hook = 24 named tests; it is not a completion percentage. Footprint OFF must preserve ordinary candle spacing; explicit ON alone enables the spaced-cluster layout. Indicator visual expansion remains behind the official Stage 4 gate, scoped blueprint and owner review. Aggregate indicator completion remains **NOT SCORED** because no approved denominator/weights exist.

### Official progress accounting

- Stage 1: **30/40 criteria = 300/400 ticks = 75% provisional**; previously recorded, not independently re-audited in this documentation cycle.
- Gate 10: **0/10 formally closed**; external acceptance remains OPEN.
- Stage 2: active engineering, denominator not approved — 🟦 NOT SCORED.
- Stages 3–6: ⬜ NOT SCORED.
- Overall project: ⚪ NOT SCORED; no approved weighted denominator.
- Aggregate indicators: ⚪ NOT SCORED.
- IP3S/significant progress: ⚪ NOT SCORED; no approved scoring formula applied.

Do not extrapolate Stage 1's provisional 75% to total project completion. No Stage 1 ticks or indicator credit are awarded by this documentation reconciliation.

### Execution order retained

1. Continue only source-backed repository work that does not cross the owner-review boundary.
2. Gate 25 next requires real owner-host authenticated transfer and durable remote receipt/restart evidence; no callback-only simulation is sufficient.
3. Then public WSS/TLS and Firebase production E2E.
4. Then browser/Android real-device lifecycle and production multi-instance recovery.
5. Keep Redis destructive retention blocked until its independent safety contract passes.
6. Keep indicator UI work behind Stage 4 and its approved blueprint/review.

**Constraints:** ZERO COST; active branch only; `main` untouched; no Vercel deployment; target remains approximately 24 December 2026 as a planning target, not a guarantee.


---

## Batch 62J-226 — indicator test-count correction (24 November 2026)

A fresh declaration-level audit of the current branch source supersedes the earlier current-count statements in this document. Counting each `it(...)` declaration in the two focused suites gives:

- `src/indicators/indicatorCalculations.test.ts`: **21 named tests**.
- `src/indicators/useMarketIndicators.test.ts`: **7 named tests**.
- **Current focused indicator total: 28 named tests (21 + 7).**

This is a source declaration count, not a claim that 28 indicators are implemented or that all 28 passed independently. Exact-head Automated Tests workflow is the pass/fail authority. Older batch entries recording 17 + 7 = 24 are retained as historical counts at their respective earlier source revisions and must not be read as the current count. Indicator aggregate completion remains NOT SCORED; no visual-integration credit is awarded. The calculations and hook remain foundations until chart binding, controls, pane/overlay rendering, identity/lifecycle clearing and render-level acceptance are complete.


---

## Batch 62J-227 — exact-HEAD CI closure, WebSocket boundary re-audit, and indicator ledger synchronization (24 November 2026)

**Branch:** `phase-2/market-data-foundation`  
**Audited source/documentation HEAD:** `435dc3faa564d2afae6b5e7a3cb717c6232d4d08`  
**Exact-HEAD CI:** 4/4 configured workflows terminal SUCCESS  
**Cost:** ZERO COST • **main:** untouched • **Vercel:** no deployment  
**Delivery target:** approximately 24 December 2026 (planning target, not a guarantee)

### 1. Exact-HEAD CI — all workflows terminal

The branch HEAD was checked before this documentation update. All four workflow runs below reference the exact SHA `435dc3faa564d2afae6b5e7a3cb717c6232d4d08`, and each run plus its job steps is terminal SUCCESS:

| Workflow | Run ID | Result |
|---|---:|---|
| Automated Tests | [45427397505](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45427397505) | 🟩 SUCCESS |
| CodeQL Security Analysis | [45427397419](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45427397419) | 🟩 SUCCESS |
| OCI ARM64 Image Readiness | [45427397478](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45427397478) | 🟩 SUCCESS |
| Full Git History Secret Audit | [45427397474](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45427397474) | 🟩 SUCCESS |

Automated Tests completed all 39/39 listed steps, including frontend unit tests/build, backend tests, isolated Redis TLS CA/hostname fixture, synthetic Worker/Workerd and Durable Object checks, Android host/release preflight checks, dependency audits, backend container build/smoke and image scan/report steps. CodeQL completed Python and JavaScript/TypeScript. ARM64 completed all 7/7 steps. Secret-history audit completed all 6/6 steps. No exact-HEAD workflow remained queued or in progress at the time of this audit.

This closes the CI wait from Batch 62J-226. It does not establish public production WSS, Firebase production E2E, owner-host snapshot transport, or physical-device acceptance.

### 2. WebSocket / Gate 25 source boundary re-audit

Read current branch source:
- `backend/app/ohlcv_redis_gateway_runtime.py`
- `backend/app/snapshot_attestation.py`
- `backend/tests/test_ohlcv_redis_gateway_runtime.py`
- the latest Gate 25 and cross-path acceptance records.

Confirmed repository-side controls include owner-pinned Ed25519 trust keys, deterministic snapshot attestation verification, immutable persisted receipt re-verification, authenticated source/key binding, checkpoint/receipt cursor and digest equality, retention/schema/protocol validation, and fail-closed ordering before Redis client construction. The runtime closes a Redis client if consumer construction fails. No new source defect was established by this targeted re-audit; no speculative runtime edit was made.

External acceptance remains open and cannot be manufactured in repository tests:
1. Authenticated owner-host snapshot transfer and retrieval of each gateway's persisted immutable receipt.
2. Restart/re-verification and durable high-water acknowledgement from every gateway.
3. Public HTTPS/WSS endpoint, reverse proxy and TLS proof.
4. Firebase production sign-in, entitlement and revocation E2E.
5. Browser/Android lifecycle, process-death recovery, network handover and production multi-instance failover.
6. Redis destructive retention only after gateway inventory/retirement, pending-entry policy, per-gateway floor acknowledgements, separate authority and crash-safe trim/reconcile are proven.

No production secrets, private keys, host, domain, paid service, or destructive Redis operation was introduced. XTRIM/XDEL and consumer-group destruction remain unauthorized.

### 3. Indicator inventory — declaration-level recount

A fresh source count at `435dc3faa564d2afae6b5e7a3cb717c6232d4d08` confirms:
- `src/indicators/indicatorCalculations.test.ts`: **21** named `it(...)` tests.
- `src/indicators/useMarketIndicators.test.ts`: **7** named `it(...)` tests.
- Focused indicator total: **28 named tests (21 + 7)**.

The exact-HEAD Automated Tests workflow succeeded. The count is test inventory, not indicator count or a completion percentage.

| Indicator / subsystem | Verified calculation or data foundation | Visible chart integration | Status |
|---|---|---|---|
| SMA20 | 20-close arithmetic mean; first valid source index 19 | Overlay, toggle, legend/latest value and lifecycle absent | 🟨 Foundation |
| EMA20 | SMA-seeded EMA; alpha 2/21; first valid index 19 | Overlay, toggle, legend/latest value and lifecycle absent | 🟨 Foundation |
| RSI14 Wilder | 14-change seed + Wilder recurrence; first valid index 14 | 0–100 pane and 30/70 guides absent | 🟨 Foundation |
| MACD12/26/9 | EMA12−EMA26; EMA9 signal; histogram identity; MACD index 25, signal/histogram 33 | Pane, lines, histogram, zero guide absent | 🟨 Foundation |
| Bollinger20,2 | 20-close mean ± 2 population standard deviations; first valid index 19 | Three-line overlay, fill, toggle and latest values absent | 🟨 Foundation |
| Shared Indicator Hook | Exact keyed immutable backend snapshot, shared cache, trust gating, stale-output clearing | Not integrated into CandlestickChart | 🟨 Foundation |
| Footprint PRO 2GD | Synthetic/offline accumulator only; not exchange-native bid/ask truth | Visual renderer remains gated; user references recorded | 🟧 Gated |
| Volume Profile / Complete VP / movable-range VP tool | No complete production implementation verified | Not integrated | 🟥 Open |
| Heatmap | No accepted depth/liquidity engine and renderer | Not integrated; reference and validated depth contract still required | 🟥 Open |
| Liquidation Maps | No accepted methodology/provenance and renderer | Not integrated | 🟥 Open |

Footprint OFF must preserve normal candlestick spacing; explicit ON alone activates the dedicated spaced-cluster layout. Footprint and Heatmap visuals remain reference/blueprint gated. Major indicator chart integration remains behind the official Stage 4 gate and scoped user-reviewed blueprint. The older 24-test count in historical batch entries remains historical; this 28-test recount is the current source inventory. **Aggregate indicator progress remains NOT SCORED.**

### 4. Official progress dashboard — no score inflation

| Meter | Verified value | Status |
|---|---:|---|
| Stage 1 — Foundation, Security & Data Integrity | 30/40 criteria = 300/400 ticks = 75% provisional | 🟨 Active; inherited baseline, not re-scored in this batch |
| Stage 2 — Market Data Infrastructure | Active engineering; no approved denominator | 🟦 Active / NOT SCORED |
| Stage 3 | Not officially opened/scored | ⬜ NOT SCORED |
| Stage 4 | Waiting on stage gate / approved blueprint | 🟪 Gated / NOT SCORED |
| Stage 5 | Not officially opened/scored | ⬜ NOT SCORED |
| Stage 6 | Not officially opened/scored | ⬜ NOT SCORED |
| Gate 10 | 0/10 formally closed | 🟥 Open |
| Overall project | No approved six-stage weighted denominator | ⚪ NOT SCORED |
| Aggregate indicator completion | No approved indicator denominator/weights | ⚪ NOT SCORED |
| IP3S / significant progress | No approved scoring formula applied | ⚪ NOT SCORED |

Do not extrapolate Stage 1's provisional 75% to total project completion. This documentation/CI batch awards no stage ticks, no indicator integration credit and no external WebSocket gate closure.

### 5. Execution order retained

Continue repository-verifiable work first; then real owner-host authenticated transfer and durable receipt/restart proof (Gate 25); then public WSS/TLS and Firebase production E2E; then browser/Android lifecycle and multi-instance recovery; then Redis retention only after its safety contract. Indicator UI remains behind Stage 4 and its blueprint/review gate. No branch change, deployment, or paid service is authorized by this record.


---

## Batch 62J-228 — WebSocket color taxonomy and parent-gate roll-up correction (24 November 2026)

**Audited HEAD:** `f3ca6becff4d72ba1638e4cf0233366f5d3368bb`  
**Branch:** `phase-2/market-data-foundation`  
**Exact-HEAD CI:** 4/4 terminal SUCCESS  
**Scope:** status semantics and acceptance accounting; no runtime source changed  
**Cost:** ZERO COST • `main` untouched • Vercel deployment deferred

### Why a WebSocket sub-status can be yellow/green while the overall gate is red

There was no demonstrated code regression between the previous yellow/partial indication and the red end-to-end gate indication. The colors had been used at different scopes without a clear legend. A repository-side capability can be green or yellow while the parent production-acceptance gate remains red because external proof is still missing. These are separate dimensions, not a downgrade of the same test result.

The following color legend is now authoritative for new progress entries:

| Color | Meaning | What it does not mean |
|---|---|---|
| 🟩 Green | The named criterion is implemented and verified at the stated scope, with evidence | Does not automatically close its parent production gate |
| 🟨 Yellow | Partial foundation or repository-side capability exists; additional integration/acceptance remains | Does not mean production acceptance is complete |
| 🟧 Orange | Gated or blocked on a prerequisite, owner input, reference, or safety condition | Does not imply a code failure |
| 🟥 Red | The named acceptance criterion or parent end-to-end gate remains unmet/open | Does not mean already-green repository tests regressed |
| 🟦 Blue | Active work or CI currently running | Not a pass/fail result |
| 🟪 Purple | Stage/blueprint gate prevents implementation from starting | Not a defect report |
| ⬜ Grey | Not started / not yet assessed | Not evidence of failure |
| ⚪ Neutral | No approved denominator or score | Never convert to a guessed percentage |

### Canonical WebSocket roll-up at this HEAD

| Scope | Current status | Evidence / remaining acceptance |
|---|---|---|
| Browser protocol, ticket/authentication, replay and reconnect foundations | 🟩 Repository-verified | Existing source and exact-HEAD CI coverage |
| Redis replica, replay, recovery and consumer lifecycle foundations | 🟩 Repository-verified | Existing backend suites and synthetic Redis fixtures |
| Gate 25 owner-pinned Ed25519 verification, immutable receipt re-verification, source/key binding and fail-before-Redis | 🟩 Repository-verified | Batch 62J-221 source/test contract and exact-HEAD CI |
| Gate 25 owner-host private-key custody, authenticated remote transfer, each gateway's persisted receipt retrieval, restart re-verification and per-gateway durable high-water ACK | 🟥 External acceptance open | Requires actual owner-controlled host/gateway evidence; repository callback tests cannot prove remote custody or network authentication |
| Gate 25 parent acceptance | 🟥 OPEN | Parent gate closes only after all required external owner-host evidence is accepted |
| Gate 36 public HTTPS/WSS, reverse proxy/TLS, production runtime and physical Android lifecycle | 🟥 OPEN | Requires public endpoint and real deployment/device evidence |
| Firebase production sign-in, entitlement and revocation E2E | 🟥 OPEN | Requires owner-controlled Firebase project evidence |
| Browser/Android process-death, network handover, production multi-instance failover | 🟨/🟥 PARTIAL / OPEN | Repository foundations exist; deployed browser and real-device/host acceptance incomplete |
| Redis destructive retention | 🟧 BLOCKED | No XTRIM/XDEL/group destruction until gateway inventory/retirement, PEL policy, per-gateway floor ACK, separate authority and crash-safe trim/reconcile are proven |
| Whole WebSocket production end-to-end | 🟥 NOT COMPLETE | Parent status is determined by outstanding external acceptance, not the green repository rows |

**Important:** A green sub-row does not make Gate 25 or the complete WebSocket green. Likewise, a red parent gate does not invalidate a previously successful unit test or CI run. Future dashboards must show the scope next to every colored status.

### Exact-HEAD CI read-back

At `f3ca6becff4d72ba1638e4cf0233366f5d3368bb`, all configured workflows are terminal SUCCESS, with every reported job step completed and no failed steps:

- Automated Tests: [45428878737](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45428878737) — 41/41 steps.
- Full Git History Secret Audit: [45428878666](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45428878666) — 6/6 steps.
- CodeQL: [45428879181](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45428879181) — JavaScript/TypeScript 8/8 and Python 8/8.
- OCI ARM64: [45428878741](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/45428878741) — 7/7 steps.

This 4/4 result applies to this exact HEAD only. It is repository CI, not external production acceptance.

### Indicator progress reconciliation — no score inflation

| Indicator / subsystem | Current evidence | Chart/UI state | Status |
|---|---|---|---|
| SMA20 | 20-close arithmetic mean; first valid index 19 | Overlay/toggle/legend/latest value/lifecycle absent | 🟨 Foundation |
| EMA20 | SMA-seeded EMA, alpha 2/21; first valid index 19 | Overlay/toggle/legend/latest value/lifecycle absent | 🟨 Foundation |
| RSI14 Wilder | 14-change seed and Wilder recurrence; first valid index 14 | Pane and 30/70 guides absent | 🟨 Foundation |
| MACD12/26/9 | EMA12−EMA26; EMA9 signal; histogram identity; first MACD index 25, signal/histogram index 33 | Pane/lines/histogram/zero guide absent | 🟨 Foundation |
| Bollinger20,2 | 20-close mean ± 2 population standard deviations; first valid index 19 | Three-line overlay/fill/toggle/latest values absent | 🟨 Foundation |
| Shared Indicator Hook | Keyed immutable snapshot, shared cache, trust gating, stale-output clearing | Not integrated into CandlestickChart | 🟨 Foundation |
| Footprint PRO 2GD | Synthetic/offline accumulator only; not exchange-native bid/ask truth | Renderer gated; two user reference images on record | 🟧 Gated |
| Volume Profile / Complete VP / movable-range VP | No complete production implementation verified | Not integrated | 🟥 Open |
| Heatmap | Depth/liquidity engine and accepted renderer not verified | Visual implementation remains gated; user reference/data contract outstanding | 🟥 Open |
| Liquidation Maps | Methodology/provenance and renderer not accepted | Not integrated | 🟥 Open |

Focused test declaration inventory remains **28 total = 21 calculation tests + 7 shared-hook tests**. This is not a count of completed indicators or a completion percentage. All 28 are declarations in the two focused test files; exact-HEAD CI is the pass/fail authority. Older 24-count notes are historical source snapshots, not current inventory.

Footprint OFF must retain standard candle spacing; explicit ON alone enables the spaced-cluster layout. Footprint/Heatmap visual work and major chart integration remain behind the required stage/blueprint/user-review gates. Aggregate indicator progress stays NOT SCORED.

### Project progress dashboard — unchanged scores

| Meter | Current value | Status |
|---|---:|---|
| Stage 1 Foundation | 30/40 = 75% provisional; inherited baseline, not independently re-audited in this cycle | 🟨 |
| Stage 2 Market Data Infrastructure | Active; denominator not approved | 🟦 NOT SCORED |
| Stage 3 Chart Engine & Timeframe | Not formally scored | ⬜ NOT SCORED |
| Stage 4 Indicators & Analytics | Stage gate / blueprint required | 🟪 NOT SCORED |
| Stage 5 Professional UI & Interactive Tools | Not formally scored | ⬜ NOT SCORED |
| Stage 6 Hardening, Validation & APK Release | Not formally scored | ⬜ NOT SCORED |
| Gate 10 | 0/10 formally closed | 🟥 OPEN |
| Overall project | No approved weighted six-stage denominator | ⚪ NOT SCORED |
| Aggregate indicator completion | No approved denominator/weights | ⚪ NOT SCORED |
| IP3S / significant progress | No approved formula applied | ⚪ NOT SCORED |

No stage tick, indicator integration credit, Gate 25 external acceptance, or overall percentage is awarded by this documentation/status correction.

### Work order remains unchanged

1. Continue repository-verifiable work and exact-HEAD CI.
2. Close Gate 25 with actual owner-host authenticated transfer, persisted receipt retrieval, restart verification and durable high-water ACK from every gateway.
3. Close public WSS/TLS and Firebase production E2E.
4. Complete browser/Android lifecycle and production multi-instance recovery.
5. Consider Redis destructive retention only after all independent safety prerequisites pass.
6. Keep indicator chart UI behind Stage 4 and its scoped approved blueprint/user review.

No paid service, production credential, domain, deployment, or destructive Redis action was used. APK planning target remains approximately 24 December 2026, not end-of-month.
