import test from "node:test";
import assert from "node:assert/strict";
import { findProductionAlarmUsage } from "./check-production-no-do-alarms.mjs";

test("production alarm guard permits ordinary ingress code", () => {
  const source = `
    export default { async fetch(request) { return new Response("ok"); } };
    const route = "/ws/market-data";
  `;
  assert.deepEqual(findProductionAlarmUsage(source), []);
});

test("production alarm guard rejects setAlarm and deleteAlarm API calls", () => {
  assert.deepEqual(findProductionAlarmUsage("ctx.storage.setAlarm(Date.now() + 1000);"), [
    "Durable Object storage.setAlarm API reference",
  ]);
  assert.deepEqual(findProductionAlarmUsage("await state.storage.deleteAlarm();"), [
    "Durable Object storage.deleteAlarm API reference",
  ]);
});

test("production alarm guard rejects alarm handlers", () => {
  assert.deepEqual(findProductionAlarmUsage("async alarm(controller, event) { return null; }"), [
    "Durable Object alarm() handler or call",
  ]);
});

test("production alarm guard catches optional-call syntax", () => {
  assert.deepEqual(findProductionAlarmUsage("storage.setAlarm?.(123);"), [
    "Durable Object storage.setAlarm API reference",
  ]);
});

test("production alarm guard rejects aliased and computed API references", () => {
  assert.deepEqual(findProductionAlarmUsage("const schedule = state.storage.setAlarm; schedule(Date.now());"), [
    "Durable Object storage.setAlarm API reference",
  ]);
  assert.deepEqual(findProductionAlarmUsage('state.storage["deleteAlarm"]();'), [
    "Durable Object storage.deleteAlarm API reference",
  ]);
});
