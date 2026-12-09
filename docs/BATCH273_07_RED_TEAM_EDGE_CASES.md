# Batch 273-07 — Adversarial edge-case review

## Covered boundaries

- Zero length: rejected when the parameter is present.
- Maximum valid length: 128 characters accepted.
- One above maximum: 129 characters rejected.
- Character-set bypass: whitespace, slash, and Unicode rejected.
- Duplicate parameter ambiguity: rejected before series-key validation.
- Unknown query keys: rejected by the route query allowlist.
- Credential leakage in query strings: rejected by the credential-key denylist.
- Optional parameter compatibility: omission remains accepted.

## Residual boundary

The Worker validation is an early resource/input boundary. It does not establish that a requested market series is authorized. Canonical series identity, ticket purpose, origin binding, entitlement, and backend authorization remain backend responsibilities.

No broad catch-all allowlist or client-controlled origin target was introduced.
