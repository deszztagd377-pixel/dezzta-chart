# Stage 1 — Batch 281 multi-work CI and transport audit
Date: 12 December 2026
Branch: `work/cloudflare-native-backend`
Audited source HEAD: `cb8875b3f99c5126e745502f91c7784c1aba16f6`
PR #66: OPEN, DRAFT, unmerged.

## Work tracks and evidence

### 1. Exact-HEAD CI
- Automated Tests pull-request run #48981676299: completed SUCCESS on the audited HEAD. Its single Test and Build job completed all steps successfully, including backend tests, dependency audits, backend container build/smoke, image scan/report and enforcement.
- A separate push-triggered Automated Tests run #48981674021 on the same SHA remained IN_PROGRESS at the final poll. Do not treat the unfinished duplicate as a failure or as a completed run.
- Combined commit status returned no status records; the workflow job results above are the available direct evidence.
- No code/test source was changed in this batch.

### 2. Android build
- Android Debug APK run #48981674052: completed SUCCESS on the same exact HEAD.
- Assemble debug APK, package identity/signature/checksum verification, provenance manifest, and short-lived artifact upload all completed SUCCESS.
- Artifact `dezzta-chart-android-debug-apk` exists, size 14,873,675 bytes, expiry 19 December 2026.
- Immutable preview-release publication was SKIPPED by workflow policy. This is not a final APK release and is not physical-device installation/acceptance.

### 3. Public ingress and origin transport source audit
Reviewed:
- `cloudflare/production-ingress/worker.mjs`
- `cloudflare/production-ingress/worker.node-test.mjs`
- `cloudflare/origin/worker.mjs`
- `cloudflare/origin/worker.node-test.mjs`

Source-level findings:
- WebSocket routes require an Upgrade: websocket request; ordinary HTTP routes reject unexpected upgrades.
- Ingress forwards via the configured Service Binding when present, otherwise a validated HTTPS origin target; loop and invalid-origin checks are present.
- Redirects are handled manually and rejected; an upstream WebSocket is accepted only when status is 101 and a WebSocket object exists. A normal HTTP response is not represented as a live socket.
- Query-string credentials are rejected; owner-control and ticket routes are method/path constrained.
- Origin applies the same real-upgrade boundary and fails closed if no backend target is available.
- Node tests cover the relevant request-validation, credential-query rejection, redirect rejection, transport failure and actual-upgrade contract paths.

These are source and deterministic test findings, not a public network handshake or live runtime observation.

### 4. Native backend identity and fail-closed audit
Reviewed:
- `cloudflare/native-backend/worker.mjs`
- `cloudflare/native-backend/worker.node-test.mjs`

Source-level findings:
- Firebase bearer validation, exact Origin allowlisting, owner UID requirement, short-lived ticket issuance and ticket hashing are present.
- Readiness fails closed when owner/CORS configuration or required schema is missing.
- Tests cover missing Firebase verifier configuration, invalid authentication, untrusted browser Origin, absent upgrade and OHLCV Server Master OFF behavior.
- Server Master implementation was not modified or reclassified as missing.

No live Firebase configuration, owner UID, provider approval, production ticket, external 101, or real data delivery was tested in this batch.

## Repository metadata reconciliation
- GitHub PR API and workflow metadata confirm current PR head is `cb8875b3f99c5126e745502f91c7784c1aba16f6`.
- The PR description still names an older source HEAD (`22cc8cfc...`), while `docs/PROJECT_PROGRESS.md` and the Batch 280 report name `68275723...`. These are stale checkpoint references and must not be used as the current branch SHA.
- The Batch 280 commit at `cb8875b3...` changes documentation only; it does not add runtime source changes.
- PR #66 remains OPEN and DRAFT; no merge or base-branch mutation was performed.

## Controls and non-claims
- No Cloudflare deployment, hostname activation, DNS change, secret creation, provider approval, D1 seed, Server Master mutation, Vercel deployment, billing change or paid resource was used.
- Public `workers.dev` remains intentionally disabled until the authorized Stage 6 test window.
- Account-wide billing entitlements remain unverified; ZERO COST is a hard requirement, not a proven account-wide billing state.
- Server Master ON/OFF implementation remains owner-confirmed successful; both live controls remain OFF.
- Stage 1 remains IN PROGRESS. Stage 1 provisional score remains 30/40; no point awarded by this batch. Gate 10 remains 0/10 LOCKED. Stages 2–6 remain gated.
- WSS is NOT 100% production-accepted. There is no external HTTP 101, real authorized feed, physical Android installation/delivery, app lifecycle, multi-client soak, or measured production quota/headroom evidence.

## Next ordered work
1. Reconcile stale PR description and progress-checkpoint SHA references against the actual branch head without touching `main`.
2. Complete remaining neutral transport/auth/revocation/lifecycle source and test audit; preserve the no-public-hostname boundary.
3. Keep the separate push CI run under observation; its final result must be recorded against the exact SHA.
4. Keep production WSS acceptance locked until all owner-controlled prerequisites and approved zero-cost test conditions are evidenced. Do not fabricate a target, provider, credential or live result.

No WSS 100% claim, Gate 10 pass, stage transition, deployment or release is made by this batch.
