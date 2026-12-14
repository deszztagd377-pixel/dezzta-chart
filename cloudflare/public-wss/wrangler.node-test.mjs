import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const configPath = new URL("./wrangler.jsonc", import.meta.url);
const workerPath = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const config = JSON.parse(readFileSync(configPath, "utf8"));

test("public WSS manifest remains private until the Stage 6 release route is configured", () => {
  assert.equal(config.name, "dezzta-chart-public-wss");
  assert.equal(config.main, "worker.mjs");
  assert.equal(existsSync(workerPath), true);
  assert.equal(config.compatibility_date, "2026-12-01");

  // WSS must not be reachable through workers.dev or preview URLs before Stage 6.
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(config.routes, undefined);

  assert.deepEqual(config.observability, { enabled: false });
  // Workers Free rejects custom CPU limits; omit the limits block entirely.
  assert.equal(config.limits, undefined);

  // Keep the production-origin binding explicit and same-account.
  assert.deepEqual(config.services, [
    {
      binding: "PRODUCTION_ORIGIN",
      service: "dezzta-chart-wss-origin",
    },
  ]);

  assert.equal(config.vars, undefined);
  assert.equal(config.secrets, undefined);
  assert.equal(config.durable_objects, undefined);
  assert.equal(config.kv_namespaces, undefined);
  assert.equal(config.queues, undefined);
});
