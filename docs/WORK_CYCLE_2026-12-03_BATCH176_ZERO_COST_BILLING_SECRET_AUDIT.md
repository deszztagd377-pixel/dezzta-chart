# Batch 176 — zero-cost billing and credential safety audit

Date: 3 December 2026 (Asia/Jakarta)
Repository: `deszztagd377-pixel/dezzta-chart`
Branch: `work/batch144-fresh-trivy-container-gate`
PR: #19 — OPEN / DRAFT / UNMERGED
Scope: read-only source/configuration review plus this evidence document. No deployment, billing mutation, provider activation, secret read, secret write, or payment-method action was performed.

## Executive disposition

**ZERO COST is a hard acceptance gate. It is not currently proven end-to-end.** The repository contains useful fail-closed defaults, but the production hosting and Redis providers are not pinned to a verified permanent-free plan, and the connected Cloudflare account's billing reads previously returned HTTP 403 while the Workers usage-model API reported `standard`. The owner-provided Workers Free dashboard screenshot has not yet been received (the owner already stated upload is rate-limited; no repeat request is made).

No checkout/payment SDK was found in the inspected frontend package manifest/lockfile or backend requirements. This is a dependency-manifest check, not proof that no payment logic exists anywhere in every Git ref. A GitHub code search for common checkout terms returned no indexed matches; that search indexes the default branch, so it is not treated as authoritative for this feature branch. Exact-head Gitleaks CI remains the authoritative repository secret scan and is still pending.

## Five parallel audit lanes

| Lane | Evidence inspected | Finding | Status |
|---|---|---|---|
| 1. Payment/billing code surface | `package.json`, `package-lock.json`, `backend/requirements.txt`, scoped GitHub code searches | No Stripe/PayPal/Paddle/Lemon Squeezy SDK or checkout dependency was found in the inspected manifests. Backend production settings reject Databento credentials/live/historical activation under ZERO MONEY policy. Search indexing limitations mean this is not a full source proof. | AMBER — exact-head secret scan pending |
| 2. Secret and credential handling | `.github/workflows/ci.yml`, `backend/.env.example`, Cloudflare Tunnel Compose | CI runs Gitleaks across reachable refs and has frontend bundle credential scans. Example env file says never commit real credentials. Tunnel token is a file-mounted Docker secret, not an inline Compose environment value. No real secret value was read or printed. | AMBER — current head has no CI run |
| 3. Cloudflare cost boundary | production ingress `wrangler.jsonc`, synthetic proof `wrangler.jsonc`, prior read-only account inventory | Production ingress config has `workers_dev: true`, `preview_urls: false`, `observability.enabled: false`, and no DO/KV/R2 bindings. Synthetic proof config contains a Durable Object binding but is explicitly synthetic and separate from production ingress. No deployment was performed. Account usage-model/dashboard discrepancy remains unresolved. | AMBER — account billing state unverified |
| 4. Hosting, Redis and Firebase | `cloudflare/tunnel/compose.yaml`, `backend/.env.example`, frontend manifest, Vercel config | Compose expects an externally supplied host/runtime and tunnel token; it does not identify a permanent-free compute host. Production backend requires TLS Redis credentials, but no Redis provider or permanent-free entitlement is specified. Firebase project ID is required in production, but the actual Firebase plan/project billing state is not visible in this repo. Vercel deployment is disabled on the working branch; no deployment attempted. | AMBER — critical dependencies unpriced/unproven |
| 5. WebSocket, quota and release safety | Worker source/tests, backend settings, CI workflow, PR #19 | Ingress validates route/method/query, limits URL/query sizes, filters upstream headers, preserves Origin, and passes upstream handshake through. Second-based subscriptions default OFF and require explicit enable plus allowlist. Production WSS is not deployed or accepted; synthetic Worker tests are not a real market-data feed. | AMBER — exact-head CI and owner E2E pending |

## Billing-risk conclusions

### Cloudflare Workers

Official Cloudflare limits currently document Workers Free at 100,000 requests/day and 10 ms CPU per invocation. The initial WebSocket upgrade counts as a Worker request; messages on an established WebSocket are not each counted as HTTP requests. This does not make the service unlimited: daily upgrades, CPU, runtime interruptions, origin compute, Redis, and data licensing remain separate constraints.

Cloudflare's Workers spending limit is not a universal account invoice cap. The documentation says it applies to Workers usage charges after included usage, excludes the monthly subscription fee, and does not cover separately billed products such as Durable Objects, KV and R2. Reporting/blocking delay means it is not an exact maximum bill. Therefore it is not a substitute for keeping the account on a no-cost plan and not enabling paid products.

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/spend-management/
- https://developers.cloudflare.com/billing/understand/usage-based-billing/

### Firebase

