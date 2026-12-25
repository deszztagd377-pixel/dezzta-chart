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

  assert.equal(config.observability.enabled, true);
  assert.equal(config.observability.redact_query_string, true);
  assert.deepEqual(config.observability.logs, {
    enabled: true, head_sampling_rate: 0.01, invocation_logs: true, persist: false,
  });
  assert.deepEqual(config.observability.traces, {
    enabled: true, head_sampling_rate: 0.01, persist: false,
  });
  // Wrangler custom resource limits require the Standard Usage Model. The
  // Free-plan public ingress must rely on platform defaults, not a fictitious
  // subrequest cap that is unsupported for this billing model.
  assert.equal(config.limits, undefined, "Workers Free must not declare custom resource limits");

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
