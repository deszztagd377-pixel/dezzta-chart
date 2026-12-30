import assert from "node:assert/strict";
import https from "node:https";
import { appendFile } from "node:fs/promises";
import { isValidBinanceSpotKline, isValidCtraderDepthMessage } from "./public-wss-live-validators.mjs";
import { randomBytes } from "node:crypto";
import { shouldAssertAllFeedsRemainOff, shouldDeferGlobalOffCleanup } from "./public-wss-smoke-policy.mjs";
import { providerGateState } from "./public-wss-provider-state.mjs";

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

const requireSpotLiveValue = process.env.REQUIRE_AUTHENTICATED_SPOT_LIVE;
assert.ok(
  requireSpotLiveValue === undefined || requireSpotLiveValue === "" ||
    requireSpotLiveValue === "true" || requireSpotLiveValue === "false",
  "REQUIRE_AUTHENTICATED_SPOT_LIVE must be a boolean string",
);
const requireAuthenticatedSpotLive = requireSpotLiveValue === "true";
const requireCtraderLiveValue = process.env.REQUIRE_AUTHENTICATED_CTRADER_LIVE;
assert.ok(
  requireCtraderLiveValue === undefined || requireCtraderLiveValue === "" ||
    requireCtraderLiveValue === "true" || requireCtraderLiveValue === "false",
  "REQUIRE_AUTHENTICATED_CTRADER_LIVE must be a boolean string",
);
const requireAuthenticatedCtraderLive = requireCtraderLiveValue === "true";
const requireGlobalOffValue = process.env.REQUIRE_AUTHENTICATED_GLOBAL_OFF;
assert.ok(
  requireGlobalOffValue === undefined || requireGlobalOffValue === "" ||
    requireGlobalOffValue === "true" || requireGlobalOffValue === "false",
  "REQUIRE_AUTHENTICATED_GLOBAL_OFF must be a boolean string",
);
const requireAuthenticatedGlobalOff = requireGlobalOffValue === "true";
const deferGlobalOffCleanupValue = process.env.DEFER_GLOBAL_OFF_CLEANUP;
assert.ok(
  deferGlobalOffCleanupValue === undefined || deferGlobalOffCleanupValue === "" ||
    deferGlobalOffCleanupValue === "true" || deferGlobalOffCleanupValue === "false",
  "DEFER_GLOBAL_OFF_CLEANUP must be a boolean string",
);
const deferGlobalOffCleanup = deferGlobalOffCleanupValue === "true";
const expectedDeferredCleanup = shouldDeferGlobalOffCleanup({
  requireGlobalOff: requireAuthenticatedGlobalOff,
  requireSpotLive: requireAuthenticatedSpotLive,
  requireCtraderLive: requireAuthenticatedCtraderLive,
});
assert.equal(
  deferGlobalOffCleanup,
  expectedDeferredCleanup,
  "deferred cleanup is valid only for a combined authenticated Spot+cTrader live run with final Global OFF",
);
if (deferGlobalOffCleanup) {
  assert.equal(
    requireAuthenticatedGlobalOff,
    true,
    "deferred provider cleanup is permitted only when the same run performs authenticated Global OFF closeout",
  );
}
const globalOffSmokeToken = process.env.GLOBAL_OFF_SMOKE_ID_TOKEN || "";
const ctraderSmokeInputs = [
  process.env.CTRADER_SMOKE_ID_TOKEN,
  process.env.CTRADER_SMOKE_SYMBOL,
];
const spotSmokeInputs = [
  process.env.SPOT_SMOKE_ID_TOKEN,
  process.env.SPOT_SMOKE_SYMBOL,
  process.env.SPOT_SMOKE_CANONICAL_ID,
];
if (requireAuthenticatedSpotLive) {
  assert.ok(
    spotSmokeInputs.every(value => typeof value === "string" && value.trim()),
    "strict production smoke requires SPOT_SMOKE_ID_TOKEN, SPOT_SMOKE_SYMBOL and SPOT_SMOKE_CANONICAL_ID",
  );
  assert.equal(
    process.env.SPOT_SMOKE_EXPECT_ENABLED,
    "true",
    "strict production smoke requires an intentional owner ON action before the probe",
  );
}
if (requireAuthenticatedCtraderLive) {
  assert.ok(
    ctraderSmokeInputs.every(value => typeof value === "string" && value.trim()),
    "strict production cTrader smoke requires CTRADER_SMOKE_ID_TOKEN and CTRADER_SMOKE_SYMBOL",
  );
  assert.equal(
    process.env.CTRADER_SMOKE_EXPECT_ENABLED,
    "true",
    "strict cTrader smoke requires an intentional owner ON action before the probe",
  );
}
if (requireAuthenticatedGlobalOff) {
  assert.equal(
    requireAuthenticatedSpotLive || requireAuthenticatedCtraderLive,
    true,
    "strict production Global OFF closeout requires at least one authenticated provider live proof",
  );

  assert.ok(
    globalOffSmokeToken.trim(),
    "strict production Global OFF smoke requires GLOBAL_OFF_SMOKE_ID_TOKEN",
  );
  if (deferGlobalOffCleanup) {
    assert.equal(
      requireAuthenticatedSpotLive && requireAuthenticatedCtraderLive,
      true,
      "deferred cleanup requires both authenticated provider live proofs before the final Global OFF operation",
    );
  }
}

