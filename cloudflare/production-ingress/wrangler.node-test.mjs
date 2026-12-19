import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const configPath = new URL("./wrangler.jsonc", import.meta.url);
const workerPath = fileURLToPath(new URL("./worker.mjs", import.meta.url));
const config = JSON.parse(readFileSync(configPath, "utf8"));
const originConfig = JSON.parse(readFileSync(new URL("../origin/wrangler.jsonc", import.meta.url), "utf8"));

test("production ingress manifest targets the real proxy Worker and stays Workers Free compatible", () => {
  assert.equal(originConfig.limits, undefined);
  assert.equal(config.name, "dezzta-chart-public-wss");
  assert.equal(config.main, "worker.mjs");
  assert.equal(existsSync(workerPath), true);
  assert.equal(config.compatibility_date, "2026-12-01");
  // Custom limits are supported only by the Standard Usage Model. Keep the
  // Free-plan ingress manifest on platform defaults; do not imply a local
  // subrequest cap that Cloudflare will reject or silently not enforce.
  assert.equal(config.limits, undefined, "Workers Free must not declare custom resource limits");
  assert.deepEqual(config.services, [
    { binding: "PRODUCTION_ORIGIN", service: "dezzta-chart-wss-origin" },
  ]);
});

test("production ingress exposes workers.dev and keeps preview URLs disabled", () => {
  assert.equal(config.workers_dev, true);
  assert.equal(config.preview_urls, false);
  assert.equal(config.routes, undefined);
});

test("production ingress disables billable observability until separately approved", () => {
  assert.deepEqual(config.observability, { enabled: false });
  assert.equal(config.vars, undefined);
  assert.equal(config.secrets, undefined);
  assert.equal(config.durable_objects, undefined);
});


test("production ingress Service Binding points at the configured origin Worker", () => {
  const originBinding = config.services?.find(item => item.binding === "PRODUCTION_ORIGIN");
  assert.ok(originBinding, "PRODUCTION_ORIGIN Service Binding must be declared");
  assert.equal(originBinding.service, originConfig.name);
});
