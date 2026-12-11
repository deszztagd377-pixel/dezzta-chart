import test from "node:test";
import assert from "node:assert/strict";
import { parseBiquoteTick, parseSignalRFrames } from "./quote-hub.mjs";

test("SignalR parser preserves record-separated frames", () => {
  const frames = parseSignalRFrames('{"type":3,"invocationId":"1"}\\u001e{"type":7}\\u001e');
  assert.deepEqual(frames, [
    { type: 3, invocationId: "1" },
    { type: 7 },
  ]);
});

test("SignalR parser rejects malformed and non-object frames", () => {
  assert.throws(() => parseSignalRFrames("{"), SyntaxError);
  assert.throws(() => parseSignalRFrames('"text"\\u001e'), /JSON object/);
  assert.throws(() => parseSignalRFrames(new Uint8Array()), /text/);
});

test("BIQUOTE tick parser validates real bid ask and UTC provider timestamp", () => {
  assert.deepEqual(parseBiquoteTick({
    symbol: "EURUSD",
    bid: 1.08,
    ask: 1.0801,
    timestamp: "2026-12-11T12:00:00Z",
  }), {
    symbol: "EURUSD",
    bid: "1.08",
    ask: "1.0801",
    mid: "1.08005",
    providerTimestampSeconds: Date.parse("2026-12-11T12:00:00Z") / 1000,
  });
});

test("BIQUOTE tick parser rejects crossed, zero, non-finite, and non-UTC data", () => {
  const valid = {
    symbol: "EURUSD",
    bid: 1.08,
    ask: 1.0801,
    timestamp: "2026-12-11T12:00:00Z",
  };
  assert.throws(() => parseBiquoteTick({ ...valid, bid: 1.081 }), /failed validation/);
  assert.throws(() => parseBiquoteTick({ ...valid, bid: 0 }), /failed validation/);
  assert.throws(() => parseBiquoteTick({ ...valid, ask: Infinity }), /failed validation/);
  assert.throws(() => parseBiquoteTick({ ...valid, timestamp: "2026-12-11T12:00:00+07:00" }), /failed validation/);
  assert.throws(() => parseBiquoteTick({ ...valid, timestamp: "not-a-time" }), /failed validation/);
});
