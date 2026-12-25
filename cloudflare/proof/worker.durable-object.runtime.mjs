import { env, exports } from "cloudflare:workers";
import {
  evictDurableObject,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyDurableSchemaMigrations,
  commitConsumerReceipt,
  compactDurableEvents,
  proofLimits,
  registerCanonicalSeriesIdentity,
  registerRequiredConsumer,
  releaseRequiredConsumerLease,
  renewRequiredConsumerLease,
} from "./worker.mjs";

const ORIGIN = "http://localhost:3000";
const TOKEN = "synthetic-proof-test-token-000000000000000000000000";
const SERIES_A = "synthetic:DEMO:BTCUSD:1m";
const SERIES_B = "synthetic:DEMO:ETHUSD:1m";
const SERIES_REPLAY = "synthetic:DEMO:REPLAY:1m";
const SERIES_HIBERNATE = "synthetic:DEMO:HIBERNATE:1m";
const SERIES_ALARM = "synthetic:DEMO:ALARM:1m";
const SERIES_RECONNECT = "synthetic:DEMO:RECONNECT:1m";

const openSockets = new Set();

function workerHeaders() {
  return {
    Origin: ORIGIN,
    Authorization: `Bearer ${TOKEN}`,
    "Content-Type": "application/json",
  };
}

async function workerFetch(path, init = {}) {
  const headers = new Headers(init.headers ?? {});
  if (!headers.has("Origin")) headers.set("Origin", ORIGIN);
  return exports.default.fetch(new Request(`https://proof.local${path}`, {
    ...init,
    headers,
  }));
}

async function issueTicket(seriesKey) {
  const response = await workerFetch("/v1/auth/websocket-ticket", {
    method: "POST",
    headers: workerHeaders(),
    body: JSON.stringify({ seriesKey }),
  });
  expect(response.status).toBe(200);
  const payload = await response.json();
  expect(payload).toMatchObject({ purpose: "market-data", seriesKey });
  expect(payload.ticket).toMatch(/^[0-9a-f]{64}$/);
  return payload.ticket;
}

async function openSocket(seriesKey) {
  const response = await workerFetch(
    `/ws/market-data?seriesKey=${encodeURIComponent(seriesKey)}`,
    { headers: { Origin: ORIGIN, Upgrade: "websocket" } },
  );
  expect(response.status).toBe(101);
  expect(response.webSocket).toBeDefined();
  const socket = response.webSocket;
  socket.accept();
  openSockets.add(socket);
  return socket;
}

function nextJsonMessage(socket, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      socket.removeEventListener("error", onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for a Durable Object WebSocket message."));
    }, timeoutMs);
    const onMessage = (event) => {
      cleanup();
      try {
        resolve(JSON.parse(String(event.data)));
      } catch (error) {
        reject(error);
      }
    };
    const onClose = (event) => {
      cleanup();
      reject(new Error(`WebSocket closed before the expected message (code ${event.code}).`));
    };
    const onError = () => {
      cleanup();
      reject(new Error("Durable Object WebSocket emitted an error."));
    };
    socket.addEventListener("message", onMessage, { once: true });
    socket.addEventListener("close", onClose, { once: true });
    socket.addEventListener("error", onError, { once: true });
  });
}

function nextClose(socket, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("close", onClose);
      socket.removeEventListener("error", onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for the Durable Object WebSocket to close."));
    }, timeoutMs);
    const onClose = (event) => {
      cleanup();
      resolve(event);
    };
    const onError = () => {
      cleanup();
      reject(new Error("Durable Object WebSocket errored before closing."));
    };
    socket.addEventListener("close", onClose, { once: true });
    socket.addEventListener("error", onError, { once: true });
  });
}

function canonicalSeries(seriesKey) {
  const [, dataset, rawSymbol, timeframe] = seriesKey.split(":");
  return {
    seriesKey,
    provider: "synthetic",
    seriesType: "contract",
    dataset,
    publisherId: 1,
    instrumentId: 101,
    rawSymbol,
    timeframe,
    bucketPolicy: "UTC_LEGACY",
    calendarId: "",
    calendarVersion: "",
  };
}

async function connectAuthenticated(seriesKey, suppliedTicket, clientInstanceId = crypto.randomUUID(), expectedHighWaterCursor = "50") {
  const ticket = suppliedTicket ?? await issueTicket(seriesKey);
  const socket = await openSocket(seriesKey);
  const statusPromise = nextJsonMessage(socket);
  socket.send(JSON.stringify({ type: "auth", ticket }));
  const status = await statusPromise;
  expect(status).toMatchObject({
    type: "market_data.status",
    version: 1,
    providerConnected: false,
    liveProviderEnabled: false,
  });
  const snapshotPromise = nextJsonMessage(socket);
  socket.send(JSON.stringify({
    type: "market_data.subscribe",
    version: 1,
    clientInstanceId,
    series: canonicalSeries(seriesKey),
  }));
  const snapshot = await snapshotPromise;
  expect(snapshot).toMatchObject({
    type: "market_data.ohlcv.snapshot",
    version: 1,
    highWaterCursor: expectedHighWaterCursor,
    provenance: { mode: "synthetic", dataStatus: "synthetic_only", providerConnected: false },
  });
  expect(snapshot.bars).toHaveLength(50);
  return { socket, ticket, snapshot };
}

function coordinatorStub(seriesKey) {
  return env.SERIES_COORDINATOR.get(
    env.SERIES_COORDINATOR.idFromName(seriesKey),
  );
}

async function emit(seriesKey, sequence, emittedAtNs = (1_800_000_000_000_000_000n + BigInt(sequence)).toString()) {
  const response = await workerFetch("/__proof/emit", {
    method: "POST",
    headers: workerHeaders(),
    body: JSON.stringify({
      seriesKey, sequence: String(sequence), series: canonicalSeries(seriesKey), emittedAtNs,
    }),
  });
  return { status: response.status, payload: await response.json() };
}

afterEach(async () => {
  const closePromises = [];
  for (const socket of openSockets) {
    if (socket.readyState === 1 || socket.readyState === 2) {
      const closed = nextClose(socket, 1_000).catch(() => undefined);
      if (socket.readyState === 1) {
        try {
          socket.close(1000, "Cloudflare Durable Object test teardown");
        } catch {
          // The runtime may already be closing this socket.
        }
      }
      closePromises.push(closed);
    }
  }
  await Promise.all(closePromises);
  openSockets.clear();
  await reset();
});

