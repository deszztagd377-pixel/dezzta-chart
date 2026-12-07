import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import worker from "./worker.mjs";

const ENV = {
  PRODUCTION_ORIGIN_URL: "https://origin.example.com",
  OPERATOR_INCIDENT_TOKEN: "unit-test-operator-token",
  WEBSOCKET_SERVER_OWNER_UID: "unit-test-owner",
};

function request(path, init = {}) {
  return new Request(`https://chart.example.com${path}`, init);
}

test("production ingress rejects unapproved methods and paths", async () => {
  const response = await worker.fetch(request("/private"), ENV);
  assert.equal(response.status, 404);
});

test("production ingress remains private until a separately approved public route exists", () => {
  const manifest = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(manifest.workers_dev, false);
  assert.equal(manifest.preview_urls, false);
  assert.equal(manifest.observability.enabled, false);
  assert.equal(manifest.routes, undefined);
});
