# Batch 271.03 — Real Redis TLS/ACL Integration Proof

The dedicated CI fixture starts an isolated Redis 7 container with:
- TLS-only listener; plaintext listener disabled.
- A generated test CA and a certificate valid for DNS localhost.
- A dedicated ACL user with narrowly scoped WebSocket guard, HTTP guard, and ACK key patterns.
- AOF persistence enabled with `appendfsync always` for this test fixture.

The integration test uses the real Redis client injected through `RedisSharedGuard.redis_client`. It creates a provider-owner lease, verifies the key prefix, confirms TTL is `-1`, proves a competing owner cannot acquire, verifies token-checked renewal, and releases the claim before allowing the second owner to acquire.

The same test also checks the expected negative TLS cases: wrong hostname, untrusted CA, and plaintext protocol downgrade.

**Result:** dedicated TLS/ACL integration step passed (**1 passed**). The full backend pytest process later reports one skip for this test because its environment is deliberately not configured there. These are separate execution contexts and must not be conflated.

**Boundary:** this is real Redis inside CI, not the production Redis service. Production TLS, ACL, persistence, failover, and replication remain YELLOW pending target-environment evidence.
