# Batch 269.04 — Canonical Control Metadata Validation

Date: 8 December 2026
Source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36

## Validation contract
The atomic snapshot parser accepts:
- enabled only as the exact strings 0 or 1;
- revision only as an ASCII decimal string in canonical form;
- updated_at_ms only as an ASCII decimal string in canonical form.

Values such as JSON false, booleans, floats, negative numbers, non-ASCII digits, and leading-zero integer encodings are rejected.

## Reason
Redis stores the control metadata as strings. Accepting JSON booleans or floats through Python integer coercion could convert malformed state into apparently valid metadata.

## Evidence
The noncanonical-revision regression test initially exposed that the strict validation had been applied to the legacy state reader rather than the new snapshot reader. The validation was moved to the snapshot method itself. Exact-head CI then passed the regression test and the complete backend suite.
