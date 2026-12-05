# DEZZTA CHART — Batch 223
## Permanent Databento exclusion and zero-cost market-data boundary

Date: 2026-12-05
Branch: `work/batch144-fresh-trivy-container-gate`
Target PR: #19 (open, draft, unmerged)
Decision class: architecture / licensing / zero-cost policy
Code changes: none
Deployments: none

## 1. Binding decision

Databento is **excluded** from DEZZTA CHART. It is not an approved development dependency, test data service, production source, fallback, or Stage 6 activation target. Do not create, request, store, or use a Databento credential. Do not enable any Databento live or historical feature flag.

This decision is stronger than the earlier default-off setting. Existing Databento-specific source files and configuration remain in the repository as legacy code for now; their presence is not approval to use the service. The current application has a Databento-specific factory path in `backend/app/main.py`, and `Settings.provider_configured` is currently based on whether a Databento key exists. The current feature flags default to false, but default-off is not the same as an enforced permanent exclusion. A later code-hardening batch must remove the active factory path or make production startup reject all Databento configuration. Do not claim this hardening has already been implemented.

## 2. Product-scope boundary

The current instrument roots are ES, NQ and GC, which represent CME Group futures product families. A public market-data stream from a different asset class or venue is not a drop-in replacement for these contracts.

A replacement must match all of the following:
- exact instrument identity and contract lifecycle (including expiry/roll mapping);
- trades, bid/ask and the required order-book depth, not merely a last-price ticker;
- event timestamps, sequence/update semantics and snapshot recovery;
- freshness appropriate to the UI label;
- explicit rights for the app's intended display, caching, derived calculations and any redistribution;
- recurring cost of exactly $0, with no expiring credit, paid entitlement, card requirement, overage billing or paid fallback.

If a candidate fails any item, it remains rejected. Do not relabel crypto, spot FX, equities, delayed reference prices or synthetic fixtures as CME futures data.

## 3. Independent evidence

### CME licensing and published fees

CME Group's published fee schedule effective June 1, 2026 lists non-zero charges for real-time distribution, real-time display devices, data feeds and non-display use. The schedule also lists some delayed-display fee lines at $0, but that does not establish a free public real-time API, a free redistribution licence, or a suitable full-depth feed.

CME Group's January 2025 non-display licensing guidelines state that access to CME information must be appropriately licensed under its Information License Agreement and describe research/analysis and other application uses as non-display use categories. The exact licensing classification depends on actual use and must not be guessed by this project.

Primary sources:
- CME Group, Fee List effective June 1, 2026: https://www.cmegroup.com/market-data/files/june-2026-market-data-fee-list.pdf
- CME Group, Data Licensing Policy Guidelines — Non-Display Use (January 2025): https://www.cmegroup.com/market-data/distributor/files/cme-group-data-licensing-policy-guidelines-and-non-display-licensing-faq.pdf
- CME Group, Real-Time & Historical Data: https://www.cmegroup.com/market-data/real-time-and-historical-data.html
- CME Group, Information Policies: https://www.cmegroup.com/market-data/license-data/information-policies.html

Conclusion: no permanent, fully licensed, zero-cost real-time CME futures source has been evidenced for this app. This is a scoped evidence conclusion, not a claim that no free delayed or limited personal-use data can exist anywhere.

### Existing project inventory

The repository's `docs/MARKET_DATA_SOURCE_INVENTORY_ZERO_COST.md` already distinguishes recurring-free access from data rights and identifies direct public venue endpoints as technical candidates only, not approved redistributable sources. It also identifies the existing Databento credit as finite rather than recurring free.

The current source-level re-audit (Batch 219) confirms the live provider demand coordinator is wired, but its production key and provider factory are Databento-specific. The fake-provider tests prove lease lifecycle only; they do not prove a licensed real feed.

## 4. Options evaluated

| Option | Pros | Cons | Risk /25 | Difficulty | Decision |
|---|---|---|---:|---|---|
| A. Keep live feed disabled; retain DEMO fixtures clearly labelled | Strict $0 exposure; preserves working UI and transport tests | No real-time futures prices | 5 | Low | **Selected now** |
| B. Replace provider with a public feed from another asset class | May provide a public no-key stream | Changes product scope; venue-specific coverage and app display rights still need review; not ES/NQ/GC | 16 | High | Not approved |
| C. Use a CME real-time feed under a paid or trial entitlement | Matches the current futures instruments | Violates permanent $0; licence and recurring fees may apply | 25 | Medium | Rejected |

