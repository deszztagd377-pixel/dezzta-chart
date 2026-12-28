# DEZZTA CHART — checkpoint

- Branch: `work/cloudflare-native-backend`
- Last verified project commit before this checkpoint: `6e16a44d05ef1f105d13bed59b0e1288fcfca402`
- Prompt persistence: `AGENTS.md` updated with the full verbatim `DZT-LURUS-1-6` prompt; commit `8d703124a7328468874983a531aeb3b777b83c4e`.
- Open PRs: none returned by GitHub search at checkpoint time. No PR created.
- `STATUS.md` did not previously exist; `status.json` remains the authoritative Stage 1 gate list.
- CI: Production WSS Smoke #646 passed public readiness and policy/validator checks; authenticated ingress and Global OFF steps were skipped because this was a push event. Secret Audit #2437 and cek-selesai #269 passed. Automated Tests #7307 and Android APK #1995 were pending with no jobs returned at last check; re-fetch before claiming outcomes.
- WSS boundary: push-mode workflow is readiness-only; authenticated Binance live event, cTrader depth event, and authenticated persisted Global OFF are dispatch-only and require owner credentials/configuration. No live event has been proven by this checkpoint.
- cTrader config in `cloudflare/native-backend/wrangler.jsonc`: source approval, terms verification, and zero-cost billing verification are all `false`; do not enable until owner-approved evidence/config exists.
- Next: (1) owner runs authenticated WSS dispatch using secrets/vars already configured in GitHub Actions; (2) continue Gate 10 / D1 catalogue investigation on independent code path; (3) continue cTrader integration review in parallel without fabricating credentials or market events; (4) Android E2E remains owner-device evidence.
- Streaming invariant: one active pair; stop old pair before new pair; app exit closes upstream and sets OFF; persisted manual OFF remains OFF until deliberate ON.