Firebase documents Spark as a no-cost plan that does not require payment information for most services. Authentication (most methods) and Cloud Messaging are listed as no-cost products. Some Firebase products have quota-based no-cost allowances; on Spark, exceeding a product quota shuts that product off for the rest of the calendar month. Linking a Cloud Billing account can automatically move a project to Blaze. The project must not link a billing account or switch to Blaze under this ZERO COST requirement.

The repository's use of Firebase Admin identity verification does not prove the actual project is on Spark. Plan and project billing state remain owner-account facts and have not been verified here.

Official references:
- https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- https://firebase.google.com/pricing

### Vercel

The working branch is disabled for Vercel deployments in `vercel.json`; main is enabled. No Vercel deployment was started. Vercel documents Hobby as a free plan with usage caps; exceeding caps generally pauses the affected feature until the quota window resets, rather than requiring a paid upgrade. Hobby is limited to personal, non-commercial use. The account's actual plan and usage are not visible in this repository, so no account-specific zero-cost claim is made.

Official references:
- https://vercel.com/docs/plans/hobby
- https://vercel.com/docs/limits
- https://vercel.com/docs/plans

### GitHub Actions

The repository is public. GitHub documents standard GitHub-hosted Actions runners in public repositories as free. This means an exact-head CI run is not expected to consume private-repository included minutes, but it still uses GitHub service resources and must remain bounded. No workflow-dispatch action is exposed by the connected GitHub toolset; the workflow does include push triggers for this branch. A documentation-only commit is used to request a branch push run; actual run creation and completion must be verified from GitHub, not assumed.

Official reference:
- https://docs.github.com/en/actions/concepts/billing-and-usage

## Non-negotiable safety controls

1. Never print, copy into chat, commit, or place real API keys, Redis passwords, Firebase service-account JSON, Cloudflare tunnel tokens, or signing keys in source.
2. Never read or mutate account secrets to "test" billing. Only inspect non-secret plan/usage metadata through authorized read-only endpoints.
3. Never add checkout SDKs, payment pages, trials, paid-provider credentials, paid plan upgrades, or payment methods.
4. Keep Databento and other paid provider activation disabled in production.
5. Keep second-based WebSocket subscriptions disabled until a costed, quota-bounded feed path has passed acceptance.
6. Do not create Workers KV, R2, Durable Object, paid Redis, hosted backend, or Vercel deployments as a test shortcut.
7. If a service cannot guarantee a no-cost plan and fail-closed quota behavior, do not activate it. A feature may remain unavailable rather than risk a bill.
8. No lifetime-zero-cost guarantee is possible from a free-tier label alone. Revalidate provider terms, quotas and account plan before every production activation.

## Exact-head CI and PR state

At audit time:
- PR #19: OPEN, DRAFT, UNMERGED; GitHub currently reports mergeable.
- PR head: `ac786c06f479a972de6f74cbc7f9186b931285a2`.
- Workflow run lookup for that exact head returned no run for either `push` or `pull_request`.
- Combined commit status returned no status records.
- Earlier successful CI for an older SHA does not accept the Batch 175 Origin regression test or this Batch 176 documentation commit.
- The workflow's `push` trigger includes this feature branch. The workflow_dispatch tool is not available through the connected GitHub toolset.

This document is an audit record, not production acceptance. No Stage 1 points are awarded. Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 and locked; Stages 2–6 remain locked pending the defined stage criteria and owner authorization. Final APK remains Stage 6 only.

## Immediate next acceptance sequence

1. Verify the push-triggered CI run for the exact new head and inspect the Gitleaks, Worker ingress, runtime, backend and build steps individually.
2. Reconcile Cloudflare dashboard Workers Free status with account/worker usage-model metadata and billing visibility; do not change any setting to force agreement.
3. Establish a documented no-cost backend compute and TLS Redis arrangement before enabling production WSS. If no permanent-free host/storage exists, production WSS remains unactivated.
4. Verify Firebase project is Spark and only uses eligible no-cost products; do not link Cloud Billing.
5. Verify Vercel remains unused for this branch and do not deploy for test convenience.
6. Only then resume end-to-end WebSocket acceptance: real public HTTPS origin, owner Firebase identity/ticket/revocation, durable Redis replay, reconnect, and physical Android lifecycle.
7. Close WebSocket criteria only after each criterion has its own direct evidence; then evaluate Gate 10. No automatic Stage 2 transition.

**Disposition: AMBER.** Repository safeguards are present, but true end-to-end ZERO COST and production WebSocket readiness are not yet established. No billing settings, secrets, providers, deployments, or payment methods were changed.


## Correction — Vercel branch deployment guard (3 December 2026)

A second-pass review against Vercel's official `git.deploymentEnabled` documentation found that the previous sentence saying the working branch was disabled was inaccurate: unspecified branches default to `true`. The feature branch `work/batch144-fresh-trivy-container-gate` had no explicit exclusion at that time.

