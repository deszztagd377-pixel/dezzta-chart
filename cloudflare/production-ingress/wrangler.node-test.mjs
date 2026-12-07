import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const configPath = new URL("./wrangler.jsonc", import.meta.url);
const workerPath = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const config = JSON.parse(readFileSync(configPath, "utf8"));

test("production ingress manifest targets the real proxy Worker", () => {
  assert.equal(config.name, "dezzta-chart-production-ingress");
  assert.equal(config.main, "worker.mjs");
  assert.equal(existsSync(workerPath), true);
  assert.equal(config.compatibility_date, "2026-12-01");
});

test("production ingress keeps workers.dev disabled until an explicit production route is configured", () => {
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(config.routes, undefined);
});

test("production ingress disables billable observability until separately approved", () => {
  assert.deepEqual(config.observability, { enabled: false });
  assert.equal(config.vars, undefined);
  assert.equal(config.secrets, undefined);
  assert.equal(config.durable_objects, undefined);
});
