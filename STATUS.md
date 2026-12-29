# DEZZTA CHART — current checkpoint (29 December 2026)

**Branch:** `work/cloudflare-native-backend`  
**Latest verified source/test HEAD:** `9c5cd35294fc9a54c6c122da950c869201081ec9`  
**Full colour-coded record:** [docs/PROJECT_BLOCKER_STATUS_2026-12-29.md](docs/PROJECT_BLOCKER_STATUS_2026-12-29.md)

- 🟢 Exact-HEAD Automated Tests #52523359702, Android APK Build #52523359762, Secret Audit #52523359633 and cek-selesai #52523359726: **SUCCESS**. Last successful production deployment #52520421008 is on source commit `cbe22775`, not the exact latest test HEAD.
- 🟡 Production WSS smoke #52523359637: readiness/policy passed; authenticated live ingress and Global OFF were skipped on the push event. Optional real Binance benchmark steps in Automated Tests were skipped.
- 🔴 Binance production feed: OFF; latest read-only production D1 check still has zero canonical instruments, zero Spot mappings and zero Spot shards; all seven scheduled Worker Binance hosts are recorded as `network_error`. Browser-fetched owner-authenticated catalogue bootstrap is implemented, but its production app invocation is not yet proven.
- 🔴 cTrader depth: OFF; app credentials, account/symbol mapping and provider approvals are missing.
- 🟡 Scanner Pair: UI and public Level-1 scan exist; canonical depth and Gate 10 (0/10) are not accepted.
- 🔴 Android real-data/lifecycle E2E: not proven on a physical device.
- Stage 1: 🔴 OPEN / IN PROGRESS. Stages 2–6: ⚪ LOCKED.
- All Global, Spot, cTrader and OHLCV controls remain OFF. Latest live `/ready` read confirms `websocketServerEnabled=false`, `spot.ingestEnabled=false`, and `ctrader.enabled=false`. No production feed was activated.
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
