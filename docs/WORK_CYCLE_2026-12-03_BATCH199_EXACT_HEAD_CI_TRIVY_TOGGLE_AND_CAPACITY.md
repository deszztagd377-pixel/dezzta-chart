# Batch 199 — Exact-head CI #3107, Trivy artifact review, and toggle/capacity correction

Date: 3 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
PR: #19 — open, draft, unmerged  
PR branch: `work/batch144-fresh-trivy-container-gate`  
PR current HEAD: `1b1a73cdbab13d0bfb90e19fe92da555f65e6a1c`  
CI-tested code SHA: `1b1a73cdbab13d0bfb90e19fe92da555f65e6a1c`  
Workflow run: #3113 / `47111230953`  
Run URL: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47109735108  
Deadline: 24 December 2026 — 21 calendar days remain.

## 1. Exact CI result

Run #3113 is terminal SUCCESS:
- 48/48 job steps completed successfully.
- Tested SHA exactly equals current PR HEAD: `1b1a73cdbab13d0bfb90e19fe92da555f65e6a1c`.
- PR HEAD was later advanced to `755280b...` by one documentation-only correction commit. GitHub compare shows one commit ahead, zero behind; the only delta modifies Batch198 documentation, not source code.
- Thus all source code currently in PR HEAD is covered by CI #3107; the documentation-only correction itself was not rerun because it changes no executable source.

### CI objectives individually verified

The successful steps include:
- Gitleaks scan across reachable refs and commit history.
- Work-branch zero-deployment policy.
- Cloudflare ingress cost-exposure policy.
- Frontend dependency audit.
- Cloudflare ingress proxy contract and isolated Worker proof.
- Cloudflare Tunnel Compose validation.
- Local pinned workerd Worker proof.
- Frontend unit tests, production build, and frontend bundle credential scans.
- Android host read-only preflight and immutable preview publisher checks.
- FastAPI WebSocket proof.
- Redis TLS CA and hostname enforcement fixture.
- Backend tests.
- Synthetic SQLite outbox and metrics collector benchmarks.
- Backend dependency audit.
- Backend container build and smoke test with shared Redis guard and persistent volume.
- Trivy container scan, report export/upload, and fresh-report enforcement.

These are the exact configured test objectives. Synthetic benchmarks remain synthetic; they do not establish production throughput or a public WSS origin.

## 2. Direct Trivy artifact inspection

Artifact downloaded from exact-head run #3113:
- Name: `container-vulnerability-reports`
- Artifact ID: `15721524654`
- File: `trivy-current.json`
- Created: `2026-12-03T13:06:37.487867689Z`
- Image: `dezzta-chart-backend:ci`
- Image digest: `sha256:582bf857f84f57d724031199a752b7e191d1e9b0de6331af636eace7b8408e98`
- OS: Alpine 3.24.4
- Python: 3.12.16
- Image size: 589,576,704 bytes.

Direct JSON parse:
- OS package results: 0 reported vulnerabilities.
- Python package results: 0 reported vulnerabilities.

Scope: the artifact contains zero findings in its OS and Python package result arrays. This does not prove the image has no vulnerabilities of any kind, does not include runtime behavior, does not certify the frontend/browser, and does not guarantee future scan databases will return the same result. The workflow's severity enforcement and artifact freshness checks also passed.

## 3. Capacity correction — do not conflate active streams and cache entries

Source inspection at current PR code:
- `src/services/ohlcvSeriesSupervisorRegistry.ts`: `DEFAULT_MAX_ACTIVE_OHLCV_SERIES = 5`. This is the maximum active series supervisor count at that registry.
- `src/services/marketDataSeriesStore.ts`: default capacity is 32 keyed snapshot entries.

These are separate limits. The 32-entry store does not mean 32 live WebSocket connections. Batch198 was corrected to state this distinction.

## 4. Second-timeframe toggle — actual implementation semantics

Source files inspected:
- `src/App.tsx`
- `src/components/SettingsPanel.tsx`
- `src/components/TimeframeSelector.tsx`
- `src/utils/preferences.ts`
- `backend/app/config.py`

Verified behavior:
1. UI preference is persisted in localStorage and defaults OFF.
2. Turning OFF resets a selected second interval to `1d`.
3. The preference is passed to TimeframeSelector.
4. `verifiedLiveSecondTimeframes` is an empty set, so no second interval is selectable even if the user opts in.
5. Backend has an independent default-OFF setting and server allowlist `1s, 5s, 15s, 30s, 45s`.

Critical distinction:
- Current checkbox is a preference/availability gate.
- It is not yet an effective provider quota switch because no verified live second-resolution source is selectable and no measured provider demand is tied to the toggle.
- It is accurate to say second intervals remain unavailable and default-off.
- It is not accurate to claim the checkbox already reduces live provider messages or bandwidth.

Completion requirements before calling it a real quota switch:
- Shared capability contract between client and backend.
- OFF must release the matching series supervisor lease and upstream provider demand.
- ON must still pass server-side allowlist, authorization, and provider-capability checks.
- Prove zero second-timeframe subscriptions remain after OFF, route changes, backgrounding, sign-out, reconnect, and process restart.
- Measure provider subscriptions, messages and egress before/after; do not substitute estimates for measurements.