Read-only Vercel account inspection found:
- Team plan: Hobby.
- Two projects are linked to this GitHub repository: `dezzta-chart` and `dezzta-chart-ws-poc`.
- Preview deployment query for the exact working branch returned zero deployments in both projects.
- No Vercel deployment was created during this audit.

Corrective change committed as `fe5105da58be317be763165076ef597ac5d58eb0`:
- `vercel.json` now contains `"work/*": false`.
- `main: true` remains explicit.
- JSON syntax was independently parsed successfully.
- The exact feature branch now matches the exclusion pattern, so automatic Git deployments for `work/*` branches are disabled by repository configuration.

The Vercel documentation states that unspecified branches default to enabled and supports minimatch patterns for branch rules:
- https://vercel.com/docs/project-configuration/git-configuration

This is a preventive configuration guard, not proof of account-wide billing state. Vercel deployment inventory returned zero records for this branch before and after the corrective commit. The current head's CI run is tracked separately and must complete before this guard is marked CI-accepted.


## Reconciliation — exact-head CI and production ingress configuration (3 December 2026)

This section supersedes the earlier "Exact-head CI and PR state" paragraph above where it says the head scan is pending or no run exists. That text described the earlier audit instant and was not refreshed after the subsequent push-triggered run.

### Exact-head CI result

- PR head verified from GitHub: `7ab15d588bb9f1153cf22f793bf7a48b2c6fcb80`.
- Push-triggered workflow run: [#47008315068](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/47008315068).
- GitHub terminal state: `completed`, conclusion: `success`.
- Job `Test and Build`: terminal `success`.
- Individually inspected steps include pinned Gitleaks download and all-reachable-refs scan, Vercel work-branch deployment guard, Cloudflare production ingress proxy contract, isolated Worker runtime proof, Tunnel Compose validation, backend tests, TLS/CA/hostname/ACL Redis integration, durable AOF restart check, container build/smoke test, fresh Trivy report enforcement, and frontend dependency audit enforcement. All returned `completed/success`.
- The run was fetched for the exact SHA with event `push`; a pull_request-event lookup returned no run. This is why event type matters when checking this branch's workflow evidence.

**CI disposition: GREEN for the repository checks actually executed at this exact commit.** This is not a production WSS acceptance and does not prove account billing or provider licensing.

### Corrections to the earlier five-lane table

- Lane 1: exact-head Gitleaks and dependency-audit gates completed successfully in run #47008315068. The manifest inventory remains a scoped dependency check, not a full proof that no billing-related source exists anywhere.
- Lane 2: exact-head Gitleaks scan completed successfully. No secret value was accessed or exposed during this follow-up.
- Lane 5: the Origin-preservation contract test and ingress proxy tests completed successfully at the exact PR head. They prove the tested Node/Worker contract, not public-domain WSS behavior.

### Newly verified production-ingress blocker

The production ingress Worker reads `env.PRODUCTION_ORIGIN_URL` and returns HTTP 503 (`production_origin_unavailable`) when the value is absent or invalid. The checked-in `cloudflare/production-ingress/wrangler.jsonc` contains no `vars`, route, custom domain, or secret binding. Therefore the repository currently has a fail-closed Worker implementation and tests, but it does not contain the concrete origin configuration required for a working deployed ingress.

No origin URL was invented or inserted. No Worker was deployed. The production ingress endpoint is not live-accepted.

### Production WebSocket and ZERO COST disposition

- 🟢 Exact-head repository CI and its listed contract tests: accepted for that commit.
- 🟢 Second-based subscription guard: remains OFF by default with an empty allowlist; this is the safe quota posture, not a live-second-feed acceptance.
- 🟠 Public production WSS: not accepted; there is no deployed/verified public endpoint, configured production origin, or real upstream market-data source.
- 🟠 Owner Firebase identity/ticket/revocation and owner TLS Redis replay/reconnect E2E: not evidenced against the owner's production environment.
- 🟠 Android physical-device lifecycle: not tested; the owner has stated the project is operated from one Android phone and will inspect the APK later in the release process.
- 🟠 Account-wide permanent ZERO COST: not proven. Cloudflare dashboard screenshot is still pending from the owner due to upload limit; prior Billing API reads returned 403 and usage-model metadata reported `standard`. Firebase and Redis provider entitlements also remain unverified.

These are evidence gates, not permission to deploy or activate a paid service. No Stage 1 points are added by this reconciliation. Stage 1 remains 30/40 provisional; Gate 10 remains 0/10 locked; Stages 2–6 remain locked; APK remains Stage 6 only.

### Deadline arithmetic

As of 3 December 2026, 21 calendar days remain until 24 December 2026. The target covers Stages 1–6 and the Stage 6 APK, but no completion date is guaranteed. Stage gates will not be bypassed to make the date appear achievable.

### Actions and non-actions

This reconciliation changed documentation only. It did not deploy Cloudflare/Vercel, mutate billing, change usage model, create resources, activate a provider, access secret values, merge PR #19, unlock Gate 10, or create an APK.
