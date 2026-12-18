import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const configPath = new URL("./wrangler.jsonc", import.meta.url);
const workerPath = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const config = JSON.parse(readFileSync(configPath, "utf8"));

test("public WSS manifest exposes workers.dev while keeping preview and custom routes disabled", () => {
  assert.equal(config.name, "dezzta-chart-public-wss");
  assert.equal(config.main, "worker.mjs");
  assert.equal(existsSync(workerPath), true);
  assert.equal(config.compatibility_date, "2026-12-01");

  // The public workers.dev ingress is enabled; preview URLs and custom routes remain disabled.
  assert.equal(config.workers_dev, true);
  assert.equal(config.preview_urls, false);
  assert.equal(config.routes, undefined);

  assert.deepEqual(config.observability, { enabled: false });
  assert.deepEqual(config.limits, { subrequests: 1 }, "public ingress must cap the one origin subrequest");
  assert.equal(config.limits.cpu_ms, undefined, "Workers Free CPU remains at its fixed 10 ms limit");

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
