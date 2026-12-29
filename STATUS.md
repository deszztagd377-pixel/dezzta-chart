# DEZZTA CHART — current checkpoint (29 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Latest source HEAD:** `4a7b6b052af0931d8e8b9447d26322f741d02077`  
**Full colour-coded record:** [docs/PROJECT_BLOCKER_STATUS_2026-12-29.md](docs/PROJECT_BLOCKER_STATUS_2026-12-29.md)

## Stage status

| Stage / task | Status | Evidence boundary |
|---|---|---|
| Stage 1 | 🔴 OPEN / IN PROGRESS | Binance production catalogue, authenticated live WSS, cTrader depth, Gate 10 and Android device E2E are not accepted. |
| Stage 2 | ⚪ LOCKED | Wait for Stage 1 acceptance. |
| Stage 3 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 4 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 5 | ⚪ LOCKED | Wait for preceding stage gates. |
| Stage 6 | ⚪ LOCKED | Release only after Stages 1–5 are accepted. |
| S1-a Binance Spot WSS | 🔴 BLOCKED | Browser catalogue bootstrap code exists; production D1 remains empty and no real WSS event is proven. |
| S1-b Binance → Worker → APK | 🔴 BLOCKED | No same-event physical-device evidence. |
| S1-c cTrader real depth | 🔴 BLOCKED | Provider credentials, symbol mapping and source/terms/zero-cost approvals are missing; no real depth event. |
| S1-d Scanner Pair + Gate 10 | 🟡 PARTIAL | UI and public Level-1 scanner exist; canonical depth and Gate 10 remain unaccepted (0/10). |
| S1-e Android real-data E2E | 🔴 BLOCKED | APK CI is not physical-device E2E. |
| S1-f Global OFF/lifecycle | 🔴 BLOCKED | Safe OFF state is confirmed; full owner-authenticated lifecycle E2E is not. |
| S1-g CI and Stage 1 closure | 🟡 PARTIAL | Latest readiness smoke, secret audit and cek-selesai passed; current tests/APK verification remain pending. |

## Latest execution

- 🟢 Binance retry regression: test first reproduced the defect (catalogue bootstrap was attempted only once); code now resets the retry guard when Markets is deactivated, and the subsequent frontend test run passed that regression.
- 🟡 Binance startup bootstrap: commit `afae017b78feb23192cf99f7d8eea5d0a834eb1c` adds a real public catalogue bootstrap on authenticated app startup, then verifies the D1 read-back against the sync acknowledgement. It does not turn the feed ON.
- 🟡 cTrader diagnostics: commit `4a7b6b052af0931d8e8b9447d26322f741d02077` displays the exact missing readiness keys in the panel without displaying secret values. The new UI test is awaiting current-HEAD CI.
- 🟢 [Production WSS Smoke #52528029270](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029270), [Secret Audit #52528029534](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029534), and [cek-selesai #52528029221](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029221) passed on exact HEAD `4a7b6b0`.
- 🟡 [Automated Tests #52528029335](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029335) is pending; [Android APK Build #52528029474](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/52528029474) is in progress. No APK artifact is claimed for this HEAD yet.
- 🔴 Latest read-only production D1 counts remain 0 for `instruments`, `spot_provider_mappings`, and `spot_instrument_shards`. Binance sync state is still `pending/item_count=0`; all seven scheduled Worker REST hosts have `network_error`.
- 🔴 Production `/ready`: Binance Spot remains OFF (`ingestEnabled=false)); cTrader remains OFF with credentials/account/symbol gates missing and all source/terms/zero-cost flags false.
- The official Binance API Market Data Terms v1.0 (last updated 4 Dec 2026) grant free access under a non-commercial CC BY-NC-SA 4.0 licence; commercial use requires a separate written enterprise data licence. The existing Worker terms flag is currently true, but the intended DEZZTA use must be confirmed as non-commercial before that flag is treated as verified. [Official terms](https://bin.bnbstatic.com/static/cms/cg08ou2ak0tn7mcplvfg/file/357e770240217327e18cb0709bffb5012253c00efaa7b52eb96add4d2fdb99c9.pdf).
- All Global, Spot, cTrader and OHLCV controls remain OFF. No production feed was activated.
- Deadline remains before **5 January 2027**.

Historical checkpoint entries below are retained as historical records; this section and the linked 29 December dossier are the current authority.

---

- Branch: `work/cloudflare-native-backend`
- Last verified project commit before this checkpoint: `6e16a44d05ef1f105d13bed59b0e1288fcfca402`
- Prompt persistence: `AGENTS.md` updated with the full verbatim `DZT-LURUS-1-6` prompt; commit `8d703124a7328468874983a531aeb3b777b83c4e`.
- Open PRs: none returned by GitHub search at checkpoint time. No PR created.
- `STATUS.md` did not previously exist; `status.json` remains the authoritative Stage 1 gate list. Production D1 Studio read-back confirms 20 tables and 12 applied migrations (the D1 list API's `num_tables: 0` metadata is stale/inconsistent), but live row counts are 0 for instruments, generic provider mappings, entitlements, Binance Spot mappings, and cTrader mappings.
- CI: Production WSS Smoke #646 passed public readiness and policy/validator checks; authenticated ingress and Global OFF steps were skipped because this was a push event. Secret Audit #2437 and cek-selesai #269 passed. Automated Tests #7307 and Android APK #1995 were pending with no jobs returned at last check; re-fetch before claiming outcomes.
- Production controls read-back: global WebSocket, Binance Spot, cTrader, and OHLCV are all OFF; Spot and Global controls are revision 1, cTrader revision 0. Deployed Worker has D1 + all four Durable Object bindings and Binance approval variables, but no cTrader credential bindings; only the owner UID secret is present. No feed was activated or changed.
- WSS boundary: push-mode workflow is readiness-only; authenticated Binance live event, cTrader depth event, and authenticated persisted Global OFF are dispatch-only and require owner credentials/configuration. No live event has been proven by this checkpoint.
- cTrader config in `cloudflare/native-backend/wrangler.jsonc`: source approval, terms verification, and zero-cost billing verification are all `false`; production D1 control is OFF, cTrader catalog is blocked, and the deployed Worker secret inventory contains only `WEBSOCKET_OWNER_UID` (no cTrader credential bindings). Do not enable until owner-approved source/terms/zero-cost evidence and credentials exist.
- Next: (1) owner runs authenticated WSS dispatch using secrets/vars already configured in GitHub Actions; (2) continue Gate 10 / D1 catalogue investigation on independent code path; (3) continue cTrader integration review in parallel without fabricating credentials or market events; (4) Android E2E remains owner-device evidence.
- Streaming invariant: one active pair; stop old pair before new pair; app exit closes upstream and sets OFF; persisted manual OFF remains OFF until deliberate ON.
