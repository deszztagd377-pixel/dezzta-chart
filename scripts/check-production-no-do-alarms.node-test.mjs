import test from "node:test";
import assert from "node:assert/strict";
import { findProductionAlarmUsage } from "./check-production-no-do-alarms.mjs";

test("production ingress alarm guard permits ordinary proxy code", () => {
  const source = `
    export default { async fetch(request) { return new Response("ok"); } };
    const route = "/ws/market-data";
  `;
  assert.deepEqual(findProductionAlarmUsage(source), []);
});

test("production ingress alarm guard rejects setAlarm and deleteAlarm references", () => {
  assert.deepEqual(findProductionAlarmUsage("ctx.storage.setAlarm(Date.now() + 1000);"), [
    "Durable Object storage.setAlarm API reference",
  ]);
  assert.deepEqual(findProductionAlarmUsage("await state.storage.deleteAlarm();"), [
    "Durable Object storage.deleteAlarm API reference",
  ]);
  assert.deepEqual(findProductionAlarmUsage('state.storage["setAlarm"]();'), [
    "Durable Object storage.setAlarm API reference",
  ]);
});

test("production ingress alarm guard rejects alarm handlers", () => {
  assert.deepEqual(findProductionAlarmUsage("async alarm(controller, event) { return null; }"), [
    "Durable Object alarm() handler or call",
  ]);
});

test("production ingress alarm guard catches optional-call syntax and aliases", () => {
  assert.deepEqual(findProductionAlarmUsage("storage.setAlarm?.(123);"), [
    "Durable Object storage.setAlarm API reference",
  ]);
  assert.deepEqual(findProductionAlarmUsage("const schedule = state.storage.setAlarm; schedule(Date.now());"), [
    "Durable Object storage.setAlarm API reference",
  ]);
});

test("production ingress alarm guard rejects computed deleteAlarm references", () => {
  assert.deepEqual(findProductionAlarmUsage('state.storage["deleteAlarm"]();'), [
    "Durable Object storage.deleteAlarm API reference",
  ]);
});
