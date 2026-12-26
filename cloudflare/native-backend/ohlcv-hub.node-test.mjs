import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { eventDigestHex, isStaleOhlcvRevision, nextOhlcvAlarmAt, withAckLeaseExpiry } from "./ohlcv-hub.mjs";

test("activeSockets excludes CLOSED sockets but retains CLOSING sockets", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const open = { readyState: 1 };
  const closing = { readyState: 2 };
  const closed = { readyState: 3, deserializeAttachment() { throw new Error("CLOSED attachment must not be read"); } };
  const hub = Object.create(OhlcvHub.prototype);
  hub.ctx = { getWebSockets: () => [open, closing, closed] };

  assert.deepEqual(hub.activeSockets(), [open, closing]);
});

test("alarm ignores CLOSING and CLOSED sockets and removes the alarm when no OPEN sockets remain", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  let deleted = 0;
  let scheduled = 0;
  const closingSocket = {
    readyState: 2,
    deserializeAttachment() { throw new Error("CLOSING attachment must not be read by alarm"); },
  };
  const closedSocket = {
    readyState: 3,
    deserializeAttachment() { throw new Error("CLOSED attachment must not be read by alarm"); },
  };
  const hub = Object.create(OhlcvHub.prototype);
  hub.ctx = {
    getWebSockets: () => [closingSocket, closedSocket],
    storage: {
      async deleteAlarm() { deleted += 1; },
      async setAlarm() { scheduled += 1; },
    },
  };

  await hub.alarm();

  assert.equal(deleted, 1);
  assert.equal(scheduled, 0);
});

test("OHLCV internal stop skips CLOSED sockets before reading attachments", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const closedSocket = {
    readyState: 3,
    deserializeAttachment() { throw new Error("CLOSED attachment must not be read"); },
  };
  const liveSocket = {
    readyState: 1,
    deserializeAttachment: () => ({ authorized: false, subscribed: false }),
    close() { this.readyState = 3; },
  };
  let alarmDeleted = false;
  const hub = Object.create(OhlcvHub.prototype);
  hub.ctx = {
    getWebSockets: () => [closedSocket, liveSocket],
    storage: { async deleteAlarm() { alarmDeleted = true; } },
  };
  hub.sql = { exec() {} };

  const response = await hub.fetch(new Request("https://internal.test/internal/stop", { method: "POST" }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { stopped: true, confirmed: true, closeRequested: 1, remaining: 0, closing: 0 });
  assert.equal(alarmDeleted, true);
});

test("OHLCV internal stop closes all sockets, clears ACK leases and confirms zero remaining", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const statements = [];
  const closed = [];
  let alarmDeleted = false;
  const sockets = [
    {
      readyState: 1,
      deserializeAttachment: () => ({
        authorized: true, subscribed: true, ackLeaseId: "lease-1",
        subjectId: "subject-1", seriesKey: "series-1", fencingToken: 9, streamId: "stream-1",
      }),
      close(code, reason) { closed.push({ code, reason }); this.readyState = 3; },
    },
    {
      readyState: 1,
      deserializeAttachment: () => ({ authorized: false, subscribed: false }),
      close(code, reason) { closed.push({ code, reason }); this.readyState = 3; },
    },
  ];
  const hub = Object.create(OhlcvHub.prototype);
  hub.ctx = {
    getWebSockets: () => sockets,
    storage: { async deleteAlarm() { alarmDeleted = true; } },
  };
  hub.sql = { exec(statement, ...args) { statements.push({ statement, args }); } };

  const response = await hub.fetch(new Request("https://internal.test/internal/stop", { method: "POST" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { stopped: true, confirmed: true, closeRequested: 2, remaining: 0, closing: 0 });
  assert.deepEqual(closed, [
    { code: 1012, reason: "OHLCV Server Master is OFF" },
    { code: 1012, reason: "OHLCV Server Master is OFF" },
  ]);
  assert.deepEqual(statements, [
    { statement: "DELETE FROM ohlcv_ack_leases WHERE subject_id=? AND series_key=? AND lease_id=? AND fencing_token=?", args: ["subject-1", "series-1", "lease-1", 9] },
    { statement: "DELETE FROM ohlcv_ack_pending WHERE stream_id=?", args: ["stream-1"] },
  ]);
  assert.equal(alarmDeleted, true);
});

test("OHLCV internal stop does not confirm a socket that remains CLOSING", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const socket = {
    readyState: 1,
    deserializeAttachment: () => ({ authorized: false, subscribed: false }),
    close() { this.readyState = 2; },
  };
  const hub = Object.create(OhlcvHub.prototype);
  hub.ctx = {
    getWebSockets: () => [socket],
    storage: { async deleteAlarm() {} },
  };
  hub.sql = { exec() {} };

  const response = await hub.fetch(new Request("https://internal.test/internal/stop", { method: "POST" }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    stopped: false, confirmed: false, closeRequested: 1, remaining: 0, closing: 1,
  });
});

