import assert from "node:assert/strict";
import https from "node:https";
import { randomBytes } from "node:crypto";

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

function requestOwnerShutdownProbe() {
  const payload = Buffer.from("{}");
  return new Promise((resolve, reject) => {
    const req = https.request(new URL("/v1/owner/market-feeds/off", base), {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "content-length": payload.length,
      },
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
    req.end(payload);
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
      spotIngestEnabled: response.body?.spot?.ingestEnabled ?? null,
      spotSourceApproved: response.body?.spot?.sourceApproved ?? null,
      spotProviderTermsVerified: response.body?.spot?.providerTermsVerified ?? null,
      spotZeroCostBillingVerified: response.body?.spot?.zeroCostBillingVerified ?? null,
      ctraderStatus: response.body?.ctrader?.status ?? null,
      ctraderReason: response.body?.ctrader?.reason ?? null,
      ctraderBindingConfigured: response.body?.ctrader?.bindingConfigured ?? null,
      ctraderEnabled: response.body?.ctrader?.enabled ?? null,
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

const shutdownRoute = await requestOwnerShutdownProbe();
console.log(JSON.stringify({ probeStep: "owner_global_off_route", ...diagnostic(shutdownRoute) }));
assert.equal(shutdownRoute.status, 401, "public ingress must expose the authenticated global OFF route without executing it unauthenticated");

const spot = readiness.body.spot || {};
assert.equal(spot.sourceApproved, true, "Binance public Spot source approval must be present in production");
assert.equal(spot.providerTermsVerified, true, "Binance public Spot provider terms gate must be present in production");
assert.equal(spot.zeroCostBillingVerified, true, "Binance public Spot zero-cost provider gate must be present in production");
assert.equal(spot.ingestEnabled, false, "global Spot feed must remain OFF until an explicit owner ON action");
const spotReady = spot.ingestEnabled === true &&
  spot.sourceApproved === true &&
  spot.providerTermsVerified === true &&
  spot.zeroCostBillingVerified === true;
const ctrader = readiness.body.ctrader || {};
const ctraderReady = ctrader.ready === true &&
  ctrader.credentialsConfigured === true &&
  ctrader.sourceApproved === true &&
  ctrader.providerTermsVerified === true &&
  ctrader.zeroCostBillingVerified === true &&
  ctrader.symbolsConfigured === true;
const ctraderEnabled = ctrader.enabled === true;
const fakeTicket = Buffer.alloc(32, 0x61).toString("hex");
const handshake = await request("/ws/spot-market-data", {
  connection: "Upgrade",
  upgrade: "websocket",
  "sec-websocket-version": "13",
  "sec-websocket-key": randomBytes(16).toString("base64"),
  "sec-websocket-protocol": `dezzta.spot.v1, dezzta.spot-ticket.${fakeTicket}`,
});

console.log(JSON.stringify({ probeStep: "spot_websocket_gate", ...diagnostic(handshake) }));

if (spotReady) {
  assert.equal(handshake.status, 401, "a fake single-use ticket must still be rejected");
  assert.equal(handshake.body.error, "spot_ticket_invalid_expired_or_consumed");
} else {
  assert.equal(handshake.status, 503, "Spot must remain fail-closed while any provider, terms, zero-cost, or global control gate is closed");
  assert.equal(handshake.body.error, "spot_market_data_disabled_or_zero_cost_gate_missing");
}

const ctraderHandshake = await request("/ws/ctrader-market-data", {
  connection: "Upgrade",
  upgrade: "websocket",
  "sec-websocket-version": "13",
  "sec-websocket-key": randomBytes(16).toString("base64"),
  "sec-websocket-protocol": `dezzta.ctrader.v1, dezzta.ctrader-ticket.${fakeTicket}`,
});
console.log(JSON.stringify({ probeStep: "ctrader_websocket_gate", ...diagnostic(ctraderHandshake) }));
if (ctrader.bindingConfigured !== true) {
  assert.equal(ctraderHandshake.status, 503, "cTrader must remain fail-closed when its Durable Object binding is unavailable");
  assert.equal(ctraderHandshake.body.error, "ctrader_data_plane_unavailable");
} else if (!ctraderReady) {
  assert.equal(ctraderHandshake.status, 503, "cTrader must remain fail-closed until its live credentials, provider terms and zero-cost gates are verified");
  assert.equal(ctraderHandshake.body.error, "ctrader_feed_not_configured");
} else if (!ctraderEnabled) {
  assert.equal(ctraderHandshake.status, 503, "cTrader must remain OFF until explicit owner ON");
  assert.equal(ctraderHandshake.body.error, "ctrader_market_data_disabled");
} else {
  assert.equal(ctraderHandshake.status, 401, "a fake single-use cTrader ticket must still be rejected");
  assert.equal(ctraderHandshake.body.error, "ctrader_ticket_invalid_expired_or_consumed");
}

console.log(JSON.stringify({
  probe: "deployed_public_wss_ingress_to_native_backend",
  endpoint: base.origin,
  health: health.status,
  readiness: readiness.status,
  spotGateState: spotReady ? "all_gates_reported_ready" : "blocked_fail_closed",
  spotRouteStatus: handshake.status,
  spotRouteError: handshake.body.error,
  ctraderGateState: ctraderReady && ctraderEnabled ? "enabled" : "blocked_fail_closed",
  ctraderRouteStatus: ctraderHandshake.status,
  ctraderRouteError: ctraderHandshake.body.error,
  websocketUpgradeEstablished: false,
  note: "Live ingress routing and fail-closed probes only; this script does not authenticate a client or claim an RFC 6455 market-data session.",
}, null, 2));