function request(path, headers = {}, method = "GET", body = null) {
  const payload = body === null ? null : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = https.request(new URL(path, base), {
      method,
      headers: {
        accept: "application/json",
        ...(payload ? { "content-type": "application/json", "content-length": payload.length } : {}),
        ...headers,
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
    req.end(payload ?? undefined);
  });
}

function requestOwnerShutdownProbe(idToken = "") {
  const payload = Buffer.from("{}");
  return new Promise((resolve, reject) => {
    const req = https.request(new URL("/v1/owner/market-feeds/off", base), {
      method: "POST",
      headers: {
        accept: "application/json",
        ...(idToken ? { authorization: `Bearer ${idToken}` } : {}),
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

async function connectAuthorizedSpotFeed(ticket, symbol) {
  const Socket = globalThis.WebSocket;
  assert.equal(typeof Socket, "function", "Node.js 22 WebSocket support is required for the authenticated live probe");
  const endpoint = new URL("/ws/spot-market-data", base);
  endpoint.protocol = "wss:";
  return new Promise((resolve, reject) => {
    let settled = false;
    let opened = false;
    let snapshot = null;
    let previousLiveKline = null;
    const socket = new Socket(endpoint, ["dezzta.spot.v1", "dezzta.spot-ticket." + ticket]);
    const timeout = setTimeout(() => finish(new Error("authenticated_spot_kline_update_timeout")), 45_000);
    function finish(error, proof) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { socket.close(1000, "production-kline-e2e-complete"); } catch {}
      if (error) reject(error); else resolve(proof);
    }
    function validKline(event) {
      return isValidBinanceSpotKline(event, symbol);
    }
    socket.addEventListener("open", () => { opened = true; });
    socket.addEventListener("message", messageEvent => {
      let message;
      try { message = JSON.parse(String(messageEvent.data)); }
      catch { return finish(new Error("authenticated_spot_wss_invalid_json")); }
      if (message && message.type === "market_data_snapshot") {
        if (message.provider !== "binance_spot" || message.dataset !== "SPOT" ||
            message.marketType !== "spot" || message.symbol !== symbol || message.interval !== "1m" ||
            !Array.isArray(message.events) || message.events.length < 1 || !message.events.every(validKline)) {
          return finish(new Error("authenticated_spot_initial_candle_snapshot_invalid"));
        }
        for (let i = 1; i < message.events.length; i += 1) {
          if (message.events[i].openTimeMs <= message.events[i - 1].openTimeMs) {
            return finish(new Error("authenticated_spot_initial_candle_snapshot_not_chronological"));
          }
        }
        const latest = message.events[message.events.length - 1];
        snapshot = { candleCount: message.events.length, latestOpenTimeMs: latest.openTimeMs, latestClose: latest.close };
        return;
      }
      if (!message || message.provider !== "binance_spot" || message.symbol !== symbol || message.type !== "market_data") return;
      if (message.dataset !== "SPOT" || message.marketType !== "spot" || !validKline(message.event)) {
        return finish(new Error("authenticated_spot_live_kline_envelope_invalid"));
      }
      if (!snapshot) return finish(new Error("authenticated_spot_live_kline_arrived_before_snapshot"));
      const event = message.event;
      const eventAgeMs = Date.now() - event.receivedAtMs;
      if (eventAgeMs < -5000 || eventAgeMs > 15000 || event.openTimeMs < snapshot.latestOpenTimeMs) return;
      if (!previousLiveKline || previousLiveKline.openTimeMs !== event.openTimeMs) {
        previousLiveKline = event;
        return;
      }
      if (event.eventTimeMs <= previousLiveKline.eventTimeMs ||
          event.receivedAtMs <= previousLiveKline.receivedAtMs) return;
      const changedFields = ["high", "low", "close", "baseVolume", "tradeCount"]
        .filter(key => String(event[key]) !== String(previousLiveKline[key]));
      previousLiveKline = event;
      if (changedFields.length === 0) return;
      finish(null, {
        upgradeStatus: opened ? 101 : null,
        provider: message.provider,
        symbol: message.symbol,
        eventType: event.type,
        interval: event.interval,
        snapshotCandleCount: snapshot.candleCount,
        snapshotLatestOpenTimeMs: snapshot.latestOpenTimeMs,
        liveCandleOpenTimeMs: event.openTimeMs,
        liveEventTimeMs: event.eventTimeMs,
        changedFields,
        eventAgeMs,
        candleValuesChanged: true
      });
    });
    socket.addEventListener("error", () => finish(new Error("authenticated_spot_wss_connection_error")));
    socket.addEventListener("close", event => {
      if (!settled) finish(new Error("authenticated_spot_wss_closed_before_candle_update_" + event.code));
    });
  });
}
async function connectAuthorizedCtraderFeed(ticket, symbol, { requireDepth = false } = {}) {
  const Socket = globalThis.WebSocket;
  assert.equal(typeof Socket, "function", "Node.js 22 WebSocket support is required for the authenticated cTrader live probe");
  const endpoint = new URL("/ws/ctrader-market-data", base);
  endpoint.protocol = "wss:";

  return new Promise((resolve, reject) => {
    let settled = false;
    let opened = false;
    const socket = new Socket(endpoint, [
      "dezzta.ctrader.v1",
      `dezzta.ctrader-ticket.${ticket}`,
    ]);
    const timeout = setTimeout(() => finish(new Error("authenticated_ctrader_wss_live_event_timeout")), 30_000);

    function finish(error, proof) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try { socket.close(1000, "production-smoke-complete"); } catch {}
      if (error) reject(error);
      else resolve(proof);
    }

    socket.addEventListener("open", () => { opened = true; });
    socket.addEventListener("message", messageEvent => {
      let message;
      try { message = JSON.parse(String(messageEvent.data)); }
      catch { return finish(new Error("authenticated_ctrader_wss_invalid_json")); }
      // Ignore the initial "subscribed" acknowledgement and status frames;
      // only a real cTrader Spot/Depth payload can satisfy this probe.
      if (message?.provider !== "ctrader_open_api" || message.symbol !== symbol ||
          message.type !== "market_data") return;
      if (!["SPOT", "DEPTH"].includes(message.dataset) ||
          message.marketType !== "broker-cfd" ||
          !message.event || typeof message.event !== "object" || Array.isArray(message.event)) {
        return finish(new Error("authenticated_ctrader_wss_invalid_market_data_envelope"));
      }
      const event = message.event;
      if (event.provider !== "ctrader_open_api" || event.symbol !== symbol ||
          !(requireDepth ? event.type === "depth_delta" : ["spot_quote", "depth_delta"].includes(event.type)) ||
          !Number.isSafeInteger(event.receivedAtMs) ||
          message.sequenceAvailable !== false) {
        return finish(new Error("authenticated_ctrader_wss_invalid_live_event_identity"));
      }
      const eventAgeMs = Date.now() - event.receivedAtMs;
      if (eventAgeMs < -5_000 || eventAgeMs > 15_000) return;
      if (event.type === "depth_delta" &&
          !isValidCtraderDepthMessage(message, symbol, Date.now())) {
        return finish(new Error("ctrader_depth_delta_integrity_invalid"));
      }
      finish(null, {
        upgradeStatus: opened ? 101 : null,
        provider: message.provider,
        symbol: message.symbol,
        eventType: event.type,
        dataset: message.dataset,
        eventAgeMs,
        sequenceAvailable: false,
      });
    });
    socket.addEventListener("error", () => finish(new Error("authenticated_ctrader_wss_connection_error")));
    socket.addEventListener("close", event => {
      if (!settled) finish(new Error(`authenticated_ctrader_wss_closed_before_live_event_${event.code}`));
    });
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
      websocketServerEnabled: response.body?.websocketServerEnabled ?? null,
      ohlcvServerEnabled: response.body?.ohlcv?.serverEnabled ?? null,
      ctraderReady: response.body?.ctrader?.ready ?? null,
      ctraderCredentialsConfigured: response.body?.ctrader?.credentialsConfigured ?? null,
      ctraderSourceApproved: response.body?.ctrader?.sourceApproved ?? null,
      ctraderProviderTermsVerified: response.body?.ctrader?.providerTermsVerified ?? null,
      ctraderZeroCostBillingVerified: response.body?.ctrader?.zeroCostBillingVerified ?? null,
      ctraderSymbolsConfigured: response.body?.ctrader?.symbolsConfigured ?? null,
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
assert.equal(
  typeof readiness.body.websocketServerEnabled,
  "boolean",
  "production readiness must expose the persisted global WebSocket control state as a boolean",
);
assert.equal(
  typeof readiness.body.ohlcv?.serverEnabled,
  "boolean",
  "production readiness must expose the persisted OHLCV control state as a boolean",
);

const shutdownRoute = await requestOwnerShutdownProbe();
console.log(JSON.stringify({ probeStep: "owner_global_off_route", ...diagnostic(shutdownRoute) }));
assert.equal(shutdownRoute.status, 401, "public ingress must expose the authenticated global OFF route without executing it unauthenticated");

const spot = readiness.body.spot || {};
assert.equal(spot.sourceApproved, true, "Binance public Spot source approval must be present in production");
assert.equal(spot.providerTermsVerified, true, "Binance public Spot provider terms gate must be present in production");
assert.equal(spot.zeroCostBillingVerified, true, "Binance public Spot zero-cost provider gate must be present in production");
// Provider master controls are availability gates for per-account opt-in, not
// account subscriptions. Global WebSocket OFF remains the server-wide stop.
const expectSpotAccountFeedOn = process.env.SPOT_SMOKE_EXPECT_ENABLED === "true";
const spotConfiguredReady = spot.sourceApproved === true &&
  spot.providerTermsVerified === true &&
  spot.zeroCostBillingVerified === true;
const spotProviderEnabled = spot.ingestEnabled === true;
const spotReady = spotConfiguredReady && spotProviderEnabled;
if (requireAuthenticatedSpotLive) {
  assert.equal(expectSpotAccountFeedOn, true,
    "authenticated Spot smoke requires a deliberate account-scoped ON action");
  assert.equal(spotProviderEnabled, true,
    "Binance provider availability must be enabled before an account-scoped live probe");
} else {
  assert.equal(expectSpotAccountFeedOn, false,
    "SPOT_SMOKE_EXPECT_ENABLED=true requires an authenticated live probe selection");
}
const ctrader = readiness.body.ctrader || {};
const ctraderReady = ctrader.ready === true &&
  ctrader.credentialsConfigured === true &&
  ctrader.sourceApproved === true &&
  ctrader.providerTermsVerified === true &&
  ctrader.zeroCostBillingVerified === true &&
  ctrader.symbolsConfigured === true;
const ctraderProviderEnabled = ctrader.enabled === true;
const expectCtraderAccountFeedOn = process.env.CTRADER_SMOKE_EXPECT_ENABLED === "true";
if (requireAuthenticatedCtraderLive) {
  assert.equal(expectCtraderAccountFeedOn, true,
    "authenticated cTrader smoke requires a deliberate account-scoped ON action");
  assert.equal(ctraderProviderEnabled, true,
    "cTrader provider availability must be enabled before an account-scoped depth probe");
} else {
  assert.equal(expectCtraderAccountFeedOn, false,
    "CTRADER_SMOKE_EXPECT_ENABLED=true requires an authenticated live probe selection");
}
if (shouldAssertAllFeedsRemainOff({
  requireGlobalOff: requireAuthenticatedGlobalOff,
  hasSpotSmokeInputs: spotSmokeInputs.some(Boolean),
  hasCtraderSmokeInputs: ctraderSmokeInputs.some(Boolean),
})) {
  assert.equal(readiness.body.websocketServerEnabled, false,
    "unauthenticated production readiness smoke must prove the global WebSocket server remains OFF");
  assert.equal(readiness.body.ohlcv?.serverEnabled, false,
    "unauthenticated production readiness smoke must prove OHLCV remains OFF");
  assert.equal(typeof spot.ingestEnabled, "boolean",
    "readiness must expose the provider availability gate separately from account feed state");
  assert.equal(typeof ctrader.enabled, "boolean",
    "readiness must expose the cTrader provider availability gate separately from account feed state");
}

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

let authorizedSpotProof = null;
let authorizedCtraderProof = null;
// By default, each provider smoke is followed by Global OFF in its finally
// block. A strict combined production run may defer that cleanup until both
// provider proofs have been observed; the final authenticated Global OFF below
// must then confirm every upstream shutdown and persisted disabled state.
if (spotSmokeInputs.some(Boolean) && ctraderSmokeInputs.some(Boolean)) {
  assert.equal(
    deferGlobalOffCleanup,
    true,
    "combined Binance and cTrader live probes require deferred cleanup and a final authenticated Global OFF proof",
  );
}
if (spotSmokeInputs.some(Boolean)) {
  assert.ok(spotSmokeInputs.every(value => typeof value === "string" && value.trim()),
    "SPOT_SMOKE_ID_TOKEN, SPOT_SMOKE_SYMBOL and SPOT_SMOKE_CANONICAL_ID must be configured together");
  assert.equal(expectSpotAccountFeedOn, true,
    "owner credentials alone must never activate a production feed; set SPOT_SMOKE_EXPECT_ENABLED=true only after an intentional owner ON action");
  assert.equal(spotReady, true, "authenticated live Spot probe requires an intentionally enabled production Spot gate");
} else {
  assert.equal(expectSpotAccountFeedOn, false,
    "SPOT_SMOKE_EXPECT_ENABLED=true requires all three owner-authorized smoke inputs");
}
if (spotSmokeInputs.some(Boolean)) {
  const symbol = process.env.SPOT_SMOKE_SYMBOL.trim();
  assert.match(symbol, /^[A-Z0-9]{5,24}$/);
  try {
    const ticketResponse = await request("/v1/auth/spot-websocket-ticket", {
      authorization: `Bearer ${process.env.SPOT_SMOKE_ID_TOKEN}`,
    }, "POST", {
      symbol,
      canonicalInstrumentId: process.env.SPOT_SMOKE_CANONICAL_ID.trim(),
    });
    console.log(JSON.stringify({
      probeStep: "authenticated_spot_ticket",
      status: ticketResponse.status,
      ticketIssued: ticketResponse.status === 200 && typeof ticketResponse.body?.ticket === "string",
    }));
    assert.equal(ticketResponse.status, 200, "owner-authorized Spot ticket issuance must succeed");
    assert.equal(ticketResponse.body?.purpose, "binance-spot-market-data");
    assert.match(ticketResponse.body.ticket, /^[a-f0-9]{64}$/);
    authorizedSpotProof = await connectAuthorizedSpotFeed(ticketResponse.body.ticket, symbol);
    assert.equal(authorizedSpotProof.upgradeStatus, 101);
    console.log(JSON.stringify({ probeStep: "authenticated_spot_live_wss", ...authorizedSpotProof }));
  } finally {
    if (!deferGlobalOffCleanup) {
      // Keep the default standalone smoke fail-safe: shut down all feeds even
      // when ticket issuance or the authenticated handshake fails.
      const shutdown = await request("/v1/owner/market-feeds/off", {
        authorization: `Bearer ${process.env.SPOT_SMOKE_ID_TOKEN}`,
      }, "POST", {});
      console.log(JSON.stringify({
        probeStep: "owner_global_off_after_authenticated_smoke",
        status: shutdown.status,
        confirmed: shutdown.body?.confirmed === true,
        providers: shutdown.body?.providers ?? null,
      }));
      assert.equal(shutdown.status, 200, "owner global OFF must succeed after authenticated smoke");
      assert.equal(shutdown.body?.confirmed, true, "all provider upstream shutdowns must be confirmed after smoke");
    }
  }
} else {
  console.log(JSON.stringify({
    probeStep: "authenticated_spot_live_wss",
    status: "not_attempted",
    reason: "owner_authorized_smoke_environment_not_configured",
  }));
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
} else if (!ctraderProviderEnabled) {
  assert.equal(ctraderHandshake.status, 503, "cTrader must remain OFF until explicit owner ON");
  assert.equal(ctraderHandshake.body.error, "ctrader_market_data_disabled");
} else {
  assert.equal(ctraderHandshake.status, 401, "a fake single-use cTrader ticket must still be rejected");
  assert.equal(ctraderHandshake.body.error, "ctrader_ticket_invalid_expired_or_consumed");
}


if (ctraderSmokeInputs.some(Boolean)) {
  assert.ok(ctraderSmokeInputs.every(value => typeof value === "string" && value.trim()),
    "CTRADER_SMOKE_ID_TOKEN and CTRADER_SMOKE_SYMBOL must be configured together");
  assert.equal(expectCtraderAccountFeedOn, true,
    "cTrader owner credentials alone must never activate a feed; set CTRADER_SMOKE_EXPECT_ENABLED=true only after an intentional owner ON action");
  assert.equal(ctraderReady, true, "authenticated cTrader smoke requires live credentials and all provider gates");
  try {
    const symbol = process.env.CTRADER_SMOKE_SYMBOL.trim();
    assert.match(symbol, /^[A-Za-z0-9._-]{1,32}$/);
    const ticketResponse = await request("/v1/auth/ctrader-websocket-ticket", {
      authorization: `Bearer ${process.env.CTRADER_SMOKE_ID_TOKEN}`,
    }, "POST", { symbol });
    console.log(JSON.stringify({
      probeStep: "authenticated_ctrader_ticket",
      status: ticketResponse.status,
      ticketIssued: ticketResponse.status === 200 && typeof ticketResponse.body?.ticket === "string",
    }));
    assert.equal(ticketResponse.status, 200, "owner-authorized cTrader ticket issuance must succeed");
    assert.equal(ticketResponse.body?.provider, "ctrader_open_api");
    assert.equal(ticketResponse.body?.symbol, symbol);
    assert.match(ticketResponse.body.ticket, /^[a-f0-9]{64}$/);
    authorizedCtraderProof = await connectAuthorizedCtraderFeed(ticketResponse.body.ticket, symbol, {
      requireDepth: requireAuthenticatedCtraderLive,
    });
    assert.equal(authorizedCtraderProof.upgradeStatus, 101);
    console.log(JSON.stringify({ probeStep: "authenticated_ctrader_live_wss", ...authorizedCtraderProof }));
  } finally {
    if (!deferGlobalOffCleanup) {
      const shutdown = await request("/v1/owner/market-feeds/off", {
        authorization: `Bearer ${process.env.CTRADER_SMOKE_ID_TOKEN}`,
      }, "POST", {});
      console.log(JSON.stringify({
        probeStep: "owner_global_off_after_ctrader_smoke",
        status: shutdown.status,
        confirmed: shutdown.body?.confirmed === true,
        providers: shutdown.body?.providers ?? null,
      }));
      assert.equal(shutdown.status, 200, "authenticated cTrader smoke Global OFF must succeed");
      assert.equal(shutdown.body?.confirmed, true, "all provider upstream shutdowns must be confirmed after cTrader smoke");
    }
  }
} else {
  assert.equal(expectCtraderAccountFeedOn, false,
    "CTRADER_SMOKE_EXPECT_ENABLED=true requires both cTrader owner smoke inputs");
  console.log(JSON.stringify({
    probeStep: "authenticated_ctrader_live_wss",
    status: "not_attempted",
    reason: "ctrader_owner_authorized_smoke_environment_not_configured",
  }));
}

if (requireAuthenticatedSpotLive) {
  assert.ok(
    authorizedSpotProof !== null && authorizedSpotProof.upgradeStatus === 101,
    "strict production smoke requires an authenticated Binance Spot WebSocket upgrade and a real provider event",
  );
}
if (requireAuthenticatedCtraderLive) {
  assert.ok(
    authorizedCtraderProof !== null && authorizedCtraderProof.upgradeStatus === 101 &&
      authorizedCtraderProof.eventType === "depth_delta" && authorizedCtraderProof.dataset === "DEPTH",
    "strict production cTrader smoke requires an authenticated WSS upgrade and a real cTrader market-depth delta",
  );
}

let globalOffProof = null;
if (requireAuthenticatedGlobalOff) {
  const shutdown = await requestOwnerShutdownProbe(globalOffSmokeToken);
  assert.equal(shutdown.status, 200, "authenticated production Global OFF must return HTTP 200");
  assert.equal(shutdown.body?.enabled, false, "Global OFF must persist the disabled state");
  assert.equal(shutdown.body?.confirmed, true, "Global OFF must confirm every provider shutdown");
  assert.ok(Array.isArray(shutdown.body?.providers), "Global OFF must return per-provider shutdown evidence");
  const expectedProviders = ["websocket", "ohlcv", "binanceSpot", "ctrader"];
  for (const provider of expectedProviders) {
    const proof = shutdown.body.providers.find(item => item.provider === provider);
    assert.equal(proof?.confirmed, true, `Global OFF must confirm ${provider} shutdown`);
  }
  const afterOff = await request("/ready");
  assert.equal(afterOff.status, 200, "readiness must remain available after Global OFF");
  assert.equal(afterOff.body?.spot?.ingestEnabled, false, "Binance Spot must remain OFF after a fresh readiness read");
  assert.equal(afterOff.body?.websocketServerEnabled, false, "the global WebSocket server must remain OFF after a fresh readiness read");
  assert.equal(afterOff.body?.ctrader?.enabled, false, "cTrader must remain OFF after a fresh readiness read");
  assert.equal(afterOff.body?.ohlcv?.serverEnabled, false, "OHLCV must remain OFF after a fresh readiness read");
  globalOffProof = {
    status: shutdown.status,
    confirmed: shutdown.body.confirmed,
    providers: shutdown.body.providers,
    persistedOffAfterFreshRead: true,
  };
  console.log(JSON.stringify({ probeStep: "authenticated_global_off_persisted", ...globalOffProof }));
}

const report = {
  probe: "deployed_public_wss_ingress_to_native_backend",
  endpoint: base.origin,
  health: health.status,
  readiness: readiness.status,
  spotGateState: providerGateState({ configurationReady: spotConfiguredReady, enabled: spotProviderEnabled }),
  spotConfigurationReady: spotConfiguredReady,
  spotProviderAvailabilityMode: spotProviderEnabled ? "AVAILABLE" : "BLOCKED",
  spotAccountFeedExpectedOn: expectSpotAccountFeedOn,
  spotRouteStatus: handshake.status,
  spotRouteError: handshake.body.error,
  ctraderGateState: providerGateState({ configurationReady: ctraderReady, enabled: ctraderProviderEnabled }),
  ctraderConfigurationReady: ctraderReady,
  ctraderProviderAvailabilityMode: ctraderProviderEnabled ? "AVAILABLE" : "BLOCKED",
  ctraderAccountFeedExpectedOn: expectCtraderAccountFeedOn,
  ctraderRouteStatus: ctraderHandshake.status,
  ctraderRouteError: ctraderHandshake.body.error,
  websocketUpgradeEstablished: authorizedSpotProof?.upgradeStatus === 101 || authorizedCtraderProof?.upgradeStatus === 101,
  websocketUpgradeAttempted: authorizedSpotProof !== null || authorizedCtraderProof !== null,
  globalOff: globalOffProof,
  authenticatedLiveEvents: {
    binanceSpot: authorizedSpotProof ? {
      provider: authorizedSpotProof.provider,
      symbol: authorizedSpotProof.symbol,
      eventType: authorizedSpotProof.eventType,
    } : null,
    ctrader: authorizedCtraderProof ? {
      provider: authorizedCtraderProof.provider,
      symbol: authorizedCtraderProof.symbol,
      dataset: authorizedCtraderProof.dataset,
      eventType: authorizedCtraderProof.eventType,
      sequenceAvailable: false,
    } : null,
  },
  note: authorizedSpotProof || authorizedCtraderProof
    ? "An authenticated RFC 6455 upgrade and real provider event were observed through the deployed public ingress."
    : "Unauthenticated fail-closed probes only; authenticated live upgrades were not attempted without owner-authorized smoke inputs.",
};
console.log(JSON.stringify(report, null, 2));
if (process.env.GITHUB_OUTPUT) {
  await appendFile(
    process.env.GITHUB_OUTPUT,
    `spot_gate_state=${report.spotGateState}\nctrader_gate_state=${report.ctraderGateState}\n`,
    "utf8",
  );
}
