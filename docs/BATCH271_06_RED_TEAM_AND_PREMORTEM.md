# Batch 271.06 — Red-Team Review and Premortem

Risk scores below are qualitative engineering scores from 1 (lower) to 25 (higher), not measured probabilities.

| Option | Benefit | Main exposure | Risk | Difficulty | Fit |
|---|---|---|---:|---|---|
| TTL-only lease | Automatic recovery | Paused process may retain socket after expiry | 22/25 | Low | Not acceptable for strict ownership |
| Persistent token claim (current) | No expiry-based takeover; token-checked release | Stale claim after crash; Redis data-loss/failover risk | 11/25 | Medium | Safer interim control |
| Provider-native fencing epoch or authoritative egress relay | Can reject stale owners at the external boundary | Requires provider/gateway support and a new acceptance test | 6/25 residual target | High | Required direction for strict production fencing |

## Five premortem cases

1. **Redis failover loses the claim.** Signal: key disappears after promotion. Impact: two upstream sessions may coexist. Prevention: provider-native epoch or a durable authoritative relay; replica durability acknowledgement is not implemented. Fallback: force provider OFF and stop/reconcile all instances.
2. **Process crash leaves stale claim.** Signal: claim remains while its owner is absent. Impact: availability is blocked. Prevention: documented reconciliation after proving upstream stop. Fallback: keep OFF until stop is established, then token-safe cleanup.
3. **ACL drift blocks claim commands.** Signal: Redis NOPERM on SET/EVAL/GET/DEL. Impact: provider cannot acquire ownership. Prevention: retain the real TLS/ACL integration test. Fallback: fail closed; do not start provider.
4. **Redis timeout makes ownership ambiguous.** Signal: renewal cannot be confirmed. Impact: current owner must stop. Prevention: invalidate local ownership on timeout. Fallback: retry stop; keep claim until confirmed.
5. **Provider shutdown remains unconfirmed.** Signal: provider status remains connected or stop-unconfirmed. Impact: successor must not start. Prevention: retain source handle and claim. Fallback: keep global OFF pending.

## Plan B trigger

If production Redis durability/failover cannot be evidenced, or a stale owner can continue using the upstream after claim loss, do not enable the provider. Switch to provider-native fencing or a single authoritative relay that rejects stale owner epochs. Do not fall back to TTL-only locking.
