import { env, exports } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CANONICAL_ID = "11111111-1111-4111-8111-111111111111";
const SERIES = Object.freeze({
  provider: "runtime-test",
  dataset: "SYNTHETIC",
  publisherId: 1,
  instrumentId: 42,
  seriesType: "contract",
  rawSymbol: "RUNTIME-TEST",
  timeframe: "1m",
  bucketPolicy: "UTC_FIXED_V1",
  calendarId: "",
  calendarVersion: "",
  canonicalInstrumentId: CANONICAL_ID,
});
const sockets = new Set();

function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalJson(value[key])]));
  }
  return value;
}

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function nextMessage(socket, timeoutMs = 3_000) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      socket.removeEventListener("error", onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for native OHLCV WebSocket message"));
    }, timeoutMs);
    const onMessage = event => {
      cleanup();
      try { resolve(JSON.parse(String(event.data))); }
      catch (error) { reject(error); }
    };
    const onClose = event => {
      cleanup();
      reject(new Error(`OHLCV socket closed before message (code ${event.code})`));
    };
    const onError = () => {
      cleanup();
      reject(new Error("Native OHLCV WebSocket errored"));
    };
    socket.addEventListener("message", onMessage, { once: true });
    socket.addEventListener("close", onClose, { once: true });
    socket.addEventListener("error", onError, { once: true });
  });
}

function nextClose(socket, timeoutMs = 3_000) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("close", onClose);
      socket.removeEventListener("error", onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for native OHLCV WebSocket close"));
    }, timeoutMs);
    const onClose = event => {
      cleanup();
      resolve({ code: event.code, reason: event.reason });
    };
    const onError = () => {
      cleanup();
      reject(new Error("Native OHLCV WebSocket errored while closing"));
    };
    socket.addEventListener("close", onClose, { once: true });
    socket.addEventListener("error", onError, { once: true });
  });
}

async function seedAuthorizedSeries(subjects) {
  const now = Date.now();
  const validFromNs = (BigInt(now - 60_000) * 1_000_000n).toString();
  await env.DB.prepare(
    "INSERT INTO instruments (canonical_id, asset_class, instrument_type, symbol, name, venue, is_active, created_at_ms, updated_at_ms) " +
    "VALUES (?, 'test', 'contract', 'RUNTIME-TEST', 'Synthetic Runtime Fixture', 'test', 1, ?, ?)",
  ).bind(CANONICAL_ID, now, now).run();

  await env.DB.prepare(
    "INSERT INTO ohlcv_provider_mappings (provider, dataset, publisher_id, instrument_id, raw_symbol, series_type, canonical_id, bucket_policy, calendar_id, calendar_version, valid_from_ns, valid_to_ns, created_at_ms) " +
    "VALUES (?, ?, ?, ?, ?, 'contract', ?, ?, '', '', ?, NULL, ?)",
  ).bind(SERIES.provider, SERIES.dataset, SERIES.publisherId, SERIES.instrumentId,
    SERIES.rawSymbol, CANONICAL_ID, SERIES.bucketPolicy, validFromNs, now).run();

  const identityJson = JSON.stringify(canonicalJson(SERIES));
  const tickets = {};
  for (const subject of subjects) {
    await env.DB.prepare(
      "INSERT INTO instrument_entitlements (subject_id, canonical_id, status, granted_at_ms, revoked_at_ms) VALUES (?, ?, 'active', ?, NULL)",
    ).bind(subject, CANONICAL_ID, now).run();

    const ticket = Array.from(crypto.getRandomValues(new Uint8Array(32)),
      byte => byte.toString(16).padStart(2, "0")).join("");
    await env.DB.prepare(
      "INSERT INTO ohlcv_websocket_tickets (ticket_hash, subject_id, canonical_id, purpose, origin, series_identity_json, expires_at_ms, consumed_at_ms, created_at_ms) " +
      "VALUES (?, ?, ?, 'market-data', 'native', ?, ?, NULL, ?)",
    ).bind(await digest(ticket), subject, CANONICAL_ID, identityJson, now + 60_000, now).run();
    tickets[subject] = ticket;
  }

  await env.DB.prepare(
    "UPDATE ohlcv_server_control SET enabled = 1, revision = revision + 1, updated_at_ms = ?, updated_by = 'isolated-runtime-test' WHERE id = 1",
  ).bind(now).run();
  return tickets;
}

