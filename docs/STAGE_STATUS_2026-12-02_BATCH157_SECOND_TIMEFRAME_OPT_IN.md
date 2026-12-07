# DEZZTA CHART — Batch 157: Second-Timeframe Opt-In and Fail-Closed Availability

**Date:** 2 December 2026  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**Latest implementation commit:** `7ddcac3a5a248c569e4e38d272649e0d2d4beb99`  
**PR:** #18 remains open and unmerged  
**Deadline:** 24 December 2026 — 22 calendar days from this checkpoint.

## 1. Objective

Add an explicit user preference for second-based chart intervals so the application has a safe, default-off control before any second-level live subscription can be enabled. The control must not turn on an unverified data source or allow a demo/sample series to masquerade as live market data.

## 2. Implementation

Six source/test files were updated:

1. `src/utils/preferences.ts`
   - Added `SECOND_TIMEFRAMES_ENABLED_STORAGE_KEY`.
2. `src/App.tsx`
   - Added a persisted boolean preference.
   - Default is `false`.
   - Turning the preference off resets a selected second-based timeframe to `1d`.
   - Restore defaults returns the preference to off.
3. `src/components/SettingsPanel.tsx`
   - Added an accessible checkbox labelled “Allow second-based intervals”.
   - The description explains that opt-in does not itself establish a verified live feed.
4. `src/components/TimeframeSelector.tsx`
   - Accepts `allowSecondTimeframes`.
   - Second-based intervals can only be selectable when both the user preference is enabled and the interval exists in the verified live-timeframe allowlist.
   - The verified live-timeframe allowlist is deliberately empty at this checkpoint.
5. `src/components/TimeframeSelector.test.tsx`
   - Verifies that opting in without a verified source still leaves second intervals disabled.
   - Updates the sample-data assertion to the revised explicit wording.
6. `src/utils/preferences.test.ts`
   - Verifies default-off behavior and persistence of explicit opt-in.

## 3. Fail-closed policy

The effective rule is:

`selectable(secondInterval) = userOptIn && verifiedLiveAllowlist.contains(interval)`

The verified allowlist is empty. Therefore:
- Default state is OFF.
- Turning the preference ON records intent only.
- No second-based interval is currently selectable.
- No second-based WebSocket subscription can be initiated through the timeframe selector.
- When the preference is turned OFF, any second timeframe selection is reset to daily.
- The existing daily sample remains the only selectable sample interval.

This is a quota-protection control and safe UI foundation, not a claim that a production second-level provider or stream is already available.

## 4. Static review and verification boundary

- All six changed files were read back from the target branch after writing.
- The test regex and assertion were reviewed and corrected in the final test commit.
- The App-to-SettingsPanel and App-to-TimeframeSelector props were checked for matching names and types.
- The current connector's commit-run lookup only returns pull-request-triggered workflow runs; the workflow also triggers on push. Its exact-head combined status response for this SHA was empty. Therefore no exact-head CI result is claimed here.
- The local container could not clone GitHub because DNS/network resolution for github.com was unavailable. No local test/build result is claimed.
- The exact-head GitHub Actions terminal result must be verified from the Actions run itself; the Batch 155 run is not evidence for Batch 157.

## 5. Cloudflare cost and quota controls

Official Cloudflare references:
- Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Workers spending limits: https://developers.cloudflare.com/workers/platform/spend-management/
- Usage-based billing: https://developers.cloudflare.com/billing/understand/usage-based-billing/

Current documented distinctions:
- Workers Free includes 100,000 requests per day. Exceeding the Free request limit rejects further requests; it is not the same as enabling Workers Paid overage.
- Workers Paid has a USD 5/month minimum and usage-based overages. The Standard Workers usage model is associated with Workers Paid.
- A WebSocket connection's initial upgrade is a request; WebSocket messages routed through a Worker are not individually counted as Worker requests under the documented Workers pricing model.
- A Workers spending limit can reject new Worker invocations after a threshold, but it is not an exact invoice cap; enforcement/metering delay and excluded products/subscriptions matter.
- Durable Objects, R2 and other Cloudflare products have separate billing treatment. A Workers spending limit does not cap every Cloudflare product.
- The account inventory previously reported `usage_model=standard` at account and Worker level, while the owner reports the dashboard currently shows Workers Free selected. These two observations are not reconciled. Do not assert the account is definitely Free or that ZERO COST is verified until the owner supplies the dashboard screenshot and billing state is independently confirmed.

## 6. ZERO COST actions taken

- No Cloudflare plan or usage-model setting changed.
- No Cloudflare Worker deployed or modified.
- No new Cloudflare resource created.
- No Vercel deployment initiated.
- No paid provider, domain, Redis host, or monitoring service added.
- No secrets or billing credentials read.
- No recurring 10-minute automation created or re-enabled.
- No change to `main`; PR #18 not merged.
- No indicators or Scanner Pair implementation.

## 7. Stage and acceptance status

- Stage 1 remains **30/40 provisional (75%)**. This batch adds no acceptance points until CI and runtime evidence are accepted.
- Gate 10 remains **0/10 and locked**.
- Stage 2–6 remain locked until Stage 1 is 40/40 and the owner explicitly authorizes Gate 10 validation and subsequent stage entry.
- Production WSS, public owner-controlled HTTPS origin, live Firebase revocation/entitlement E2E, owner Redis durability, provider live source, physical Android lifecycle and public-origin tests remain unproven.

## 8. Next technical work

1. Verify exact-head CI for `7ddcac3` and inspect the actual job purpose/results, not only the green summary.
2. Continue the client stream lifecycle and reconnect/heartbeat quota audit.
3. Reconcile Cloudflare Free-vs-Standard account state from the owner's screenshot and read-only billing evidence.
4. Complete a deploy-free Worker/origin contract test and identify a truly zero-cost, owner-controlled public HTTPS/WSS topology.
5. Do not enable production feed or consumer ACK until identity, entitlement, origin, provider, persistence, Android and quota acceptance are all evidenced.

**Conclusion:** Batch 157 adds a persisted default-off second-timeframe permission with a fail-closed allowlist. It does not activate second intervals, create live data, deploy a Worker, or certify production WebSocket readiness.