test("OHLCV internal stop returns 503 when a socket has not completed closing", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const socket = {
    readyState: 1,
    deserializeAttachment: () => ({ authorized: true, subscribed: false }),
    close() { /* Simulate a close request whose peer has not completed the close. */ },
  };
  const hub = Object.create(OhlcvHub.prototype);
  hub.ctx = {
    getWebSockets: () => [socket],
    storage: { async deleteAlarm() {} },
  };
  hub.sql = { exec() {} };

  const response = await hub.fetch(new Request("https://internal.test/internal/stop", { method: "POST" }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    stopped: false, confirmed: false, closeRequested: 1, remaining: 1, closing: 0,
  });
});

test("refreshAuthAlarm ignores closed sockets and deletes the alarm when no live sockets remain", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  let deleted = 0;
  let scheduled = 0;
  const closedSocket = {
    readyState: 3,
    deserializeAttachment() { throw new Error("closed socket attachment must not be read"); },
  };
  const hub = Object.create(OhlcvHub.prototype);
  hub.ctx = {
    getWebSockets: () => [closedSocket],
    storage: {
      async deleteAlarm() { deleted += 1; },
      async setAlarm() { scheduled += 1; },
    },
  };

  await hub.refreshAuthAlarm();

  assert.equal(deleted, 1);
  assert.equal(scheduled, 0);
});

test("refreshAuthAlarm schedules from live sockets without deserializing closed sockets", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const expiresAtMs = Date.now() + 60_000;
  let deleted = 0;
  const scheduled = [];
  const closingSocket = {
    readyState: 2,
    deserializeAttachment() { throw new Error("closing socket attachment must not be read"); },
  };
  const closedSocket = {
    readyState: 3,
    deserializeAttachment() { throw new Error("closed socket attachment must not be read"); },
  };
  const liveSocket = {
    readyState: 1,
    deserializeAttachment: () => ({
      authorized: true,
      subscribed: true,
      ackLeaseExpiresAtMs: expiresAtMs,
    }),
  };
  const hub = Object.create(OhlcvHub.prototype);
  hub.ctx = {
    getWebSockets: () => [closingSocket, closedSocket, liveSocket],
    storage: {
      async deleteAlarm() { deleted += 1; },
      async setAlarm(timestamp) { scheduled.push(timestamp); },
    },
  };

  await hub.refreshAuthAlarm();

  assert.equal(deleted, 0);
  assert.deepEqual(scheduled, [expiresAtMs]);
});

