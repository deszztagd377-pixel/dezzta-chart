# DEZZTA CHART — checkpoint

- Branch: `work/cloudflare-native-backend`
- Last verified project commit before this checkpoint: `6e16a44d05ef1f105d13bed59b0e1288fcfca402`
- Prompt persistence: `AGENTS.md` updated with the full verbatim `DZT-LURUS-1-6` prompt; commit `8d703124a7328468874983a531aeb3b777b83c4e`.
- Open PRs: none returned by GitHub search at checkpoint time. No PR created.
- `STATUS.md` did not previously exist; `status.json` remains the authoritative Stage 1 gate list. Production D1 Studio read-back confirms 20 tables and 12 applied migrations (the D1 list API's `num_tables: 0` metadata is stale/inconsistent), but live row counts are 0 for instruments, generic provider mappings, entitlements, Binance Spot mappings, and cTrader mappings.
- CI: Production WSS Smoke #646 passed public readiness and policy/validator checks; authenticated ingress and Global OFF steps were skipped because this was a push event. Secret Audit #2437 and cek-selesai #269 passed. Automated Tests #7307 and Android APK #1995 were pending with no jobs returned at last check; re-fetch before claiming outcomes.
- WSS boundary: push-mode workflow is readiness-only; authenticated Binance live event, cTrader depth event, and authenticated persisted Global OFF are dispatch-only and require owner credentials/configuration. No live event has been proven by this checkpoint.
- cTrader config in `cloudflare/native-backend/wrangler.jsonc`: source approval, terms verification, and zero-cost billing verification are all `false`; production D1 control is OFF, cTrader catalog is blocked, and the deployed Worker secret inventory contains only `WEBSOCKET_OWNER_UID` (no cTrader credential bindings). Do not enable until owner-approved source/terms/zero-cost evidence and credentials exist.
- Next: (1) owner runs authenticated WSS dispatch using secrets/vars already configured in GitHub Actions; (2) continue Gate 10 / D1 catalogue investigation on independent code path; (3) continue cTrader integration review in parallel without fabricating credentials or market events; (4) Android E2E remains owner-device evidence.
- Streaming invariant: one active pair; stop old pair before new pair; app exit closes upstream and sets OFF; persisted manual OFF remains OFF until deliberate ON.
