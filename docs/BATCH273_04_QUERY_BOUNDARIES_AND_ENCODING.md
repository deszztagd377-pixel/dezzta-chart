# Batch 273-04 — Query boundary and encoding cases

The Node contract test covers:

- Omitted `seriesKey`: accepted because the parameter remains optional.
- One-character value: accepted.
- Exactly 128 characters: accepted.
- Empty value: rejected.
- 129-character value: rejected.
- Embedded whitespace: rejected.
- Slash: rejected.
- Unicode snowman character: rejected.
- Duplicate `seriesKey` parameters: rejected by the existing duplicate-parameter guard.
- Credential-bearing query parameters: rejected before forwarding.

The validator checks the decoded URLSearchParams value. The allowlist is ASCII-only, so Unicode normalization cannot expand the accepted character set.
