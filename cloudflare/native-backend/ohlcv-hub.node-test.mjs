import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { eventDigestHex } from "./ohlcv-hub.mjs";

test("synchronous OHLCV event digest matches standard SHA-256", () => {
  assert.equal(eventDigestHex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const canonical = JSON.stringify({ bar: { close: "1.25", open: "1.00" }, sequence: 3, type: "market_data.ohlcv.update" });
  assert.equal(eventDigestHex(canonical), createHash("sha256").update(canonical, "utf8").digest("hex"));
});

test("event digest is stable for canonical JSON and changes with any payload field", () => {
  const left = JSON.stringify({ a: 1, b: 2 });
  const right = JSON.stringify({ a: 1, b: 3 });
  assert.equal(eventDigestHex(left), createHash("sha256").update(left).digest("hex"));
  assert.notEqual(eventDigestHex(left), eventDigestHex(right));
});