test("synchronous OHLCV event digest matches standard SHA-256", () => {
  assert.equal(eventDigestHex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const canonical = JSON.stringify({ bar: { close: "1.25", open: "1.00" }, sequence: 3, type: "market_data.ohlcv.update" });
  assert.equal(eventDigestHex(canonical), createHash("sha256").update(canonical, "utf8").digest("hex"));
});

test("event digest is stable for canonical JSON and changes with any payload field", () => {
  const left = JSON.stringify({ a: 1, b: 2 });
  const right = JSON.stringify({ a: 1, b: 3 });
  assert.equal(eventDigestHex(left), createHash("sha256").update(left).digest("hex"));
  assert.notEqual(eventDigestHex(left), eventDigestHex(right));
});

test("OHLCV alarms retain the earliest authenticated ACK lease deadline", () => {
  const now = 1_000_000;
  assert.equal(nextOhlcvAlarmAt([], now), null);
  assert.equal(nextOhlcvAlarmAt([
    { authorized: true, subscribed: true, ackLeaseExpiresAtMs: now + 300_000 },
    { authorized: true, subscribed: false },
  ], now), now + 300_000);
  assert.equal(nextOhlcvAlarmAt([
    { authorized: true, subscribed: true, ackLeaseExpiresAtMs: now + 300_000 },
    { authorized: false, connectedAtMs: now - 1_000 },
  ], now), now + 4_000);
  assert.equal(nextOhlcvAlarmAt([
    { authorized: true, subscribed: true, ackLeaseExpiresAtMs: now - 1_000 },
  ], now), now + 100);
});

test("OHLCV alarms do not schedule leases for authenticated but unsubscribed sockets", () => {
  const now = 5_000;
  assert.equal(nextOhlcvAlarmAt([{ authorized: true, subscribed: false, ackLeaseExpiresAtMs: now + 1 }], now), null);
});

test("renewed OHLCV ACK lease deadline is persisted back into the hibernation attachment", () => {
  const attachment = { authorized: true, subscribed: true, ackLeaseExpiresAtMs: 10_000, sequence: 7 };
  const renewed = withAckLeaseExpiry(attachment, { expiresAtMs: 20_000 });
  assert.equal(renewed.ackLeaseExpiresAtMs, 20_000);
  assert.equal(renewed.sequence, 7);
  assert.equal(attachment.ackLeaseExpiresAtMs, 10_000, "serialized attachment source is immutable");
  assert.equal(withAckLeaseExpiry(attachment, null), attachment);
});

test("OHLCV revision guard rejects older provider events and accepts newer corrections", () => {
  const previous = { tsEventNs: "2000000000000000000", tsReceivedNs: "2000000000000000100", sequence: 8, sequenceOrigin: "provider" };
  assert.equal(isStaleOhlcvRevision(previous, {
    tsEventNs: "1999999999999999999", tsReceivedNs: "2000000000000000200", sequence: 9, sequenceOrigin: "provider",
  }), true);
  assert.equal(isStaleOhlcvRevision(previous, {
    tsEventNs: "2000000000000000000", tsReceivedNs: "2000000000000000099", sequence: 9, sequenceOrigin: "provider",
  }), true);
  assert.equal(isStaleOhlcvRevision(previous, {
    tsEventNs: "2000000000000000000", tsReceivedNs: "2000000000000000200", sequence: 9, sequenceOrigin: "provider",
  }), false);
  assert.equal(isStaleOhlcvRevision(previous, {
    tsEventNs: "2000000000000000001", tsReceivedNs: "2000000000000000200", sequence: 1, sequenceOrigin: "provider",
  }), false);
});

test("OHLCV revision guard rejects same-time non-advancing provider sequence", () => {
  const previous = { tsEventNs: "1000", tsReceivedNs: "1100", sequence: 12, sequenceOrigin: "provider" };
  assert.equal(isStaleOhlcvRevision(previous, {
    tsEventNs: "1000", tsReceivedNs: "1100", sequence: 12, sequenceOrigin: "provider",
  }), true);
  assert.equal(isStaleOhlcvRevision(previous, {
    tsEventNs: "1000", tsReceivedNs: "1100", sequence: 11, sequenceOrigin: "provider",
  }), true);
});

test("OHLCV daily quota guard rejects a single reservation larger than the entire daily budget", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const hub = Object.create(OhlcvHub.prototype);
  const statements = [];
  hub.ctx = { getWebSockets: () => [] };
  hub.sql = {
    exec(statement, ...args) {
      statements.push({ statement, args });
      return { toArray: () => [] };
    },
  };
  assert.equal(hub.reserveDailyRows(60_001), false);
  assert.equal(statements.length, 0, "oversized first reservation must not create an over-budget row");
  assert.equal(hub.reserveDailyRows(0), false);
  assert.equal(hub.reserveDailyRows(Number.MAX_SAFE_INTEGER + 1), false);
  assert.equal(statements.length, 0, "invalid reservations must not touch durable quota state");
});


