# Batch 276.04 — Focused Test Matrix

Date: 8 December 2026  
Status: GREEN — all four new focused tests passed on the exact PR head.

New regression cases:
1. Redis commits SET NX but the response is lost; exact instance token is read back and ownership is recovered.
2. The key contains another instance's token; acquisition is denied.
3. Redis read-back is unavailable; acquisition raises the lease-unavailable exception and does not mark ownership acquired.
4. Redis returns the exact token as bytes; ownership is recovered.

The tests also verify follow-on renewal and token-checked release in the exact-token case. The complete backend suite provides regression coverage beyond these four cases.
