import test from "node:test";
import assert from "node:assert/strict";
import { QuoteSubscriptionRegistry } from "./quote-subscription-registry.mjs";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const identity = (canonicalInstrumentId, venue = "forex") => ({
  provider: "biquote",
  dataset: "INDICATIVE",
  venue,
  canonicalInstrumentId,
});

test("one wire subscription is shared by multiple consumers of one canonical instrument", () => {
  const registry = new QuoteSubscriptionRegistry();
  assert.equal(registry.acquire("socket-1", A, "EURUSD", identity(A)).addedSymbol, true);
  assert.equal(registry.acquire("socket-2", A, "EURUSD", identity(A)).addedSymbol, false);
  assert.equal(registry.consumerCount, 2);
  assert.equal(registry.canonicalInstrumentCount, 1);
  assert.equal(registry.rawSymbolCount, 1);
  assert.equal(registry.release("socket-1").removedSymbol, false);
  assert.equal(registry.release("socket-2").removedSymbol, true);
  assert.equal(registry.rawSymbolCount, 0);
});

test("one raw provider symbol can fan out to multiple canonical identities", () => {
  const registry = new QuoteSubscriptionRegistry();
  registry.acquire("socket-a", A, "EURUSD", identity(A));
  const second = registry.acquire("socket-b", B, "EURUSD", identity(B, "forex"));
  assert.equal(second.addedSymbol, false);
  assert.deepEqual(
    registry.identitiesForRawSymbol("EURUSD").map(value => value.canonicalInstrumentId),
    [A, B],
  );
  const released = registry.release("socket-a");
  assert.equal(released.removedSymbol, false);
  assert.deepEqual(released.canonicalIds, [B]);
});

test("releasing the last consumer of a canonical removes only that canonical fanout", () => {
  const registry = new QuoteSubscriptionRegistry();
  registry.acquire("a", A, "EURUSD", identity(A));
  registry.acquire("b", B, "EURUSD", identity(B));
  const result = registry.release("a");
  assert.equal(result.removedSymbol, false);
  assert.deepEqual(result.canonicalIds, [B]);
  assert.deepEqual(registry.identitiesForRawSymbol("EURUSD"), [identity(B)]);
});

test("rejects conflicting mapping changes while a canonical identity is demanded", () => {
  const registry = new QuoteSubscriptionRegistry();
  registry.acquire("a", A, "EURUSD", identity(A));
  assert.throws(
    () => registry.acquire("b", A, "EURUSD.PRO", identity(A)),
    /conflicting active provider mapping/,
  );
  assert.throws(
    () => registry.acquire("b", A, "EURUSD", identity(A, "crypto")),
    /conflicting active provider mapping/,
  );
  assert.equal(registry.consumerCount, 1);
  assert.equal(registry.canonicalInstrumentCount, 1);
  assert.equal(registry.rawSymbolCount, 1);
  assert.deepEqual(registry.snapshot(), [
    { consumerId: "a", canonicalId: A, rawSymbol: "EURUSD" },
  ]);
});

test("rejects a raw provider symbol that would cross venue boundaries without partial mutation", () => {
  const registry = new QuoteSubscriptionRegistry();
  registry.acquire("a", A, "EURUSD", identity(A, "forex"));
  const before = registry.snapshot();

  assert.throws(
    () => registry.acquire("b", B, "EURUSD", identity(B, "crypto")),
    /ambiguous across venues/,
  );

  assert.equal(registry.consumerCount, 1);
  assert.equal(registry.canonicalInstrumentCount, 1);
  assert.equal(registry.rawSymbolCount, 1);
  assert.deepEqual(registry.snapshot(), before);
  assert.deepEqual(
    registry.identitiesForRawSymbol("EURUSD").map(value => value.canonicalInstrumentId),
    [A],
  );
  assert.equal(registry.hasRawSymbol("EURUSD"), true);
});

test("consumer tokens are idempotent only for the same identity", () => {
  const registry = new QuoteSubscriptionRegistry();
  registry.acquire("a", A, "EURUSD", identity(A));
  assert.equal(registry.acquire("a", A, "EURUSD", identity(A)).consumerCount, 1);
  assert.throws(() => registry.acquire("a", A, "EURUSD", identity(A, "crypto")), /already bound/);
  assert.throws(() => registry.acquire("a", B, "GBPUSD", identity(B)), /already bound/);
});

test("restore rebuilds indexes and rejects inconsistent persisted demand", () => {
  const registry = new QuoteSubscriptionRegistry();
  const restored = registry.restore([
    { consumerId: "a", canonicalId: A, rawSymbol: "EURUSD", identity: identity(A) },
    { consumerId: "b", canonicalId: B, rawSymbol: "GBPUSD", identity: identity(B) },
  ]);
  assert.equal(restored.length, 2);
  assert.equal(registry.rawSymbolCount, 2);
  assert.equal(registry.hasRawSymbol("EURUSD"), true);
  assert.throws(() => registry.restore([
    { consumerId: "a", canonicalId: A, rawSymbol: "EURUSD", identity: identity(A) },
    { consumerId: "a", canonicalId: B, rawSymbol: "GBPUSD", identity: identity(B) },
  ]), /already bound/);
  assert.equal(registry.consumerCount, 2, "failed restore must not replace the previous registry state");
});

test("unknown consumer release is a no-op and unknown symbols have no fanout", () => {
  const registry = new QuoteSubscriptionRegistry();
  assert.deepEqual(registry.release("missing"), {
    released: false, removedSymbol: false, rawSymbol: null, canonicalIds: [],
  });
  assert.deepEqual(registry.identitiesForRawSymbol("UNKNOWN"), []);
});
