# Batch 275-02 — Server Master race-window model

The relevant sequence is: control-loop snapshot → lifecycle mutex → early shared-state recheck → Redis provider-owner claim/renewal → final shared-state recheck → provider start.

Batch 274 already guarded the stale snapshot while waiting for the lifecycle mutex. Batch 275 closes a later interval: Server Master can change ON → OFF while the process is acquiring or renewing the Redis provider-owner claim.

Without the final read, a stale ON value could survive the Redis operation and still authorize an upstream start. The final read makes the shared Server Master state authoritative again immediately before the start call.

Boundary: the final read and the SDK start call are not one atomic Redis transaction. An OFF transition can still occur after the final read or while the SDK start operation is already executing. The owner API must therefore retain its pending/acknowledgement semantics; this patch does not claim a mathematically atomic global stop.
