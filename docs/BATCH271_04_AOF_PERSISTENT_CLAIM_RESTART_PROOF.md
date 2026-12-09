# Batch 271.04 — Persistent Provider Claim Across Redis Restart

The CI TLS/ACL workflow now writes a provider-owner canary under the exact key namespace:

```text
dezzta:{guard-ws}:provider-owner:ci-aof-restart-canary
```

It uses SET NX without EX/PX, verifies TTL returns `-1`, restarts the Redis container, reads the key back, compares the expected value, and deletes the canary. The fixture runs with AOF and `appendfsync always`, so the acknowledged write is fsynced before the restart check.

**Result:** the AOF restart canary passed in exact-head run #48069631520. The same workflow's TLS-only listener and ACL persistence checks also passed.

This proves persistence through a controlled container restart in the CI fixture. It does **not** prove survival through asynchronous replica promotion, storage loss, eviction, operator misconfiguration, or a production provider failover. Those remain separate acceptance gates.
