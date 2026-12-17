# Batch 269.07 — Real Redis Lua Snapshot Fixture

Date: 8 December 2026
Source HEAD: d6df8fa57c2e6242d690296e435bf75e0e7fef36

## Fixture
A dedicated integration test uses the CI Redis service and unique test keys sharing the {guard-ws} cluster hash tag. It writes control state, evaluates the snapshot script with an empty registry, inserts a replica record, and evaluates the script again.

## Assertions
- The control array contains the expected enabled/revision/timestamp values.
- The empty registry is encoded as an empty object.
- The populated registry retains the encoded replica record.
- Test keys are deleted in the finally block and the Redis client is closed.

## Result
The real Redis Lua integration test passed in exact-head workflow #48055512858. This validates the Lua serialization behavior against Redis, not a production Redis host, TLS topology, or production ACL policy.
