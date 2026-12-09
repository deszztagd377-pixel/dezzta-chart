# Batch 271.01 — Redis ACL Namespace Finding and Patch

## Finding

The Redis provider-owner claim previously used `dezzta:websocket:provider-owner:<digest>`. The restricted Redis ACL fixture grants access to the `dezzta:{guard-ws}:*` namespace, but not the former prefix. Therefore a production client authenticated with the fixture's exact ACL could be denied the provider claim's SET/GET/EVAL/DEL operations.

This was a source/configuration mismatch, not merely a documentation concern. The provider could not prove ownership if Redis rejected its claim operation.

## Patch

The claim key now uses:

```text
dezzta:{guard-ws}:provider-owner:<sha256(owner_name)>
```

The token remains random and private to the lease instance. The claim is created with SET NX and no EX/PX expiry. Renewal and release remain token-checked Lua operations.

## Verification

- Unit regression asserts the exact ACL namespace.
- Dedicated Redis TLS/ACL fixture exercises the actual provider-owner lease implementation.
- A second owner is denied while the first claim exists.
- The first owner renews and releases; the second owner can then acquire.
- The CI AOF restart check covers the same provider-owner key namespace.

## Status

**GREEN — exact-head source and CI proof.** This does not prove that the user's production Redis instance has identical ACL rules or topology.
