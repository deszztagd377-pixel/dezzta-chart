import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const configPath = new URL("./wrangler.jsonc", import.meta.url);
const workerPath = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const config = JSON.parse(readFileSync(configPath, "utf8"));

test("public WSS manifest exposes only the intended workers.dev Worker", () => {
  assert.equal(config.name, "dezzta-chart-public-wss");
  assert.equal(config.main, "worker.mjs");
  assert.equal(existsSync(workerPath), true);
  assert.equal(config.compatibility_date, "2026-12-01");
  assert.equal(config.workers_dev, true);
  assert.equal(config.preview_urls, false);
  assert.equal(config.routes, undefined);
});

test("public WSS uses no additional billable storage or observability products", () => {
  assert.deepEqual(config.observability, { enabled: false });
  assert.equal(config.vars, undefined);
  assert.equal(config.secrets, undefined);
  assert.equal(config.durable_objects, undefined);
  assert.equal(config.kv_namespaces, undefined);
  assert.equal(config.queues, undefined);
});
