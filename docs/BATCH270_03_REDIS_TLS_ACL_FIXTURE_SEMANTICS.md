# Batch 270.03 — Redis TLS / ACL Fixture Semantics

**GREEN — isolated CI fixture; YELLOW — production Redis topology.**

A separate workflow procedure starts an isolated Redis TLS fixture and runs a dedicated TLS/hostname integration check (**1 passed**). It also records successful checks for TLS-only listener behavior, AOF data persistence after container restart, ACL persistence after restart, and rejection of unauthenticated access, an incorrect password, and unrelated SET commands.

The backend suite separately reports one TLS integration test skipped in its own pytest process. These results are distinct and must not be merged into a claim that every Redis TLS test ran.

Not proven: target production Redis plan, topology, network policy, durability configuration, failover, or sustained multi-replica load. No Redis production resource was created or changed.