describe("synthetic Cloudflare Durable Object runtime", () => {
  it("serializes snapshot establishment with event persistence and fan-out", async () => {
    const stub = coordinatorStub(SERIES_A);
    const order = await runInDurableObject(stub, async (instance) => {
      const events = [];
      const snapshot = instance.runProtocolExclusive(async () => {
        events.push("snapshot-start");
        await new Promise((resolve) => setTimeout(resolve, 10));
        events.push("snapshot-ready");
      });
      const emit = instance.runProtocolExclusive(async () => {
        events.push("event-commit-and-fanout");
      });
      await Promise.all([snapshot, emit]);
      return events;
    });
    expect(order).toEqual([
      "snapshot-start",
      "snapshot-ready",
      "event-commit-and-fanout",
    ]);
  });

  it("installs the additive SQLite schema once and preserves legacy v1 KV state", async () => {
    const stub = coordinatorStub(SERIES_A);
    const first = await runInDurableObject(stub, async (_instance, state) => {
      const sql = state.storage.sql;
      const versions = sql.exec(
        "SELECT version FROM schema_migrations ORDER BY version",
      ).toArray();
      const tables = sql.exec(
        "SELECT name FROM sqlite_master WHERE type = 'table' " +
        "AND name IN ('schema_migrations', 'series_state', 'series_events', 'consumer_receipts', 'series_identity', 'required_consumers') " +
        "ORDER BY name",
      ).toArray().map((row) => row.name);
      const stateColumns = sql.exec("PRAGMA table_info(series_state)")
        .toArray().map((row) => row.name);
      const eventColumns = sql.exec("PRAGMA table_info(series_events)")
        .toArray().map((row) => row.name);
      const receiptColumns = sql.exec("PRAGMA table_info(consumer_receipts)")
        .toArray().map((row) => row.name);
      const identityColumns = sql.exec("PRAGMA table_info(series_identity)")
        .toArray().map((row) => row.name);
      const consumerColumns = sql.exec("PRAGMA table_info(required_consumers)")
        .toArray().map((row) => row.name);

      sql.exec(
        "INSERT INTO series_identity (series_key, identity_json, identity_digest, created_at_ms) VALUES (?, ?, ?, ?)",
        SERIES_A, "{}", "a".repeat(64), 1,
      );
      expect(() => sql.exec(
        "UPDATE series_identity SET identity_json = ? WHERE series_key = ?",
        "[]", SERIES_A,
      )).toThrow();
      expect(() => sql.exec(
        "DELETE FROM series_identity WHERE series_key = ?",
        SERIES_A,
      )).toThrow();
      expect(() => sql.exec(
        "INSERT INTO series_identity (series_key, identity_json, identity_digest, created_at_ms) VALUES (?, ?, ?, ?)",
        SERIES_A, "{}", "a".repeat(64), 2,
      )).toThrow();

      await state.storage.put("sequence:" + SERIES_A, 50);
      const legacyCursor = await state.storage.get("sequence:" + SERIES_A);

      expect(() => sql.exec(
        "INSERT INTO series_state " +
        "(series_key, generation_id, high_water, retention_floor, updated_at_ms) " +
        "VALUES (?, ?, ?, ?, ?)",
        SERIES_A,
        "generation-invalid",
        1,
        2,
        1,
      )).toThrow();

      sql.exec(
        "INSERT INTO series_state " +
        "(series_key, generation_id, high_water, retention_floor, updated_at_ms) " +
        "VALUES (?, ?, ?, ?, ?)",
        SERIES_A,
        "generation-test",
        0,
        0,
        1,
      );
      sql.exec(
        "INSERT INTO series_events " +
        "(series_key, generation_id, sequence, event_digest, payload, committed_at_ms) " +
        "VALUES (?, ?, ?, ?, ?, ?)",
        SERIES_A,
        "generation-test",
        1,
        "a".repeat(64),
        "{}",
        1,
      );
      expect(() => sql.exec(
        "INSERT INTO series_events " +
        "(series_key, generation_id, sequence, event_digest, payload, committed_at_ms) " +
        "VALUES (?, ?, ?, ?, ?, ?)",
        SERIES_A,
        "generation-test",
        1,
        "a".repeat(64),
        "{}",
        2,
      )).toThrow();

      return {
        versions,
        tables,
        stateColumns,
        eventColumns,
        receiptColumns,
        identityColumns,
        consumerColumns,
        legacyCursor,
      };
    });

    expect(first.versions).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }, { version: 5 }]);
    expect(first.tables).toEqual([
      "consumer_receipts",
      "required_consumers",
      "schema_migrations",
      "series_events",
      "series_identity",
      "series_state",
    ]);
    expect(first.stateColumns).toEqual([
      "series_key",
      "generation_id",
      "high_water",
      "retention_floor",
      "updated_at_ms",
    ]);
    expect(first.eventColumns).toEqual([
      "series_key",
      "generation_id",
      "sequence",
      "event_digest",
      "payload",
      "committed_at_ms",
    ]);
    expect(first.receiptColumns).toEqual([
      "series_key", "consumer_id", "generation_id", "committed_sequence",
      "event_digest", "receipt_version", "updated_at_ms",
    ]);
    expect(first.identityColumns).toEqual(["series_key", "identity_json", "created_at_ms", "identity_digest"]);
    expect(first.consumerColumns).toEqual([
      "series_key", "consumer_id", "generation_id", "registered_at_ms", "active",
      "owner_token", "fence_token", "lease_expires_at_ms",
    ]);
    expect(first.legacyCursor).toBe(50);

    await evictDurableObject(stub);
    const restored = await runInDurableObject(stub, async (_instance, state) => ({
      versions: state.storage.sql.exec(
        "SELECT version FROM schema_migrations ORDER BY version",
      ).toArray(),
      legacyCursor: await state.storage.get("sequence:" + SERIES_A),
      eventCount: state.storage.sql.exec(
        "SELECT COUNT(*) AS count FROM series_events WHERE series_key = ?",
        SERIES_A,
      ).one().count,
    }));

    expect(restored.versions).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }, { version: 5 }]);
    expect(restored.legacyCursor).toBe(50);
    expect(restored.eventCount).toBe(1);
  });

  it("deactivates ownerless legacy required consumers during the v4-to-v5 upgrade", async () => {
    const stub = coordinatorStub(SERIES_B);
    const result = await runInDurableObject(stub, async (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TABLE required_consumers");
      sql.exec(`
        CREATE TABLE required_consumers (
          series_key TEXT NOT NULL CHECK (length(series_key) BETWEEN 1 AND 128),
          consumer_id TEXT NOT NULL CHECK (length(consumer_id) BETWEEN 1 AND 128),
          generation_id TEXT NOT NULL CHECK (length(generation_id) BETWEEN 1 AND 128),
          registered_at_ms INTEGER NOT NULL CHECK (registered_at_ms >= 0),
          active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
          PRIMARY KEY (series_key, consumer_id)
        )
      `);
      sql.exec(
        "INSERT INTO required_consumers (series_key, consumer_id, generation_id, registered_at_ms, active) VALUES (?, ?, ?, ?, 1)",
        SERIES_B, "legacy-ownerless-consumer", "synthetic-v1", 10,
      );
      sql.exec("DELETE FROM schema_migrations WHERE version > 4");
      const version = applyDurableSchemaMigrations(state.storage, 100);
      const consumer = sql.exec(
        "SELECT active, owner_token, fence_token, lease_expires_at_ms FROM required_consumers WHERE series_key = ? AND consumer_id = ?",
        SERIES_B, "legacy-ownerless-consumer",
      ).toArray();
      return { version, consumer };
    });
    expect(result.version).toBe(5);
    expect(result.consumer).toEqual([{
      active: 0,
      owner_token: "",
      fence_token: 0,
      lease_expires_at_ms: 0,
    }]);
  });

  it("enforces atomic consumer lease acquisition, renewal, fencing, ACK ownership and release", async () => {
    const seeded = await emit(SERIES_A, 51);
    expect(seeded.status).toBe(200);
    const stub = coordinatorStub(SERIES_A);
    const result = await runInDurableObject(stub, async (_instance, state) => {
      const storage = state.storage;
      const event = storage.sql.exec(
        "SELECT event_digest FROM series_events WHERE series_key = ? AND sequence = 51", SERIES_A,
      ).one();
      const first = {
        seriesKey: SERIES_A, consumerId: "lease-test-consumer", generationId: "synthetic-v1",
        ownerToken: "a".repeat(64), leaseTtlMs: 5_000,
      };
      const acquired = registerRequiredConsumer(storage, first, 1_000);
      const sameOwner = registerRequiredConsumer(storage, first, 1_500);
      const collision = registerRequiredConsumer(storage, {
        ...first, ownerToken: "b".repeat(64),
      }, 2_000);
      const renewed = renewRequiredConsumerLease(storage, {
        ...first, fenceToken: acquired.fenceToken,
      }, 2_500);
      const takeover = registerRequiredConsumer(storage, {
        ...first, ownerToken: "b".repeat(64),
      }, renewed.leaseExpiresAtMs + 1);
      const staleAck = commitConsumerReceipt(storage, {
        seriesKey: SERIES_A, consumerId: first.consumerId, generationId: "synthetic-v1",
        ownerToken: first.ownerToken, fenceToken: acquired.fenceToken,
        sequence: 51, eventDigest: event.event_digest,
      }, renewed.leaseExpiresAtMs + 2);
      const acceptedAck = commitConsumerReceipt(storage, {
        seriesKey: SERIES_A, consumerId: first.consumerId, generationId: "synthetic-v1",
        ownerToken: "b".repeat(64), fenceToken: takeover.fenceToken,
        sequence: 51, eventDigest: event.event_digest,
      }, renewed.leaseExpiresAtMs + 3);
      const staleRelease = releaseRequiredConsumerLease(storage, {
        seriesKey: SERIES_A, consumerId: first.consumerId, generationId: "synthetic-v1",
        ownerToken: first.ownerToken, fenceToken: acquired.fenceToken,
      }, renewed.leaseExpiresAtMs + 4);
      const currentRelease = releaseRequiredConsumerLease(storage, {
        seriesKey: SERIES_A, consumerId: first.consumerId, generationId: "synthetic-v1",
        ownerToken: "b".repeat(64), fenceToken: takeover.fenceToken,
      }, renewed.leaseExpiresAtMs + 5);
      return { acquired, sameOwner, collision, renewed, takeover, staleAck, acceptedAck, staleRelease, currentRelease };
    });
    expect(result.acquired).toMatchObject({ registered: true, fenceToken: 1 });
    expect(result.sameOwner).toMatchObject({ registered: true, duplicate: true, fenceToken: 1 });
    expect(result.collision).toMatchObject({ registered: false, reason: "lease_held" });
    expect(result.renewed.renewed).toBe(true);
    expect(result.takeover).toMatchObject({ registered: true, fenceToken: 2 });
    expect(result.staleAck).toMatchObject({ accepted: false, reason: "lease_fenced" });
    expect(result.acceptedAck).toMatchObject({ accepted: true, committedCursor: "51" });
    expect(result.staleRelease).toBe(false);
    expect(result.currentRelease).toBe(true);
  });

  it("excludes expired leases from compaction retention and deactivates them", async () => {
    const seeded = await emit(SERIES_B, 51);
    expect(seeded.status).toBe(200);
    const stub = coordinatorStub(SERIES_B);
    const result = await runInDurableObject(stub, async (_instance, state) => {
      const storage = state.storage;
      const lease = registerRequiredConsumer(storage, {
        seriesKey: SERIES_B, consumerId: "expiring-consumer", generationId: "synthetic-v1",
        ownerToken: "c".repeat(64), leaseTtlMs: 5_000,
      }, 1_000);
      const compacted = compactDurableEvents(storage, SERIES_B, 51, lease.leaseExpiresAtMs + 1);
      const row = storage.sql.exec(
        "SELECT active, lease_expires_at_ms FROM required_consumers WHERE series_key = ? AND consumer_id = ?",
        SERIES_B, "expiring-consumer",
      ).one();
      return { lease, compacted, row };
    });
    expect(result.lease.registered).toBe(true);
    expect(result.compacted).toMatchObject({ compacted: false, reason: "required_consumer_registry_empty" });
    expect(result.row.active).toBe(0);
  });

  it("binds each WebSocket to its own lease and releases it on close", async () => {
    const [first, second] = await Promise.all([
      connectAuthenticated(SERIES_REPLAY),
      connectAuthenticated(SERIES_REPLAY),
    ]);
    const stub = coordinatorStub(SERIES_REPLAY);
    const before = await runInDurableObject(stub, async (_instance, state) => ({
      attachments: state.getWebSockets().map((socket) => socket.deserializeAttachment()),
      leases: state.storage.sql.exec(
        "SELECT consumer_id, owner_token, fence_token, active FROM required_consumers WHERE series_key = ?",
        SERIES_REPLAY,
      ).toArray(),
    }));
    expect(before.attachments).toHaveLength(2);
    expect(before.attachments[0].consumerId).not.toBe(before.attachments[1].consumerId);
    expect(before.attachments[0].ownerToken).not.toBe(before.attachments[1].ownerToken);
    expect(before.attachments.every((item) => item.fenceToken === 1 && item.leaseExpiresAtMs > Date.now())).toBe(true);
    expect(before.leases).toHaveLength(2);
    expect(before.leases.every((item) => item.active === 1)).toBe(true);

    const closePromise = nextClose(first.socket);
    first.socket.close(1000, "test close");
    await closePromise;
    const after = await runInDurableObject(stub, async (_instance, state) => (
      state.storage.sql.exec(
        "SELECT active FROM required_consumers WHERE series_key = ? ORDER BY consumer_id",
        SERIES_REPLAY,
      ).toArray()
    ));
    expect(after.map((item) => item.active).sort()).toEqual([0, 1]);
    expect(second.socket.readyState).toBe(1);
  });

  it("keeps the durable consumer identity and receipt across reconnect while fencing the old socket", async () => {
    const clientInstanceId = "android-installation-reconnect-01";
    const first = await connectAuthenticated(SERIES_RECONNECT, undefined, clientInstanceId);
    const stub = coordinatorStub(SERIES_RECONNECT);
    const firstLease = await runInDurableObject(stub, async (_instance, state) => (
      state.getWebSockets()[0].deserializeAttachment()
    ));

    const updatePromise = nextJsonMessage(first.socket);
    const emitted = await emit(SERIES_RECONNECT, 51);
    expect(emitted.status).toBe(200);
    const update = await updatePromise;
    const ackPromise = nextJsonMessage(first.socket);
    first.socket.send(JSON.stringify({
      type: "market_data.ack", version: 1, sequence: 51, eventDigest: update.digest,
    }));
    expect(await ackPromise).toMatchObject({
      type: "market_data.acknowledged", accepted: true, committedCursor: "51",
    });

    const receiptBefore = await runInDurableObject(stub, async (_instance, state) => (
      state.storage.sql.exec(
        "SELECT consumer_id, committed_sequence, receipt_version FROM consumer_receipts WHERE series_key = ?",
        SERIES_RECONNECT,
      ).toArray()
    ));
    expect(receiptBefore).toHaveLength(1);
    expect(receiptBefore[0].consumer_id).toBe(firstLease.consumerId);

    const closePromise = nextClose(first.socket);
    first.socket.close(1000, "simulate reconnect");
    await closePromise;

    const second = await connectAuthenticated(SERIES_RECONNECT, undefined, clientInstanceId, "51");
    const secondLease = await runInDurableObject(stub, async (_instance, state) => (
      state.getWebSockets().find((socket) => socket.deserializeAttachment().subscribed)
        .deserializeAttachment()
    ));
    const receiptAfter = await runInDurableObject(stub, async (_instance, state) => (
      state.storage.sql.exec(
        "SELECT consumer_id, committed_sequence, receipt_version FROM consumer_receipts WHERE series_key = ?",
        SERIES_RECONNECT,
      ).toArray()
    ));

    expect(secondLease.consumerId).toBe(firstLease.consumerId);
    expect(secondLease.ownerToken).not.toBe(firstLease.ownerToken);
    expect(secondLease.fenceToken).toBe(firstLease.fenceToken + 1);
    expect(receiptAfter).toEqual(receiptBefore);
    second.socket.close(1000, "test complete");
  });

  it("withholds fan-out and rejects heartbeat after a socket lease is fenced by a successor", async () => {
    const client = await connectAuthenticated(SERIES_REPLAY);
    const stub = coordinatorStub(SERIES_REPLAY);
    const attachment = await runInDurableObject(stub, async (_instance, state) => {
      const [serverSocket] = state.getWebSockets();
      return serverSocket.deserializeAttachment();
    });
    await runInDurableObject(stub, async (_instance, state) => {
      state.storage.sql.exec(
        "UPDATE required_consumers SET owner_token = ?, fence_token = fence_token + 1 " +
        "WHERE series_key = ? AND consumer_id = ?",
        "d".repeat(64), SERIES_REPLAY, attachment.consumerId,
      );
    });
    const emitted = await emit(SERIES_REPLAY, 51);
    expect(emitted.status).toBe(200);
    expect(emitted.payload.delivered).toBe(0);
    const closePromise = nextClose(client.socket);
    client.socket.send("ping");
    expect((await closePromise).code).toBe(4408);
  });

  it("renews the active socket lease on ping and binds ACK to that lease", async () => {
    const client = await connectAuthenticated(SERIES_A);
    const stub = coordinatorStub(SERIES_A);
    const before = await runInDurableObject(stub, async (_instance, state) => (
      state.getWebSockets()[0].deserializeAttachment()
    ));
    const pongPromise = nextJsonMessage(client.socket);
    client.socket.send(JSON.stringify({ type: "ping" }));
    expect(await pongPromise).toMatchObject({ type: "market_data.pong" });
    const afterPing = await runInDurableObject(stub, async (_instance, state) => (
      state.getWebSockets()[0].deserializeAttachment()
    ));
    expect(afterPing.leaseExpiresAtMs).toBeGreaterThanOrEqual(before.leaseExpiresAtMs);

    const updatePromise = nextJsonMessage(client.socket);
    const emitted = await emit(SERIES_A, 51);
    expect(emitted.status).toBe(200);
    const update = await updatePromise;
    const ackPromise = nextJsonMessage(client.socket);
    client.socket.send(JSON.stringify({
      type: "market_data.ack", version: 1, sequence: 51, eventDigest: update.digest,
    }));
    expect(await ackPromise).toMatchObject({
      type: "market_data.acknowledged", accepted: true, committedCursor: "51",
    });
    const receipt = await runInDurableObject(stub, async (_instance, state) => ({
      rows: state.storage.sql.exec(
        "SELECT committed_sequence FROM consumer_receipts WHERE series_key = ?", SERIES_A,
      ).toArray(),
      attachment: state.getWebSockets()[0].deserializeAttachment(),
    }));
    expect(receipt.rows).toEqual([{ committed_sequence: 51 }]);
    expect(receipt.attachment.leaseExpiresAtMs).toBeGreaterThan(Date.now());
  });

  it("upgrades an existing v2 identity row to v4 without changing its canonical identity", async () => {
    const stub = coordinatorStub(SERIES_B);
    const series = canonicalSeries(SERIES_B);
    await runInDurableObject(stub, async (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec("DROP TRIGGER IF EXISTS series_identity_immutable_update");
      sql.exec("ALTER TABLE series_identity DROP COLUMN identity_digest");
      sql.exec("DELETE FROM schema_migrations WHERE version >= 3");
      sql.exec(
        "INSERT INTO series_identity (series_key, identity_json, created_at_ms) VALUES (?, ?, ?)",
        SERIES_B, JSON.stringify(series), 1,
      );
      sql.exec(`
        CREATE TRIGGER series_identity_immutable_update
        BEFORE UPDATE ON series_identity BEGIN
          SELECT RAISE(ABORT, 'series identity is immutable');
        END
      `);
    });

    const result = await runInDurableObject(stub, async (_instance, state) => {
      const version = applyDurableSchemaMigrations(state.storage, 2);
      const hydrated = await registerCanonicalSeriesIdentity(state.storage, series, 3);
      const row = state.storage.sql.exec(
        "SELECT identity_json, identity_digest FROM series_identity WHERE series_key = ?",
        SERIES_B,
      ).toArray();
      return { version, hydrated, row };
    });
    expect(result.version).toBe(5);
    expect(result.hydrated).toBe(true);
    expect(JSON.parse(result.row[0].identity_json)).toEqual(series);
    expect(result.row[0].identity_digest).toMatch(/^[0-9a-f]{64}$/);
    await runInDurableObject(stub, async (_instance, state) => {
      expect(() => state.storage.sql.exec(
        "UPDATE series_identity SET identity_json = ? WHERE series_key = ?",
        "{}", SERIES_B,
      )).toThrow();
    });
  });

  it("registers canonical identity on snapshot before any event and rejects conflicting snapshots", async () => {
    const stub = coordinatorStub(SERIES_A);
    const series = canonicalSeries(SERIES_A);
    const first = await stub.fetch("https://series.internal/internal/snapshot", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ series }),
    });
    expect(first.status).toBe(200);
    const identity = await runInDurableObject(stub, async (_instance, state) =>
      state.storage.sql.exec(
        "SELECT identity_json, identity_digest FROM series_identity WHERE series_key = ?",
        SERIES_A,
      ).toArray()
    );
    expect(identity).toHaveLength(1);
    expect(JSON.parse(identity[0].identity_json)).toEqual(series);
    const digestBytes = await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(identity[0].identity_json),
    );
    const digest = Array.from(new Uint8Array(digestBytes), (value) =>
      value.toString(16).padStart(2, "0")
    ).join("");
    expect(identity[0].identity_digest).toBe(digest);
    const conflicting = { ...series, instrumentId: 999 };
    const conflict = await stub.fetch("https://series.internal/internal/snapshot", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ series: conflicting }),
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: "series_identity_conflict" });
    const state = await runInDurableObject(stub, async (_instance, durable) => ({
      identities: durable.storage.sql.exec(
        "SELECT COUNT(*) AS count FROM series_identity WHERE series_key = ?", SERIES_A,
      ).one().count,
      highWaterRows: durable.storage.sql.exec(
        "SELECT COUNT(*) AS count FROM series_state WHERE series_key = ?", SERIES_A,
      ).one().count,
    }));
    expect(state).toEqual({ identities: 1, highWaterRows: 0 });
  });

  it("persists canonical event bytes and high-water atomically and rejects identity mutation", async () => {
    const seriesKey = "synthetic:DEMO:ATOMIC:1m";
    const first = await emit(seriesKey, 51);
    expect(first.status).toBe(200);
    expect(first.payload).toMatchObject({ accepted: true, duplicate: false, sequence: "51" });
    const stub = coordinatorStub(seriesKey);
    const stored = await runInDurableObject(stub, async (_instance, state) => ({
      state: state.storage.sql.exec(
        "SELECT generation_id, high_water, retention_floor FROM series_state WHERE series_key = ?", seriesKey,
      ).toArray(),
      events: state.storage.sql.exec(
        "SELECT sequence, event_digest, payload FROM series_events WHERE series_key = ? ORDER BY sequence", seriesKey,
      ).toArray(),
      identity: state.storage.sql.exec(
        "SELECT identity_json FROM series_identity WHERE series_key = ?", seriesKey,
      ).toArray(),
    }));
    expect(stored.state).toEqual([{ generation_id: "synthetic-v1", high_water: 51, retention_floor: 50 }]);
    expect(stored.events).toHaveLength(1);
    expect(JSON.parse(stored.events[0].payload)).toMatchObject({
      type: "market_data.ohlcv.update", sequence: 51, digest: stored.events[0].event_digest,
      series: { seriesKey },
    });
    expect(stored.identity).toHaveLength(1);
    const changedIdentity = canonicalSeries(seriesKey);
    changedIdentity.instrumentId = 999;
    const conflict = await workerFetch("/__proof/emit", {
      method: "POST", headers: workerHeaders(),
      body: JSON.stringify({
        seriesKey, sequence: "52", series: changedIdentity, emittedAtNs: "1800000000000000002",
      }),
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: "series_identity_conflict" });
    const unchanged = await runInDurableObject(stub, async (_instance, state) => ({
      highWater: state.storage.sql.exec(
        "SELECT high_water FROM series_state WHERE series_key = ?", seriesKey,
      ).one().high_water,
      eventCount: state.storage.sql.exec(
        "SELECT COUNT(*) AS count FROM series_events WHERE series_key = ?", seriesKey,
      ).one().count,
    }));
    expect(unchanged).toEqual({ highWater: 51, eventCount: 1 });
  });

  it("fans out only to authenticated sockets for the exact series", async () => {
    const [first, second, otherSeries] = await Promise.all([
      connectAuthenticated(SERIES_A),
      connectAuthenticated(SERIES_A),
      connectAuthenticated(SERIES_B),
    ]);

    const firstUpdatePromise = nextJsonMessage(first.socket);
    const secondUpdatePromise = nextJsonMessage(second.socket);
    const result = await emit(SERIES_A, 51);

    expect(result.status).toBe(200);
    expect(result.payload).toMatchObject({
      accepted: true,
      sequence: "51",
      delivered: 2,
    });

    const [firstUpdate, secondUpdate] = await Promise.all([
      firstUpdatePromise,
      secondUpdatePromise,
    ]);
    expect(firstUpdate).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 51,
      cursor: "51",
      provenance: { mode: "synthetic", dataStatus: "synthetic_only", providerConnected: false },
    });
    expect(secondUpdate).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 51,
      cursor: "51",
      provenance: { mode: "synthetic", dataStatus: "synthetic_only", providerConnected: false },
    });
    expect(otherSeries.socket.readyState).toBe(1);
  });

  it("anchors the snapshot at the latest cursor before accepting subsequent live updates", async () => {
    const ticket = await issueTicket(SERIES_A);
    const beforeAuthentication = await emit(SERIES_A, 51);
    expect(beforeAuthentication.status).toBe(200);
    expect(beforeAuthentication.payload).toMatchObject({
      accepted: true,
      sequence: "51",
      delivered: 0,
    });

    const socket = await openSocket(SERIES_A);
    const statusPromise = nextJsonMessage(socket);
    socket.send(JSON.stringify({ type: "auth", ticket }));
    const status = await statusPromise;
    expect(status.type).toBe("market_data.status");
    const snapshotPromise = nextJsonMessage(socket);
    socket.send(JSON.stringify({
      type: "market_data.subscribe", version: 1, series: canonicalSeries(SERIES_A),
    }));
    const snapshot = await snapshotPromise;

    expect(snapshot).toMatchObject({
      type: "market_data.ohlcv.snapshot",
      highWaterCursor: "51",
      provenance: { dataStatus: "synthetic_only" },
    });
    expect(snapshot.bars).toHaveLength(50);
    expect(snapshot.bars[0].sequence).toBe(2);
    expect(snapshot.bars.at(-1).sequence).toBe(51);

    const nextUpdatePromise = nextJsonMessage(socket);
    const next = await emit(SERIES_A, 52);
    expect(next.status).toBe(200);
    expect(next.payload).toMatchObject({
      accepted: true,
      sequence: "52",
      delivered: 1,
    });
    expect(await nextUpdatePromise).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 52,
      cursor: "52",
    });
  });

  it("requires a fresh canonical snapshot when a resume cursor is supplied", async () => {
    const ticket = await issueTicket(SERIES_A);
    const socket = await openSocket(SERIES_A);
    const statusPromise = nextJsonMessage(socket);
    socket.send(JSON.stringify({ type: "auth", ticket }));
    expect((await statusPromise).type).toBe("market_data.status");

    const resnapshotPromise = nextJsonMessage(socket);
    socket.send(JSON.stringify({
      type: "market_data.subscribe",
      version: 1,
      cursor: "49",
      series: canonicalSeries(SERIES_A),
    }));
    const instruction = await resnapshotPromise;
    expect(instruction).toMatchObject({
      type: "market_data.ohlcv.resnapshot_required",
      reason: "retention_expired",
      snapshotCursor: "50",
    });
    const snapshot = await nextJsonMessage(socket);
    expect(snapshot).toMatchObject({
      type: "market_data.ohlcv.snapshot",
      highWaterCursor: "50",
      cursor: "50",
    });
  });

  it("rejects non-canonical resume cursors with a stable protocol error", async () => {
    const ticket = await issueTicket(SERIES_A);
    const socket = await openSocket(SERIES_A);
    const statusPromise = nextJsonMessage(socket);
    socket.send(JSON.stringify({ type: "auth", ticket }));
    await statusPromise;
    const errorPromise = nextJsonMessage(socket);
    socket.send(JSON.stringify({
      type: "market_data.subscribe",
      version: 1,
      cursor: "050",
      series: canonicalSeries(SERIES_A),
    }));
    expect(await errorPromise).toMatchObject({
      type: "market_data.error",
      version: 1,
      code: "cursor_invalid",
      retryable: false,
    });
  });

  it("consumes a WebSocket ticket once in Durable Object storage", async () => {
    const ticket = await issueTicket(SERIES_REPLAY);
    await connectAuthenticated(SERIES_REPLAY, ticket);

    const replaySocket = await openSocket(SERIES_REPLAY);
    const closedPromise = nextClose(replaySocket);
    replaySocket.send(JSON.stringify({ type: "auth", ticket }));

    const closed = await closedPromise;
    expect(closed.code).toBe(4401);
  });

  it("allows exactly one winner when two sockets race to consume the same ticket", async () => {
    const ticket = await issueTicket(SERIES_REPLAY);
    const firstSocket = await openSocket(SERIES_REPLAY);
    const secondSocket = await openSocket(SERIES_REPLAY);

    // Install both observers before sending either authentication frame so a
    // fast Durable Object response cannot escape the test harness.
    const observe = (socket) => nextJsonMessage(socket).then(
      (message) => ({ kind: "message", message, socket }),
      (error) => ({ kind: "closed", error }),
    );
    const firstOutcome = observe(firstSocket);
    const secondOutcome = observe(secondSocket);

    firstSocket.send(JSON.stringify({ type: "auth", ticket }));
    secondSocket.send(JSON.stringify({ type: "auth", ticket }));

    const outcomes = await Promise.all([firstOutcome, secondOutcome]);
    const accepted = outcomes.filter((outcome) => outcome.kind === "message");
    const rejected = outcomes.filter((outcome) => outcome.kind === "closed");

    expect(accepted).toHaveLength(1);
    expect(accepted[0].message).toMatchObject({
      type: "market_data.status",
      providerConnected: false,
    });
    const acceptedSocket = accepted[0].socket;
    const snapshotPromise = nextJsonMessage(acceptedSocket);
    acceptedSocket.send(JSON.stringify({
      type: "market_data.subscribe", version: 1, series: canonicalSeries(SERIES_REPLAY),
    }));
    expect(await snapshotPromise).toMatchObject({
      type: "market_data.ohlcv.snapshot",
      streamId: `synthetic:${SERIES_REPLAY}`,
      highWaterCursor: "50",
    });
    expect(rejected).toHaveLength(1);
    expect(rejected[0].error.message).toMatch(/WebSocket closed before the expected message/);
  });

  it("restores serialized socket identity and resumes messages after DO eviction", async () => {
    const client = await connectAuthenticated(SERIES_HIBERNATE);
    const stub = coordinatorStub(SERIES_HIBERNATE);

    await evictDurableObject(stub);

    const restoredAttachments = await runInDurableObject(stub, async (_instance, state) => (
      state.getWebSockets().map((socket) => socket.deserializeAttachment())
    ));
    expect(restoredAttachments).toHaveLength(1);
    expect(restoredAttachments[0]).toMatchObject({
      authorized: true,
      seriesKey: SERIES_HIBERNATE,
      subject: "synthetic-proof-subject",
      consumerId: expect.stringMatching(/^ws:[0-9a-f]{64}$/),
      ownerToken: expect.stringMatching(/^[0-9a-f]{64}$/),
      fenceToken: 1,
      leaseExpiresAtMs: expect.any(Number),
    });

    const pongPromise = nextJsonMessage(client.socket);
    client.socket.send(JSON.stringify({ type: "ping" }));
    expect(await pongPromise).toMatchObject({ type: "market_data.pong", version: 1 });
  });

  it("restores every authenticated socket attachment after Durable Object eviction", async () => {
    const [first, second] = await Promise.all([
      connectAuthenticated(SERIES_HIBERNATE),
      connectAuthenticated(SERIES_HIBERNATE),
    ]);
    const stub = coordinatorStub(SERIES_HIBERNATE);

    await evictDurableObject(stub);

    const attachments = await runInDurableObject(stub, async (_instance, state) => (
      state.getWebSockets().map((socket) => socket.deserializeAttachment())
    ));
    expect(attachments).toHaveLength(2);
    expect(attachments.every((attachment) => (
      attachment.authorized === true &&
      attachment.seriesKey === SERIES_HIBERNATE &&
      attachment.subject === "synthetic-proof-subject" &&
      attachment.snapshotWatermark === 50
    ))).toBe(true);

    const firstPong = nextJsonMessage(first.socket);
    const secondPong = nextJsonMessage(second.socket);
    first.socket.send(JSON.stringify({ type: "ping" }));
    second.socket.send(JSON.stringify({ type: "ping" }));
    expect(await Promise.all([firstPong, secondPong])).toEqual([
      expect.objectContaining({ type: "market_data.pong", version: 1 }),
      expect.objectContaining({ type: "market_data.pong", version: 1 }),
    ]);
    expect((await Promise.all([firstPong, secondPong])).every((pong) =>
      typeof pong.serverTimeNs === "string" && /^\d{1,32}$/.test(pong.serverTimeNs)
    )).toBe(true);
  });

  it("lazily expires and releases an authenticated lease during an unrelated lifecycle alarm", async () => {
    const client = await connectAuthenticated(SERIES_ALARM);
    // An unauthenticated socket keeps the DO's bounded authentication alarm scheduled.
    const unauthenticatedSocket = await openSocket(SERIES_ALARM);
    const stub = coordinatorStub(SERIES_ALARM);
    await runInDurableObject(stub, async (_instance, state) => {
      const serverSocket = state.getWebSockets().find((socket) => (
        socket.deserializeAttachment().authorized === true
      ));
      expect(serverSocket).toBeDefined();
      const attachment = serverSocket.deserializeAttachment();
      serverSocket.serializeAttachment({ ...attachment, leaseExpiresAtMs: Date.now() - 1 });
      state.storage.sql.exec(
        "UPDATE required_consumers SET lease_expires_at_ms = ? WHERE series_key = ? AND consumer_id = ?",
        Date.now() - 1, SERIES_ALARM, attachment.consumerId,
      );
      expect(await state.storage.getAlarm()).not.toBeNull();
    });
    const closedPromise = nextClose(client.socket);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await closedPromise).code).toBe(4408);
    expect(unauthenticatedSocket.readyState).toBe(1);
    const rows = await runInDurableObject(stub, async (_instance, state) => (
      state.storage.sql.exec(
        "SELECT active FROM required_consumers WHERE series_key = ?", SERIES_ALARM,
      ).toArray()
    ));
    expect(rows).toEqual([{ active: 0 }]);
  });

  it("does not schedule a background alarm for an authorized lease by itself", async () => {
    const client = await connectAuthenticated(SERIES_ALARM);
    const stub = coordinatorStub(SERIES_ALARM);
    const alarm = await runInDurableObject(stub, async (_instance, state) => state.storage.getAlarm());
    expect(alarm).toBeNull();

    const pongPromise = nextJsonMessage(client.socket);
    client.socket.send(JSON.stringify({ type: "ping" }));
    expect(await pongPromise).toMatchObject({ type: "market_data.pong", version: 1 });
    expect(client.socket.readyState).toBe(1);
  });

  it("runs the real Durable Object alarm and closes an expired unauthenticated socket", async () => {
    const socket = await openSocket(SERIES_ALARM);
    const stub = coordinatorStub(SERIES_ALARM);

    await runInDurableObject(stub, async (_instance, state) => {
      const [serverSocket] = state.getWebSockets();
      expect(serverSocket).toBeDefined();
      const attachment = serverSocket.deserializeAttachment();
      serverSocket.serializeAttachment({
        ...attachment,
        connectedAt: Date.now() - proofLimits.unauthenticatedSocketTtlMs - 1,
      });
    });

    const closedPromise = nextClose(socket);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const closed = await closedPromise;
    expect(closed.code).toBe(4408);
  });
  it("does not expire an authenticated socket when the authentication alarm runs", async () => {
    const client = await connectAuthenticated(SERIES_ALARM);
    // A pending unauthenticated socket keeps the authentication alarm scheduled.
    const unauthenticatedSocket = await openSocket(SERIES_ALARM);
    const stub = coordinatorStub(SERIES_ALARM);

    await runInDurableObject(stub, async (_instance, state) => {
      const sockets = state.getWebSockets();
      expect(sockets).toHaveLength(2);
      for (const serverSocket of sockets) {
        const attachment = serverSocket.deserializeAttachment();
        serverSocket.serializeAttachment({
          ...attachment,
          connectedAt: Date.now() - proofLimits.unauthenticatedSocketTtlMs - 1,
        });
      }
    });

    const unauthenticatedClose = nextClose(unauthenticatedSocket);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect((await unauthenticatedClose).code).toBe(4408);

    const pongPromise = nextJsonMessage(client.socket);
    client.socket.send(JSON.stringify({ type: "ping" }));
    expect(await pongPromise).toMatchObject({ type: "market_data.pong", version: 1 });
    expect(client.socket.readyState).toBe(1);
  });

  it("binds tickets to one exact series without consuming them on a wrong-series attempt", async () => {
    const ticket = await issueTicket(SERIES_A);
    const wrongSeriesSocket = await openSocket(SERIES_B);
    const rejectedPromise = nextClose(wrongSeriesSocket);
    wrongSeriesSocket.send(JSON.stringify({ type: "auth", ticket }));

    const rejected = await rejectedPromise;
    expect(rejected.code).toBe(4401);

    const validClient = await connectAuthenticated(SERIES_A, ticket);
    expect(validClient.snapshot).toMatchObject({
      type: "market_data.ohlcv.snapshot",
      streamId: `synthetic:${SERIES_A}`,
      highWaterCursor: "50",
    });
  });

  it("serializes concurrent duplicate cursor submissions before fan-out", async () => {
    const seriesKey = "synthetic:DEMO:CONCURRENT:1m";
    const client = await connectAuthenticated(seriesKey);
    const updatePromise = nextJsonMessage(client.socket);

    const results = await Promise.all([
      emit(seriesKey, 51),
      emit(seriesKey, 51),
    ]);
    const accepted = results.filter((result) => result.status === 200);
    const rejected = results.filter((result) => result.status === 409);
    expect(accepted).toHaveLength(2);
    expect(accepted.map((result) => result.payload.delivered).sort()).toEqual([0, 1]);
    expect(accepted.some((result) => result.payload.duplicate === true)).toBe(true);
    expect(rejected).toHaveLength(0);
    expect(await updatePromise).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 51,
      cursor: "51",
    });

    const nextUpdatePromise = nextJsonMessage(client.socket);
    const contiguous = await emit(seriesKey, 52);
    expect(contiguous.status).toBe(200);
    expect(contiguous.payload).toMatchObject({
      accepted: true,
      sequence: "52",
      delivered: 1,
    });
    expect(await nextUpdatePromise).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 52,
      cursor: "52",
    });
  });

  it("rejects duplicate and skipped cursors without fan-out, then accepts the next contiguous cursor", async () => {
    const seriesKey = "synthetic:DEMO:SEQUENCE:1m";
    const client = await connectAuthenticated(seriesKey);

    const firstUpdatePromise = nextJsonMessage(client.socket);
    const first = await emit(seriesKey, 51);
    expect(first.status).toBe(200);
    expect(first.payload).toMatchObject({ accepted: true, sequence: "51", delivered: 1 });
    expect(await firstUpdatePromise).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 51,
      cursor: "51",
    });

    const duplicate = await emit(seriesKey, 51);
    expect(duplicate.status).toBe(200);
    expect(duplicate.payload).toMatchObject({ accepted: true, duplicate: true, sequence: "51", delivered: 0 });
    const changedTimestamp = await emit(seriesKey, 51, "1800000000000000999");
    expect(changedTimestamp.status).toBe(409);
    expect(changedTimestamp.payload).toMatchObject({ error: "sequence_conflict" });

    const skipped = await emit(seriesKey, 53);
    expect(skipped.status).toBe(409);
    expect(skipped.payload).toMatchObject({ error: "sequence_conflict" });

    await expect(nextJsonMessage(client.socket, 150)).rejects.toThrow(
      "Timed out waiting for a Durable Object WebSocket message.",
    );

    const nextUpdatePromise = nextJsonMessage(client.socket);
    const nextContiguous = await emit(seriesKey, 52);
    expect(nextContiguous.status).toBe(200);
    expect(nextContiguous.payload).toMatchObject({
      accepted: true,
      sequence: "52",
      delivered: 1,
    });
    expect(await nextUpdatePromise).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 52,
      cursor: "52",
    });
  });


  it("replays the committed event after Durable Object eviction and reconstruction", async () => {
    const seriesKey = "synthetic:DEMO:EVICTION:1m";
    const emitted = await emit(seriesKey, 51);
    expect(emitted.status).toBe(200);
    expect(emitted.payload).toMatchObject({
      accepted: true,
      duplicate: false,
      sequence: "51",
    });

    const stub = coordinatorStub(seriesKey);
    await evictDurableObject(stub);

    const persisted = await runInDurableObject(stub, async (_instance, state) => ({
      state: state.storage.sql.exec(
        "SELECT generation_id, high_water, retention_floor FROM series_state WHERE series_key = ?",
        seriesKey,
      ).toArray(),
      events: state.storage.sql.exec(
        "SELECT sequence, event_digest, payload FROM series_events WHERE series_key = ? ORDER BY sequence",
        seriesKey,
      ).toArray(),
    }));

    expect(persisted.state).toEqual([{
      generation_id: "synthetic-v1",
      high_water: 51,
      retention_floor: 50,
    }]);
    expect(persisted.events).toHaveLength(1);
    expect(JSON.parse(persisted.events[0].payload)).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 51,
      cursor: "51",
      digest: persisted.events[0].event_digest,
      series: { seriesKey },
    });

    const ticket = await issueTicket(seriesKey);
    const socket = await openSocket(seriesKey);
    const statusPromise = nextJsonMessage(socket);
    socket.send(JSON.stringify({ type: "auth", ticket }));
    expect(await statusPromise).toMatchObject({
      type: "market_data.status",
      providerConnected: false,
      liveProviderEnabled: false,
    });

    const replayStartedPromise = nextJsonMessage(socket);
    socket.send(JSON.stringify({
      type: "market_data.subscribe",
      version: 1,
      cursor: "50",
      series: canonicalSeries(seriesKey),
    }));
    expect(await replayStartedPromise).toMatchObject({
      type: "market_data.ohlcv.replay_started",
      fromCursor: "50",
      throughCursor: "51",
      count: 1,
    });
    expect(await nextJsonMessage(socket)).toMatchObject({
      type: "market_data.ohlcv.update",
      sequence: 51,
      cursor: "51",
      digest: persisted.events[0].event_digest,
    });
    expect(await nextJsonMessage(socket)).toMatchObject({
      type: "market_data.ohlcv.replay_complete",
      cursor: "51",
      throughSequence: 51,
      count: 1,
    });
  });

  it("keeps SQLite authoritative after bootstrap when legacy KV becomes corrupt", async () => {
    const seriesKey = "synthetic:DEMO:LEGACYRECOVERY:1m";
    const stub = coordinatorStub(seriesKey);
    await runInDurableObject(stub, async (_instance, state) => {
      await state.storage.put("sequence:" + seriesKey, 77);
    });

    const first = await emit(seriesKey, 78);
    expect(first.status).toBe(200);
    expect(first.payload).toMatchObject({ accepted: true, sequence: "78" });

    await runInDurableObject(stub, async (_instance, state) => {
      await state.storage.put("sequence:" + seriesKey, -1);
    });
    const second = await emit(seriesKey, 79);
    expect(second.status).toBe(200);
    expect(second.payload).toMatchObject({ accepted: true, sequence: "79" });

    await evictDurableObject(stub);
    const persisted = await runInDurableObject(stub, async (_instance, state) => ({
      state: state.storage.sql.exec(
        "SELECT high_water FROM series_state WHERE series_key = ?", seriesKey,
      ).toArray(),
      legacyCursor: await state.storage.get("sequence:" + seriesKey),
    }));
    expect(persisted.state).toEqual([{ high_water: 79 }]);
    expect(persisted.legacyCursor).toBe(-1);
  });

});
