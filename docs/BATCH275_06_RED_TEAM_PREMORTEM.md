# Batch 275-06 — Red-team and premortem

1. **OFF arrives during Redis claim.** Root cause: network/Redis latency. Signal: revision changes between early and final reads. Blast radius: one unnecessary upstream connection attempt. Prevention: final shared-state read. Fallback: control loop drains provider and keeps OFF pending until exact replica acknowledgement.
2. **OFF arrives after final read.** Root cause: unavoidable non-atomic interval between Redis read and SDK call. Signal: owner revision advances while start is in flight. Prevention: keep owner API acknowledgement/pending contract; next hardening option is a shared start-reservation state machine. Fallback: stop and do not claim OFF confirmed until stop ACK.
3. **Redis read unavailable.** Root cause: network, ACL, or Redis outage. Signal: control read exception. Prevention: fail closed. Fallback: retry on the next bounded control poll; do not open provider.
4. **Provider start/stop hangs.** Root cause: SDK or upstream stall. Signal: lifecycle operation does not settle. Prevention: existing bounded start/stop handling and retained source handle. Fallback: keep ownership and OFF pending; do not start a successor.
5. **Redis failover loses an acknowledged claim.** Root cause: persistence/replication rollback. Signal: claim missing or conflicting owner after failover. Prevention: production Redis durability/failover acceptance remains mandatory; this patch does not solve it. Fallback: keep provider OFF until ownership is reconciled.

Residual risk is explicit; local tests cannot replace a real multi-replica production soak.
