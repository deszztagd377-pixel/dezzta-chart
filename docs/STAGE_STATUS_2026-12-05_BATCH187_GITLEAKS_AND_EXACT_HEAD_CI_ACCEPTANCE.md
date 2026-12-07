# Batch 187 — Gitleaks Configuration Recovery and Exact-Head CI Acceptance

Date: 5 December 2026  
Candidate PR: #20  
Candidate branch: `work/batch182-websocket-server-master-switch`  
Base: `work/batch134-websocket-evidence-reconciliation`  
Validated HEAD: `c4ca8353c6a2b8cf0789db16d4e1ff73d674410e`  
GitHub Actions run: `47519218444`

## 1. What was corrected

The preceding CI run `47517425898` did not scan Git history. Its log explicitly reported:

`unable to load gitleaks config ... toml: array elements must be separated by commas`

The report file was not produced, and the metadata upload step had no file. The earlier failure was therefore a configuration parse failure, not a confirmed secret finding and not a clean scan.

The malformed owner-control allowlist tail was replaced with one valid TOML block. The exception is constrained by all of:
- exact full historical owner-control line, including backticks;
- exact historical commit `c2733cbf55e7b5af4c1cc16c5134fc7372e08d7b`;
- exact file `docs/WEBSOCKET_PROVIDER_LIFECYCLE_BATCH184.md`.

No detector rule was disabled and no broad path/commit exemption was added.

Correction commit: `c4ca8353c6a2b8cf0789db16d4e1ff73d674410e`.

## 2. Exact-head CI result

Run `47519218444` completed with conclusion **success** for the exact validated HEAD above.

### Backend and lifecycle
- Backend suite: **1,586 passed, 1 skipped, 7 warnings**, 60.10 seconds.
- The skipped test is the TLS integration test inside the general backend suite; the dedicated isolated Redis TLS fixture step separately ran and passed its integration test command.
- The remote master-OFF lifecycle regression test passed.
- Server master startup-OFF and provider stop retry tests passed.
- The slow-provider shutdown ordering test passed.

### Gitleaks
- Pinned Gitleaks CLI download and checksum verification passed.
- Full reachable Git refs/history scan ran without configuration parse error.
- The redacted metadata artifact `redacted-secret-scan-metadata` was produced (159 bytes).
- Its JSON report is an empty array: no findings were emitted by this scan.
- The final secret/dependency enforcement step passed.

### Frontend and dependency audits
- Frontend dependency audit: `found 0 vulnerabilities`.
- Backend `pip-audit`: `No known vulnerabilities found`.
- Frontend source and built bundle secret checks passed.
- Frontend unit tests and production build passed.

### Cloudflare and runtime test lanes
- Production ingress Worker contract tests passed.
- Synthetic Worker proof tests passed.
- Pinned local `workerd` runtime tests passed.
- Durable Object hibernation, alarm and per-series isolation tests passed.
- Production Cloudflare Tunnel Compose validation passed.
- Redis TLS fixture tests, including CA and hostname enforcement, passed.
- Backend container build and smoke test passed.
- Container smoke test verified health, Redis ACL authentication, AOF data across restart, fail-closed outage response, backend reconnection, non-root execution, mounted-volume ownership, SQLite integrity/persistence and HTTP rate-limit rejection.
- Trivy HIGH/CRITICAL scan completed. The downloaded JSON report contained **0 vulnerabilities and 0 secret findings** across its two result targets.

### Synthetic benchmark scope
The CI uploaded synthetic WebSocket ACK, SQLite outbox and metrics collector benchmark reports. These prove bounded synthetic test workloads only. They are not measurements of a public production WSS endpoint, real exchange/provider feed, Cloudflare account quota, or Android device behavior.

## 3. What this CI proves — and does not prove

**Proven at source/CI level:**
- the Gitleaks configuration parses and the history scan executes;
- the repository scan emitted no findings for the reachable history scanned by this workflow;
- tested backend, frontend, Redis TLS, container and synthetic Cloudflare lanes passed;
- the owner server master-switch lifecycle tests pass, including remote OFF socket drain ordering.

**Not proven by this CI:**
- a publicly reachable production WSS origin with DNS/TLS and real external client handshake;
- a live market-data provider session, provider entitlement, real feed correctness, reconnect stability or long-duration soak;
- cross-process production Redis control behavior on the actual hosted deployment;
- actual Cloudflare account-wide billing/usage exposure or permanent zero-cost status;
- Android install/device lifecycle acceptance;
- APK release readiness.

CI container image size and test success do not constitute a production deployment. No Cloudflare deployment, paid-plan activation, billing mutation, Vercel deployment or APK release was performed.

## 4. Architecture and quota boundaries

The three controls remain separate:
1. WebSocket Server Master ON/OFF — gateway-level owner control.
2. Live Connection ON/OFF — per-client lifecycle.
3. Second Timeframe ON/OFF — optional interval policy.

The watchdog design performs one Redis shared-state read per backend process every 10 seconds:
- 1 process: 8,640 reads/day;
- 2 processes: 17,280 reads/day;
- N processes: 8,640 × N reads/day.

This is a measured design calculation, not a provider quota guarantee. Real Redis quota and billing headroom remain unverified. Pub/Sub can later reduce control propagation latency, but bounded polling remains necessary for reconciliation because Pub/Sub notifications can be missed.

The ProviderDemandCoordinator remains offline-only and is not connected to the live provider adapter. Do not claim demand-aware upstream resource shutdown.

## 5. Red-team / premortem

| Failure mode | Early signal | Prevention / fallback |
|---|---|---|
| Secret scanner silently skips | Missing/empty metadata artifact or config parse error | Require report artifact and final enforcement success; fail closed |
| Remote OFF closes only one process | Other instance retains local sockets | Multi-instance runtime test against shared Redis; keep OFF fail-closed |
| Provider remains active after all clients disconnect | Provider state remains live without demand | Keep provider-demand integration unaccepted until a real adapter and lease tests exist |
| Public WSS cannot reach origin | DNS/TLS/101 handshake absent | Validate origin and Cloudflare routing before activation; keep production switch OFF |
| Unexpected service usage/billing | Usage model or quotas not visible | No deployment or paid activation; retain account-wide billing as unverified |

## 6. Status and gate decision

- Exact-head CI #3289: **GREEN — success**, all workflow steps completed successfully.
- Gitleaks: **GREEN — scan executed; empty findings report**.
- Frontend dependency audit: **GREEN — 0 vulnerabilities reported**.
- Backend dependency audit: **GREEN — no known vulnerabilities reported**.
- Container HIGH/CRITICAL scan: **GREEN — 0 vulnerabilities and 0 secret findings in report**.
- Backend test suite: **GREEN — 1,586 passed; 1 skipped; 7 warnings**. The skip is disclosed above and its dedicated TLS fixture lane passed.
- PR #20: **OPEN / NOT MERGED**.
- Authoritative Stage 1 branch: unchanged.
- Stage 1 score: remains **30/40 provisional**; no percentage increase is claimed from this CI alone.
- Gate 10: remains **0/10 and locked**.
- Public production WSS / real provider / multi-instance deployment / Android soak: **not yet accepted**.
- Account-wide zero-cost certification: **unverified**.
- Scanner Pair: not implemented; remains gated behind Stage 1 completion.
- Stage 6 APK release: not produced.

This batch closes the Gitleaks configuration issue and validates the current candidate HEAD at CI level. It does not declare WebSocket Production 100% complete and does not authorize merging PR #20 or activating the production feed.