async function connectOhlcvSocket() {
  const response = await exports.default.fetch(new Request("https://native.test/ws/market-data", {
    headers: { Upgrade: "websocket" },
  }), env);
  return response;
}

async function authenticate(socket, ticket) {
  const message = nextMessage(socket);
  socket.send(JSON.stringify({
    type: "auth",
    ticket,
    canonicalInstrumentId: CANONICAL_ID,
    series: SERIES,
  }));
  return message;
}

async function subscribe(socket) {
  const message = nextMessage(socket);
  socket.send(JSON.stringify({
    type: "market_data.subscribe",
    version: 1,
    canonicalInstrumentId: CANONICAL_ID,
    series: SERIES,
  }));
  return message;
}

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

afterEach(async () => {
  for (const socket of sockets) {
    try { socket.close(1000, "native OHLCV runtime test cleanup"); } catch {}
  }
  sockets.clear();
  await reset();
});

describe("native OHLCV Durable Object runtime", () => {
  it("rejects an actual WebSocket upgrade while the D1 Server Master is OFF", async () => {
    const row = await env.DB.prepare(
      "SELECT enabled, revision, updated_by FROM ohlcv_server_control WHERE id = 1",
    ).first();
    expect(row).toEqual({ enabled: 0, revision: 1, updated_by: "system-default-off" });

    const response = await connectOhlcvSocket();
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "ohlcv_server_disabled" });
    expect(response.webSocket).toBeUndefined();
  });

  it("authenticates two real runtime sockets, sends snapshots, rejects ticket replay, and drains on OFF", async () => {
    const tickets = await seedAuthorizedSeries(["runtime-user-a", "runtime-user-b"]);

    const firstResponse = await connectOhlcvSocket();
    const secondResponse = await connectOhlcvSocket();
    expect(firstResponse.status).toBe(101);
    expect(firstResponse.webSocket).toBeDefined();
    expect(secondResponse.status).toBe(101);
    expect(secondResponse.webSocket).toBeDefined();

    const first = firstResponse.webSocket;
    const second = secondResponse.webSocket;
    first.accept();
    second.accept();
    sockets.add(first);
    sockets.add(second);

    const firstStatus = await authenticate(first, tickets["runtime-user-a"]);
    const secondStatus = await authenticate(second, tickets["runtime-user-b"]);
    expect(firstStatus).toMatchObject({ type: "market_data.status", quality: { state: "unavailable" } });
    expect(secondStatus).toMatchObject({ type: "market_data.status", quality: { state: "unavailable" } });

    const [firstSnapshot, secondSnapshot] = await Promise.all([subscribe(first), subscribe(second)]);
    expect(firstSnapshot).toMatchObject({ type: "market_data.ohlcv.snapshot", state: "unavailable", count: 0, bars: [] });
    expect(secondSnapshot).toMatchObject({ type: "market_data.ohlcv.snapshot", state: "unavailable", count: 0, bars: [] });

    const replayResponse = await connectOhlcvSocket();
    expect(replayResponse.status).toBe(101);
    const replaySocket = replayResponse.webSocket;
    replaySocket.accept();
    sockets.add(replaySocket);
    const replayClosed = nextClose(replaySocket);
    replaySocket.send(JSON.stringify({
      type: "auth",
      ticket: tickets["runtime-user-a"],
      canonicalInstrumentId: CANONICAL_ID,
      series: SERIES,
    }));
    await expect(replayClosed).resolves.toMatchObject({ code: 4401 });

    await env.DB.prepare(
      "UPDATE ohlcv_server_control SET enabled = 0, revision = revision + 1, updated_at_ms = ?, updated_by = 'isolated-runtime-test' WHERE id = 1",
    ).bind(Date.now()).run();

    const firstClosed = nextClose(first);
    const secondClosed = nextClose(second);
    const hub = env.OHLCV_HUB.get(env.OHLCV_HUB.idFromName("ohlcv:global:v1"));
    const stopResponse = await hub.fetch("https://ohlcv-hub.internal/internal/stop", { method: "POST" });
    const drain = await stopResponse.json();

    expect(stopResponse.status).toBe(200);
    expect(drain).toMatchObject({ stopped: true, remaining: 0 });
    await expect(firstClosed).resolves.toMatchObject({ code: 1012 });
    await expect(secondClosed).resolves.toMatchObject({ code: 1012 });

    const reconnect = await connectOhlcvSocket();
    expect(reconnect.status).toBe(503);
    await expect(reconnect.json()).resolves.toEqual({ error: "ohlcv_server_disabled" });
  });
});
