import assert from "node:assert/strict";
import test from "node:test";
import { createFetchMock, convertV4MiniflareOptions, Miniflare } from "miniflare";
import { fileURLToPath } from "node:url";

const ORIGIN = "https://api-origin.example.net";
const EDGE = "https://dezzta-chart-edge.workers.dev";
const BRANCH_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WORKER_PATH = fileURLToPath(new URL("./worker.mjs", import.meta.url));

async function createRuntime() {
  const fetchMock = createFetchMock();
  fetchMock.disableNetConnect();
  const miniflare = new Miniflare({
    ...convertV4MiniflareOptions({
      modules: [{ type: "ESModule", path: WORKER_PATH }],
      rootPath: BRANCH_ROOT,
      bindings: { PRODUCTION_ORIGIN_URL: ORIGIN },
      compatibilityDate: "2026-11-23",
    }),
    fetchMock,
  });
  await miniflare.ready;
  return { miniflare, fetchMock };
}

test("production ingress forwards HTTP health through the real workerd runtime", {
  timeout: 30_000,
}, async () => {
  const { miniflare, fetchMock } = await createRuntime();
  try {
    fetchMock.get(ORIGIN)
      .intercept({ method: "GET", path: "/health" })
      .reply(200, JSON.stringify({ status: "ok", service: "fastapi-origin" }), {
        "content-type": "application/json",
      });

    const response = await miniflare.dispatchFetch(`${EDGE}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      service: "fastapi-origin",
    });
  } finally {
    await miniflare.dispose();
  }
});

test("production ingress preserves ticket authorization and payload while stripping spoofed proxy headers", {
  timeout: 30_000,
}, async () => {
  const { miniflare, fetchMock } = await createRuntime();
  try {
    fetchMock.get(ORIGIN)
      .intercept({
        method: "POST",
        path: "/v1/auth/websocket-ticket?client=android",
        headers: (headers) => {
          assert.equal(headers.authorization, "Bearer firebase-test-token");
          assert.equal(headers["content-type"], "application/json");
          for (const name of [
            "x-forwarded-for",
            "forwarded",
            "x-forwarded-host",
            "x-forwarded-proto",
            "x-real-ip",
          ]) {
            assert.equal(headers[name], undefined, `upstream must not receive spoofed ${name}`);
          }
          return true;
        },
        body: JSON.stringify({ series: "canonical-series-test" }),
      })
      .reply(200, JSON.stringify({ ticket: "opaque-single-use-ticket" }), {
        "content-type": "application/json",
      });

    const response = await miniflare.dispatchFetch(
      `${EDGE}/v1/auth/websocket-ticket?client=android`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer firebase-test-token",
          "Content-Type": "application/json",
          "X-Forwarded-For": "198.51.100.99",
          Forwarded: "for=198.51.100.99",
        },
        body: JSON.stringify({ series: "canonical-series-test" }),
      },
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ticket: "opaque-single-use-ticket",
    });
  } finally {
    await miniflare.dispose();
  }
});

test("production ingress fails closed when upstream is unavailable", {
  timeout: 30_000,
}, async () => {
  const { miniflare } = await createRuntime();
  try {
    const response = await miniflare.dispatchFetch(`${EDGE}/health`);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "origin_unavailable" });
  } finally {
    await miniflare.dispose();
  }
});

test("production ingress route and WebSocket-upgrade policy execute inside workerd", {
  timeout: 30_000,
}, async () => {
  const { miniflare } = await createRuntime();
  try {
    const hiddenRoute = await miniflare.dispatchFetch(`${EDGE}/admin`);
    assert.equal(hiddenRoute.status, 404);
    assert.deepEqual(await hiddenRoute.json(), { error: "route_not_exposed" });

    const wrongMethod = await miniflare.dispatchFetch(`${EDGE}/health`, {
      method: "POST",
    });
    assert.equal(wrongMethod.status, 405);

    const missingUpgrade = await miniflare.dispatchFetch(`${EDGE}/ws/market-data`);
    assert.equal(missingUpgrade.status, 426);
    assert.deepEqual(await missingUpgrade.json(), {
      error: "websocket_upgrade_required",
    });
  } finally {
    await miniflare.dispose();
  }
});
