# Provider ownership lease release read-back — verification evidence

Date: 9 December 2026  
Repository: `deszztagd377-pixel/dezzta-chart`  
Branch: `work/batch263-provider-stop-confirmation`

## Change identity

- Initial implementation commit: `b02b7fffc9724279c328789b1eaef6b573dc07bb`
- Lease/read-back and test-double correction: `b813e9e4bda5c1e5613404c199138248e8e75bc0`
- Final test expectation correction: `f1dd8e6ff7c40ec7d6a041844388fb196352ba5a`
- Final branch HEAD matches the exact tested commit above.
- Workflow: [CI run #48212180477](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/48212180477) — terminal **SUCCESS**, 52/52 steps completed.
- Backend pytest: **1,672 passed, 1 skipped, 14 warnings** in 80.47 seconds.

## Behavior hardened

The provider ownership claim is a persistent token-checked Redis key. The lifecycle caller must confirm upstream provider shutdown before releasing the claim.

The release path now handles both ambiguous and stale-owner outcomes:

1. If the Redis release command raises after an ambiguous network result, read the key back.
2. If the exact local token remains, keep the claim and report that a retry is required.
3. If the key is absent or has another token, retire this process's local claim; do not modify the other owner's token.
4. If the token-checked Lua release returns zero, mark this local lease lost and retire the local claim instead of leaving lifecycle reconciliation permanently blocked.

## Regression coverage observed in the final CI log

- Ambiguous delete committed but response lost: read-back confirms the old claim is gone and a successor can acquire.
- Ambiguous delete with the exact old token still present: the claim remains held and a later retry can release it.
- Old token cannot renew or remove a successor token.
- Redis acquisition with both SET and read-back unavailable remains fail-closed.
- The dedicated ambiguous-acquisition tests also passed, including exact-token ownership confirmation and binary Redis response handling.

## Scope and safety boundary

- This is a source-level lifecycle and lease-recovery hardening change.
- It is not a provider-native fencing token and does not prove strict safety across Redis failover/data loss.
- It is not a public production WebSocket handshake, external origin test, real market-data feed test, Firebase revocation E2E, Android lifecycle E2E, or multi-replica production soak.
- No production deployment, new Cloudflare resource, paid service activation, provider activation, billing mutation, or APK release was performed.

## Stage accounting

- Stage 1 remains **30/40 provisional (75%)**; this change is not assigned a stage point without formal acceptance mapping.
- Gate 10 remains **0/10 LOCKED**.
- Stages 2–6 remain gated; final APK release remains Stage 6 only.
- Account-wide billing remains **UNVERIFIED**.
