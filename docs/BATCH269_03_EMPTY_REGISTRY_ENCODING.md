# Batch 269.03 — Empty Replica Registry Encoding

Date: 8 December 2026
Source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36

## Edge case
Redis HGETALL returns an empty Lua table when no replica has registered. Lua cjson may encode an empty table as a JSON object rather than an array. A parser that assumes an array can reject a valid empty registry.

## Implementation
The snapshot script now builds an explicit Lua map keyed by instance ID. An empty registry is therefore represented as an empty JSON object. The Python parser requires a dictionary and validates every key/value pair.

## Tests
- Fake Redis snapshot with an empty registry.
- Fake Redis snapshot with one acknowledged replica.
- Real Redis Lua integration with an empty hash and then a populated hash.
- Owner lifecycle fixture exercises the atomic snapshot path.

## Safety interpretation
An empty registry is not treated as successful global OFF. The API returns provider_stop_pending with no_registered_instances, preserving fail-closed semantics.
