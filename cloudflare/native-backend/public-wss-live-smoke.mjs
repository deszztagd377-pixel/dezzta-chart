import assert from "node:assert/strict";
import https from "node:https";

const base = new URL(
  process.env.PUBLIC_WSS_BASE_URL ||
    "https://dezzta-chart-public-wss.deszztagd377.workers.dev",
);
assert.equal(base.protocol, "https:");
assert.ok(base.hostname.endsWith(".workers.dev"), "probe must target the deployed workers.dev ingress");
assert.equal(base.username, "");
assert.equal(base.password, "");
assert.equal(base.search, "");
assert.equal(base.hash, "");

function request(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(new URL(path, base), {
      method: "GET",
      headers: { accept: "application/json", ...headers },
      timeout: 12_000,
    }, response => {
      const chunks = [];
      let size = 0;
      response.on("data", chunk => {
        size += chunk.length;
        if (size > 32_768) {
          response.destroy(new Error("public_wss_smoke_response_too_large"));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => {
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
        catch { return reject(new Error("public_wss_smoke_invalid_json")); }
        resolve({ status: response.statusCode, headers: response.headers, body });
      });
    });
    req.on("timeout", () => req.destroy(new Error("public_wss_smoke_timeout")));
    req.on("error", reject);
    req.end();
  });
}

function diagnostic(response) {
  return {
    status: response.status,
    contentType: response.headers["content-type"] || null,
    body: {
      status: response.body?.status ?? null,
      service: response.body?.service ?? null,
      reason: response.body?.reason ?? null,
      error: response.body?.error ?? null,
      spotStatus: response.body?.spot?.status ?? null,
      spotReason: response.body?.spot?.reason ?? null,
    },
  };
}

const health = await request("/health");
console.log(JSON.stringify({ probeStep: "health", ...diagnostic(health) }));
assert.equal(health.status, 200, "public WSS health route must reach the native backend");
assert.equal(health.body.service, "dezzta-chart-native-backend");

const readiness = await request("/ready");
console.log(JSON.stringify({ probeStep: "readiness", ...diagnostic(readiness) }));
assert.equal(readiness.status, 200, "native backend readiness route must be reachable through public WSS ingress");
assert.equal(readiness.body.status, "ready");

const spot = readiness.body.spot || {};
const spotReady = spot.ingestEnabled === true &&
  spot.sourceApproved === true &&
  spot.providerTermsVerified === true &&
  spot.zeroCostBillingVerified === true;
const fakeTicket = Buffer.alloc(32, 0x61).toString("hex");
const handshake = await request("/ws/spot-market-data", {
  connection: "Upgrade",
  upgrade: "websocket",
  "sec-websocket-version": "13",
  "sec-websocket-key": "MDEyMzQ1Njc4OWFiY2RlZg==",
  "sec-websocket-protocol": `dezzta.spot.v1, dezzta.spot-ticket.${fakeTicket}`,
});

console.log(JSON.stringify({ probeStep: "spot_websocket_gate", ...diagnostic(handshake) }));

if (spotReady) {
  assert.equal(handshake.status, 401, "a fake single-use ticket must still be rejected");
  assert.equal(handshake.body.error, "spot_ticket_invalid_expired_or_consumed");
} else {
  assert.equal(handshake.status, 503, "Spot must remain fail-closed while any provider, terms, zero-cost, or global control gate is closed");
  assert.ok(
    ["spot_market_data_disabled_or_zero_cost_gate_missing", "fastapi_websocket_unavailable", "origin_websocket_unavailable"].includes(handshake.body.error),
    "the public boundary must return the stable gate error or a sanitized 503 when the origin body is unavailable",
  );
}

console.log(JSON.stringify({
  probe: "deployed_public_wss_ingress_to_native_backend",
  endpoint: base.origin,
  health: health.status,
  readiness: readiness.status,
  spotGateState: spotReady ? "all_gates_reported_ready" : "blocked_fail_closed",
  websocketRouteStatus: handshake.status,
  websocketRouteError: handshake.body.error,
  websocketUpgradeEstablished: false,
  note: "Live ingress routing and fail-closed probe only; it intentionally does not authenticate a client or claim an RFC 6455 session.",
}, null, 2));