## 5. Scanner Pair — foundation-only status

Current `src/services/scannerPairMath.ts`:
- Computes close-to-close return percentage: `(latest / previous - 1) * 100`.
- Computes relative return difference against a base instrument in percentage points.
- Rejects invalid UUID identities, duplicate identities, invalid symbols/prices/timestamps, stale bars, future timestamps, and excessive latest timestamp skew.
- Sorts results deterministically.
- Has focused tests for arithmetic, malformed data, duplicate identity, stale data, time skew, and deterministic ordering.

Not implemented/certified:
- Live pair universe discovery.
- Bid/ask order book.
- Spread, visible depth, executed volume or liquidity metrics.
- Real-time scanner UI.
- Provider integration or measured live freshness.

The scanner is currently descriptive relative-performance math only. It does not infer or predict price direction and does not emit buy/sell signals. No indicator development was added.

## 6. Zero-cost and production boundary

CI confirms configured repository guardrails and that the test ingress configuration does not declare the listed paid storage/database/queue bindings. It does not certify every Cloudflare account resource, future usage, billing plan, or lifetime zero cost.

The production Tunnel Compose template continues to set:
- `DATABENTO_API_KEY=""`
- `DATABENTO_LIVE_ENABLED=false`
- `DATABENTO_HISTORICAL_ENABLED=false`
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false`

No live paid provider was activated. No Vercel deployment, Cloudflare deployment, account plan upgrade, billing setting modification, payment method addition, or production service activation occurred in this batch.

## 7. Stage and acceptance status

- CI #3113: GREEN, 48/48 steps, exact PR HEAD `1b1a73c...`.
- CI #3111: GREEN, 48/48 steps, source implementation SHA `755280b...`.
- CI #3107: GREEN, 48/48 steps, earlier SHA `4e2aa4c...`.
- Trivy artifact review: GREEN within stated OS/Python package scan scope.
- Frontend multi-series source/test lane: GREEN.
- Backend WebSocket isolation/cleanup source/test lane: GREEN.
- Cloudflare ingress contract and synthetic Worker tests: GREEN.
- Active series supervisor capacity: verified at 5.
- Keyed snapshot store capacity: verified at 32.
- Second-timeframe quota toggle: AMBER; preference exists, effective provider-demand switch not implemented/proven.
- Scanner Pair foundation: GREEN for descriptive return comparison only; live liquidity/order-book work remains deferred.
- Public WSS origin and authenticated production handshake: AMBER / not evidenced.
- Real live provider with sustainable lifetime-zero-cost rights: AMBER / not evidenced.
- Account-wide billing reconciliation: AMBER / read scope unavailable in prior audit.
- Android WebView real-device acceptance: AMBER / not run.
- Stage 1: remains 30/40 provisional; this batch does not inflate stage score.
- Gate 10: 0/10, locked pending Stage 1 40/40.
- Stage 2–6: not started/authorized.
- Final APK: Stage 6 only.
- PR #19 remains draft, open and unmerged.
- Ten-minute automation remains cancelled.

## 8. Next work sequence

1. Continue the production WSS origin feasibility path using Cloudflare, but do not deploy or activate billable services without verified cost boundary.
2. Implement the real OFF lease-release path only after a verified live provider capability exists; until then preserve default-off behavior.
3. Expand Android lifecycle and reconnect acceptance tests.
4. Resolve provider rights and hosting constraints for a sustainable no-cost live source.
5. Obtain authoritative Cloudflare billing/resource read evidence.
6. Re-score Stage 1 only from accepted evidence, then validate Gate 10 after 40/40.

## Conclusion

CI #3113 is terminal SUCCESS at 48/48 on exact current PR HEAD `1b1a73c...`. CI #3111 also passed 48/48 on source implementation SHA `755280b...`; the cancelled run on `ab08492...` is not counted. The downloaded Trivy report from exact-head run #3113 has zero reported OS and Python package vulnerabilities for the exact CI-built image and scan timestamp.

A precise correction was made to the prior status: the active supervisor limit is 5, while the snapshot store capacity is 32. The second-timeframe checkbox is currently a local opt-in preference, not a proven live quota switch. Scanner Pair remains descriptive return comparison only. Production WSS, live provider, account-wide billing certification and Android runtime acceptance remain unproven, so Stage 1 remains 30/40 provisional and Gate 10 remains locked.


## Exact-head CI #3113 update

- Run ID: `47111230953`
- Run number: `3113`
- Tested SHA: `1b1a73cdbab13d0bfb90e19fe92da555f65e6a1c`
- Conclusion: SUCCESS
- Job steps: 48/48 completed, 0 non-success steps.
- Trivy artifact ID: `15721524654`
- Trivy report timestamp: `2026-12-03T13:06:37.487867689Z`
- Backend image digest: `sha256:582bf857f84f57d724031199a752b7e191d1e9b0de6331af636eace7b8408e98`
- Direct report parse: Alpine OS package findings 0; Python package findings 0.

Run #3113 is the authoritative CI evidence for the exact PR HEAD at this checkpoint. Workflow: https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47111230953.