Winning strategy: **A**. Do not activate any source until an evidence record proves every product-scope, licence, quota and zero-cost requirement.

## 5. Architecture and implementation boundary

The existing `LiveSource` protocol in `backend/app/provider.py` is provider-neutral at the interface level, but the manager, configuration, instrument definitions, provider identity, and application factory are still coupled to Databento. The next code task is not to bolt in an unrelated public feed. It is to isolate the legacy adapter behind a provider-neutral registry and enforce a production allowlist that contains no provider until one passes the policy.

Required guard behavior for the future hardening patch:
1. No Databento factory may be constructed in production.
2. Non-empty Databento credentials or live/historical flags must fail closed with a safe configuration error; credentials must never be logged.
3. Tests may inject deterministic fake `LiveSource` implementations, but tests must not make external provider calls.
4. DEMO fixtures must retain an explicit DEMO provenance label and must never set a production-live state.
5. The app must not silently switch to another asset class or a paid endpoint.
6. Provider onboarding requires a reviewed evidence file and a deliberate code allowlist change.

## 6. Five failure modes and prevention

| Failure mode | Root cause | Early warning | Prevention | Fallback |
|---|---|---|---|---|
| Databento is re-enabled accidentally | Legacy env flags remain present | Provider reports configured/live | Production startup rejects legacy config; secret scan and config tests | Keep live disabled and DEMO labelled |
| Wrong asset is passed off as futures | Venue/symbol strings are mapped loosely | Contract metadata or venue differs | Canonical instrument identity and strict venue allowlist | Reject unmapped instrument |
| Free endpoint is treated as free licence | API access confused with redistribution rights | Terms lack app display/redistribution permission | Require written/official terms evidence before allowlisting | Do not onboard |
| Quota silently creates cost or throttling | Limit and billing behavior not reviewed | 429/403 or account usage alert | Hard quotas, no payment details, no paid fallback, rate limiter | Stop ingestion and expose stale/offline state |
| Synthetic data appears live | Fixture and production state share labels | DEMO data gets live badge | Provenance type is mandatory end-to-end | Render DEMO label or no data |

## 7. Quantitative guardrails

- Recurring provider spend budget: **$0/month**.
- Trial/credit budget accepted as recurring infrastructure: **$0**.
- Paid fallback budget: **$0**.
- Provider overage budget: **$0**.
- Unverified data redistribution rights accepted: **0**.
- Provider activation without complete evidence: **0**.
- Production live sessions while no source is approved: **0**.

A free quota is not a cost guarantee if overage behavior, payment attachment, or terms are unknown. A no-key endpoint is not a licence. A free API does not imply free hosting, storage, bandwidth or distribution.

## 8. Definition of done for Databento exclusion

This decision is complete as policy/documentation. Runtime enforcement is a separate code task and is not marked complete yet.

The runtime hardening task is complete only when:
- a production-config test proves Databento key + either feature flag cannot start a source;
- a production-config test proves no Databento factory is constructed;
- a repository scan confirms no Databento credential is present in CI or deployment secrets (without printing secret values);
- injected fake-source lifecycle tests continue to pass;
- DEMO provenance remains explicit;
- the full exact-HEAD CI workflow passes and each job's purpose is reviewed;
- no deployment, billing change, plan activation or APK release occurs.

## 9. Stage and release effect

- Databento: **EXCLUDED**.
- Real-time CME futures source at permanent $0: **NOT VERIFIED**.
- Live production provider: **DISABLED / NOT ACCEPTED**.
- WebSocket transport/lifecycle repository tests: retain their existing evidence; no score increase from this policy note.
- WebSocket Production: **NOT 100%** because provider rights, source, public origin and account-wide cost evidence are not accepted.
- Scanner Pair: remains frozen at its existing 50% foundation; no ALL-PAIR ingestion or scanner UI work is authorized in this batch.
- Stage 1: remains at the previous provisional 30/40; no increase.
- Gate 10: 0/10, locked.
- Stages 2–6 and final APK: locked by stage order.
- Cloudflare and Vercel deployments: none.
- Paid services, plans, trials and credits: none activated.

This record is an engineering and licensing boundary, not a production acceptance certificate.
