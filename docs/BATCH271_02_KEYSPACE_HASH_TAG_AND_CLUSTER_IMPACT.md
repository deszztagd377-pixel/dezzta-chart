# Batch 271.02 — Redis Keyspace, ACL Pattern, and Hash Tag

The revised key prefix matches the existing ACL rule `~dezzta:{guard-ws}:*`. Redis documents `~<pattern>` as a glob-style key permission. The literal `{guard-ws}` tag also makes the provider-owner key use the same Redis Cluster hash tag as the other WebSocket guard keys.

This is useful for key co-location where a deployment uses Redis Cluster and needs operations to address keys in one slot. It also means the provider-owner claim shares a slot with the WebSocket guard namespace; this is an intentional, narrow coordination key, not a claim that the entire Redis deployment is optimally sharded.

The owner name is SHA-256 hashed before inclusion in the key. The secret owner token is stored as the value and is not included in logs or the key name. Only one key is required for the single upstream provider owner.

**Verification:** exact-head CI run #48069631520 passed all 52 steps, including the real Redis TLS/ACL integration test.

**Residual:** production Redis ACLs must be checked against the actual deployed user. The CI fixture proves the repository's defined ACL, not an unseen account configuration.

Sources:
- Redis ACL key patterns: https://redis.io/docs/latest/management/security/acl/
- Redis hash tags: https://redis.io/docs/latest/develop/using-commands/keyspace/