test("OHLCV ingest reserves its full row-write estimate after validation and replay checks", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const hub = Object.create(OhlcvHub.prototype);
  const reservations = [];
  const statements = [];
  const series = {
    provider: "test", dataset: "test", publisherId: 1, instrumentId: 1,
    seriesType: "contract", rawSymbol: "TEST", timeframe: "1m",
    bucketPolicy: "UTC_LEGACY", calendarId: "", calendarVersion: "",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  };
  const bar = {
    provider: "test", dataset: "test", publisherId: 1, instrumentId: 1,
    seriesType: "contract", rawSymbol: "TEST", timeframe: "1m",
    bucketPolicy: "UTC_LEGACY", calendarId: "", calendarVersion: "",
    tsStartNs: "1000000000", open: "1", high: "2", low: "1", close: "1.5",
    volume: "10", tsEventNs: "1000000001", tsReceivedNs: "1000000002",
    tsProviderOutNs: null, sequence: 1, sequenceOrigin: "provider",
    origin: "provider", completeness: "complete",
  };
  hub.env = { OHLCV_SOURCE_APPROVED: "true", OHLCV_PROVIDER_TERMS_VERIFIED: "true" };
  hub.mappingCache = new Map();
  hub.ctx = { getWebSockets: () => [] };
  hub.serverEnabled = async () => true;
  hub.isIngestMappingActive = async () => true;
  hub.reserveDailyRows = (rows) => { reservations.push(rows); return true; };
  hub.sql = {
    exec(statement, ...args) {
      statements.push({ statement, args });
      if (statement.includes("SELECT payload FROM ohlcv_bars")) return { toArray: () => [] };
      if (statement.includes("SELECT last_insert_rowid()")) return { toArray: () => [{ cursor: 1 }] };
      if (statement.includes("SELECT COALESCE(MIN(cursor),0)")) return { toArray: () => [{ minCursor: 1 }] };
      return { toArray: () => [] };
    },
  };

  const response = await hub.ingest(new Request("https://internal.test/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ series, bar }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(reservations, [7], "reserve one quota-ledger row plus six ingest mutation statements");
  assert.equal(statements.filter(({ statement }) => /^(INSERT|UPDATE|DELETE)/.test(statement.trim())).length, 6);
});

test("OHLCV ingest drops an in-flight provider event when internal OFF begins during mapping lookup", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const hub = Object.create(OhlcvHub.prototype);
  const series = {
    provider: "test", dataset: "test", publisherId: 1, instrumentId: 1,
    seriesType: "contract", rawSymbol: "TEST", timeframe: "1m",
    bucketPolicy: "UTC_LEGACY", calendarId: "", calendarVersion: "",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  };
  const bar = {
    provider: "test", dataset: "test", publisherId: 1, instrumentId: 1,
    seriesType: "contract", rawSymbol: "TEST", timeframe: "1m",
    bucketPolicy: "UTC_LEGACY", calendarId: "", calendarVersion: "",
    tsStartNs: "1000000000", open: "1", high: "2", low: "1", close: "1.5",
    volume: "10", tsEventNs: "1000000001", tsReceivedNs: "1000000002",
    tsProviderOutNs: null, sequence: 1, sequenceOrigin: "provider",
    origin: "provider", completeness: "complete",
  };
  hub.env = { OHLCV_SOURCE_APPROVED: "true", OHLCV_PROVIDER_TERMS_VERIFIED: "true" };
  hub.mappingCache = new Map();
  hub.serverEnabled = async () => true;
  let releaseMapping;
  let signalMappingStarted;
  const mappingStarted = new Promise(resolve => { signalMappingStarted = resolve; });
  hub.isIngestMappingActive = async () => {
    await new Promise(resolve => { releaseMapping = resolve; signalMappingStarted(); });
    return true;
  };
  let reservations = 0;
  const statements = [];
  hub.reserveDailyRows = () => { reservations += 1; return true; };
  hub.sql = { exec(statement) { statements.push(statement); return { toArray: () => [] }; } };
  hub.ctx = {
    getWebSockets: () => [],
    storage: { async deleteAlarm() {} },
  };

  const pendingIngest = hub.ingest(new Request("https://internal.test/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ series, bar }),
  }));
  await mappingStarted;
  const stopped = await hub.fetch(new Request("https://internal.test/internal/stop", { method: "POST" }));
  assert.equal(stopped.status, 200);
  assert.equal((await stopped.json()).confirmed, true);
  releaseMapping();

  const response = await pendingIngest;
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "ohlcv_server_disabled_during_ingest" });
  assert.equal(reservations, 0, "OFF must fence the quota reservation and all later writes");
  assert.equal(statements.some(statement => /^(INSERT|UPDATE|DELETE)/.test(statement.trim())), false);
});

test("OHLCV ingest rechecks the persisted server switch after provider mapping resolves", async () => {
  const { OhlcvHub } = await import("./ohlcv-hub.mjs");
  const hub = Object.create(OhlcvHub.prototype);
  const series = {
    provider: "test", dataset: "test", publisherId: 1, instrumentId: 1,
    seriesType: "contract", rawSymbol: "TEST", timeframe: "1m",
    bucketPolicy: "UTC_LEGACY", calendarId: "", calendarVersion: "",
    canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  };
  const bar = {
    provider: "test", dataset: "test", publisherId: 1, instrumentId: 1,
    seriesType: "contract", rawSymbol: "TEST", timeframe: "1m",
    bucketPolicy: "UTC_LEGACY", calendarId: "", calendarVersion: "",
    tsStartNs: "1000000000", open: "1", high: "2", low: "1", close: "1.5",
    volume: "10", tsEventNs: "1000000001", tsReceivedNs: "1000000002",
    tsProviderOutNs: null, sequence: 1, sequenceOrigin: "provider",
    origin: "provider", completeness: "complete",
  };
  hub.env = { OHLCV_SOURCE_APPROVED: "true", OHLCV_PROVIDER_TERMS_VERIFIED: "true" };
  hub.mappingCache = new Map();
  let checks = 0;
  hub.serverEnabled = async () => { checks += 1; return checks === 1; };
  hub.isIngestMappingActive = async () => true;
  let reservations = 0;
  hub.reserveDailyRows = () => { reservations += 1; return true; };
  hub.sql = { exec() { return { toArray: () => [] }; } };

  const response = await hub.ingest(new Request("https://internal.test/ingest", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ series, bar }),
  }));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "ohlcv_server_disabled_during_ingest" });
  assert.equal(checks, 2);
  assert.equal(reservations, 0);
});
