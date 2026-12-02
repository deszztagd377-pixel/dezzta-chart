# Batch 165 — Trivy exact-source result and Cloudflare Workers plan reconciliation

Date: 2 December 2026 (Asia/Jakarta)  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch144-fresh-trivy-container-gate`  
PR #19: OPEN, DRAFT, UNMERGED  
Current PR head before this documentation commit: `7dfbc2feffd7222e66498d37a4c432741a73f31d`  
Deadline: 24 December 2026.

## 1. Executive result

- The PR #19 CI workflow run #46900579272 completed with terminal SUCCESS. Its `Test and Build` job completed all 40 substantive steps successfully.
- The retained Trivy artifact from that run was downloaded and parsed. The report identifies the expected image `dezzta-chart-backend:ci`, Alpine 3.24.4, and contains zero HIGH/CRITICAL OS or library findings under the configured scan filter.
- Cloudflare dashboard evidence supplied by the account owner now shows the `Compute / Workers Free` subscription as `Active`, with `No payment method on file`. A separate Invoices view shows `No invoices`.
- This dashboard evidence is materially stronger than the earlier pricing-table screenshot and supports that the displayed Workers subscription is Free. However, the previously read API values `usage_model=standard` for the account and two Workers remain inconsistent with the dashboard evidence. Billing Read API calls remain denied (HTTP 403), so the discrepancy is not silently treated as resolved.
- No deployment, Worker invocation, Cloudflare resource mutation, plan change, payment action, production activation, or application runtime source change was performed in this batch.

## 2. PR #19 CI — terminal evidence

Workflow run: [#46900579272](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46900579272)  
Run head SHA: `6e4bd3a7190c26f653a282141322ffdc5cd9b0a1`  
Branch: `work/batch144-fresh-trivy-container-gate`  
Job: `Test and Build`  
Job ID: `143531819256`  
Conclusion: **SUCCESS**.

All 40 substantive workflow steps completed successfully, including:
- frontend dependency audit, tests and build;
- synthetic Cloudflare Worker/workerd and Durable Object tests;
- FastAPI WebSocket POC and Redis TLS fixture tests;
- backend tests and dependency audit;
- backend container build and smoke test;
- Trivy scan, JSON export, artifact upload and fresh-report enforcement.

This is repository CI evidence. Synthetic Worker, Redis and WebSocket fixtures are not evidence of owner-host production acceptance, a live provider feed, or a public production WSS endpoint.

The current PR head is `7dfbc2feffd7222e66498d37a4c432741a73f31d`. The only commit after the CI-tested SHA `6e4bd3a7190c26f653a282141322ffdc5cd9b0a1` is a documentation-only correction to the same checkpoint file, with commit message `docs: reconcile batch 144 CI run state [skip ci]`. The compare result shows exactly one changed documentation file, 3 additions and 3 deletions, with no source or workflow changes. Therefore run #46900579272 tests the same code and workflow content currently proposed by PR #19; it is not described as a CI run on the later documentation-only SHA.

## 3. Trivy artifact inspection

Artifact:
- Name: `container-vulnerability-reports`
- Artifact ID: `15614379528`
- SHA-256: `ab09ab706c0aaf6d63fd7640e0f49fa0414c7a7725ff195a8cb97df131a50dcd`
- File: `trivy-current.json`
- JSON size: 145,185 bytes
- Trivy version: `0.76.2`
- Image: `dezzta-chart-backend:ci`
- Image ID: `sha256:c8a6d7d904cce6c371101c7ae0d3e50903d8f346fa11251e41418f2380fb03f0`
- OS: Alpine 3.24.4
- Report classes: OS packages and language packages.

Inspection result: valid JSON; expected image identity; both result classes present; zero HIGH/CRITICAL vulnerability entries in the retained report. The previous HIGH finding CVE-2026-140044 across BusyBox package records is not present as a HIGH/CRITICAL finding in this latest report.

Scope limitation: the workflow explicitly filters to HIGH and CRITICAL severities and OS/library package types. This result does not mean that every vulnerability severity is absent, does not replace runtime testing, and does not certify the complete application or production host as vulnerability-free.

## 4. Cloudflare Workers subscription evidence

Owner-provided dashboard text from Billing → Subscriptions:
- Product: Compute / Workers
- Subscription: Workers Free
- Status: Active
- Payment method: No payment method on file
- Available upsell: Upgrade to Workers Paid, USD 5/month plus usage.

Owner-provided dashboard text from Billing → Invoices:
- “No invoices”
- “Your account currently has no invoices.”

Assessment:
- **Workers subscription shown in dashboard: FREE / ACTIVE.**
- **Payment method shown: NONE ON FILE.**
- **Invoices shown: NONE.**
- The earlier screenshot showing the public Free/Paid/Enterprise pricing comparison was not account-status evidence; the Subscriptions view is account-specific and is accepted as direct dashboard evidence for the displayed Workers subscription.
- Earlier read-only API inventory returned `usage_model=standard` for the account and both deployed Workers. Earlier Billing Read endpoints returned HTTP 403. Those API observations conflict with the dashboard subscription view and remain unresolved. Do not infer a Paid invoice or charge from `standard` alone; do not discard the dashboard evidence either.
- No plan, usage model, payment method, subscription, spend limit, or billing setting was changed.

Zero-cost conclusion: **Workers Free subscription is supported by the account dashboard; total Cloudflare account-wide zero-cost status is not yet fully certified** because the usage-model discrepancy and unavailable billing API reads remain open, and this check does not inventory every possible Cloudflare product or external service.

## 5. Project stage gates and production boundary

No Stage 1 points are awarded by this batch.
- Stage 1: 30/40 provisional (75%).
- Outstanding owner-environment criteria: 8, 20, 25, 30, 31, 34, 35, 36, 38 and 39, as enumerated in Batch 163.
- Gate 10: 0/10, locked.
- Stages 2–6: locked pending Stage 1 acceptance and explicit owner authorization.
- Final APK: Stage 6 only.
- No indicator development.
- Scanner Pair remains deferred until WebSocket acceptance is complete and owner-authorized.
- No live provider data, public production WSS, owner Firebase, owner-host Redis, physical Android lifecycle, production load/soak, backup/restore or incident drill is certified by this CI run.

## 6. Status table

| Workstream | Status | Evidence / boundary |
|---|---|---|
| PR #19 repository CI | GREEN | Run #46900579272 terminal SUCCESS; 40 substantive steps |
| Fresh Trivy report | GREEN for configured gate | Valid report, expected image, zero HIGH/CRITICAL OS/library findings |
| Container image security overall | NOT CERTIFIED | Lower severities and production runtime are outside this gate |
| Cloudflare Workers subscription | GREEN — FREE ACTIVE | Owner-provided account-specific Subscriptions view |
| Cloudflare payment method / invoices | GREEN — NONE SHOWN | Owner-provided dashboard views |
| Cloudflare usage-model reconciliation | AMBER / OPEN | API reported `standard`; Billing Read API returned 403 |
| Total account-wide zero cost | AMBER / NOT FULLY CERTIFIED | Workers Free is supported; other services and API discrepancy remain |
| Public production WSS | AMBER / NOT ACCEPTED | No owner ingress/provider acceptance |
| Stage 1 | AMBER — 30/40 PROVISIONAL | Ten owner-evidence criteria remain |
| Gate 10 | LOCKED — 0/10 | Not validated |
| Stages 2–6 / final APK | LOCKED | Acceptance sequence and authorization required |

## 7. Governance

PR #19 remains OPEN, DRAFT and UNMERGED. PR #18 remains OPEN and UNMERGED. No main-branch change, production deployment, Cloudflare resource creation, paid-plan activation, trial, top-up, domain, Tunnel or secret mutation was performed. Do not merge PR #19 automatically; keep it draft until the owner reviews the evidence and explicitly authorizes the next governance step.


## 8. Follow-up — direct API usage-model reconciliation

Read-only Cloudflare API verification performed after the owner supplied the Workers Free subscription view:
- Listed Worker scripts: `dezzta-chart-runner-relay` and `dezzta-chart-wss-lifetime-probe`.
- Direct GET of each Worker's `/usage-model` endpoint returned `standard`.
- Direct GET of each Worker's `/settings` endpoint also returned `usage_model=standard`.
- No Cloudflare API write was issued.

The Cloudflare OpenAPI schema was inspected for the usage-model operation:
- Allowed enum values: `standard`, `bundled`, `unbound`.
- There is no `free` enum value.
- The PUT operation description explicitly says replacing a Worker usage model requires a Workers Paid subscription.
- Therefore, attempting to set `free` is not a valid API operation, and replacing `standard` with `bundled` or `unbound` is not a supported way to select the Workers Free plan. Those values are legacy usage models, not the Free subscription.
- No update was attempted because it cannot establish Free billing and the documented PUT precondition is incompatible with the account's dashboard showing Workers Free Active.

This resolves the proposed change request: **do not change the API usage_model value**. Retain the verified dashboard subscription evidence and keep the API/dashboard mismatch recorded as unresolved until Cloudflare confirms why a Free-active account's two Worker usage-model reads return `standard`. The account-wide billing certification remains open; no paid plan, payment method, trial or spend-limit change was made.

Official references:
- Workers pricing and usage-model semantics: https://developers.cloudflare.com/workers/platform/pricing/
- Workers API schema: https://developers.cloudflare.com/api/typescript/resources/workers/
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
