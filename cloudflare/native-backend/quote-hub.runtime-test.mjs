import { env, exports } from "cloudflare:workers";
import { BiquoteQuoteHub } from "./quote-hub.mjs";
import { applyD1Migrations, reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CANONICAL_ID = "11111111-1111-4111-8111-111111111111";
const sockets = new Set();

// reset() clears the isolated D1 database after every test. Apply the schema
// after each reset rather than once in beforeAll, or later tests see no tables.
beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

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
      reject(new Error("Timed out waiting for native quote-hub message"));
    }, timeoutMs);
    const onMessage = event => {
      cleanup();
      try { resolve(JSON.parse(String(event.data))); }
      catch (error) { reject(error); }
    };
    const onClose = event => {
      cleanup();
      reject(new Error(`Quote socket closed before message (code ${event.code})`));
    };
    const onError = () => {
      cleanup();
      reject(new Error("Native quote-hub socket errored"));
    };
    socket.addEventListener("message", onMessage, { once: true });
    socket.addEventListener("close", onClose, { once: true });
    socket.addEventListener("error", onError, { once: true });
  });
}

afterEach(async () => {
  for (const socket of sockets) {
    try { socket.close(1000, "native quote-hub test cleanup"); } catch {}
  }
  sockets.clear();
  await reset();
});

describe("native BIQUOTE Durable Object runtime", () => {
  it("routes an actual Durable Object WebSocket and rejects provider auth while source approval is OFF", async () => {
    expect(env.BIQUOTE_SOURCE_APPROVED).toBe("false");

    const response = await exports.default.fetch(new Request(
      `https://native.test/ws/biquote-quotes?canonicalInstrumentId=${CANONICAL_ID}`,
      { headers: { Upgrade: "websocket" } },
    ), env);

    expect(response.status).toBe(101);
    expect(response.webSocket).toBeDefined();
    const socket = response.webSocket;
    socket.accept();
    sockets.add(socket);

    const messagePromise = nextMessage(socket);
    socket.send(JSON.stringify({
      type: "auth",
      ticket: "a".repeat(64),
      quoteIdentity: {
        provider: "biquote",
        dataset: "INDICATIVE",
        venue: "forex",
        canonicalInstrumentId: CANONICAL_ID,
      },
    }));

    await expect(messagePromise).resolves.toMatchObject({
      type: "market_data.quote.error",
      version: 1,
      code: "provider_not_approved",
      retryable: false,
    });
  });

  it("registers an isolated MPOFAE control socket and disconnects only the requested subject", async () => {
    const id = env.QUOTE_HUB.idFromName("biquote:indicative:global");
    const stub = env.QUOTE_HUB.get(id);
    const response = await stub.fetch("https://quote-hub.internal/internal/mpofae-control", {
      method: "GET",
      headers: {
        Upgrade: "websocket",
        "X-Session-Subject": "runtime_user_a",
        "X-Session-Id": "11111111-1111-4111-8111-111111111111",
        "X-Session-Providers": JSON.stringify(["lighter", "hibachi"]),
      },
    });
    expect(response.status).toBe(101);
    const client = response.webSocket;
    expect(client).toBeDefined();
    client.accept();
    client.addEventListener("message", event => {
      const message = JSON.parse(String(event.data));
      if (message.type === "stop") {
        client.send(JSON.stringify({
          type: "stopped",
          requestId: message.requestId,
          confirmed: true,
        }));
      }
    });

    const duplicateResponse = await stub.fetch("https://quote-hub.internal/internal/mpofae-control", {
      method: "GET",
      headers: {
        Upgrade: "websocket",
        "X-Session-Subject": "runtime_user_a",
        "X-Session-Id": "33333333-3333-4333-8333-333333333333",
        "X-Session-Providers": JSON.stringify(["lighter"]),
      },
    });
    expect(duplicateResponse.status).toBe(409);

    const otherResponse = await stub.fetch("https://quote-hub.internal/internal/mpofae-control", {
      method: "GET",
      headers: {
        Upgrade: "websocket",
        "X-Session-Subject": "runtime_user_b",
        "X-Session-Id": "22222222-2222-4222-8222-222222222222",
        "X-Session-Providers": JSON.stringify(["alcor_exchange"]),
      },
    });
    expect(otherResponse.status).toBe(101);
    const otherClient = otherResponse.webSocket;
    otherClient.accept();

    const stopped = await stub.fetch("https://quote-hub.internal/internal/disconnect-subject", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subject: "runtime_user_a", mode: "mpofae" }),
    });
    expect(stopped.status).toBe(200);
    await expect(stopped.json()).resolves.toMatchObject({
      subjectId: "runtime_user_a",
      mode: "mpofae",
      shutdownConfirmed: true,
      disconnectedSessions: 1,
      remainingSessions: 0,
    });
    expect(otherClient.readyState).toBe(1);
    otherClient.close();
  });

  it("keeps the shared Server Master default OFF in the real local D1 binding", async () => {
    const row = await env.DB.prepare(
      "SELECT enabled, revision, updated_by FROM websocket_server_control WHERE id = 1",
    ).first();

    expect(row).toEqual({
      enabled: 0,
      revision: 1,
      updated_by: "system-default-off",
    });
  });

  it("fences stale active-hub lease cleanup after a newer owner takes over", async () => {
    const canonicalId = "22222222-2222-4222-8222-222222222222";
    await env.DB.prepare(
      "INSERT INTO instruments (canonical_id, asset_class, instrument_type, symbol, name, venue, " +
      "is_active, created_at_ms, updated_at_ms) VALUES (?, 'forex', 'spot', 'EURUSD', " +
      "'Euro / US Dollar', 'forex', 1, 1, 1)",
    ).bind(canonicalId).run();

    await env.DB.prepare(
      "INSERT INTO active_quote_hubs (id, canonical_id, updated_at_ms, lease_token) VALUES (1, ?, 1, ?)",
    ).bind(canonicalId, "old-owner-token").run();

    await env.DB.prepare(
      "UPDATE active_quote_hubs SET lease_token = ?, updated_at_ms = 2 WHERE id = 1",
    ).bind("new-owner-token").run();

    await env.DB.prepare(
      "DELETE FROM active_quote_hubs WHERE canonical_id = ? AND lease_token = ?",
    ).bind(canonicalId, "old-owner-token").run();

    const lease = await env.DB.prepare(
      "SELECT canonical_id, lease_token FROM active_quote_hubs WHERE id = 1",
    ).first();
    expect(lease).toEqual({
      canonical_id: canonicalId,
      lease_token: "new-owner-token",
    });
  });

  it("fences stale provider-scoped global hub lease cleanup", async () => {
    await env.DB.prepare(
      "INSERT INTO provider_hub_leases (hub_key, lease_token, updated_at_ms) VALUES (?, ?, ?)",
    ).bind("biquote:indicative:global", "old-owner-token", 1).run();

    await env.DB.prepare(
      "UPDATE provider_hub_leases SET lease_token = ?, updated_at_ms = ? WHERE hub_key = ?",
    ).bind("new-owner-token", 2, "biquote:indicative:global").run();

    await env.DB.prepare(
      "DELETE FROM provider_hub_leases WHERE hub_key = ? AND lease_token = ?",
    ).bind("biquote:indicative:global", "old-owner-token").run();

    const lease = await env.DB.prepare(
      "SELECT hub_key, lease_token FROM provider_hub_leases WHERE hub_key = ?",
    ).bind("biquote:indicative:global").first();
    expect(lease).toEqual({
      hub_key: "biquote:indicative:global",
      lease_token: "new-owner-token",
    });
  });

  it("cleans up and verifies a persisted lease token when in-memory lease state is empty", async () => {
    const calls = [];
    let storedLease = {
      hubKey: "biquote:indicative:global",
      leaseToken: "persisted-owner-token",
    };
    let deletedStorageKey = false;
    let databaseLeasePresent = true;
    const hub = Object.create(BiquoteQuoteHub.prototype);
    hub.quoteIdentity = null;
    hub.hubKey = null;
    hub.leaseToken = null;
    hub.ctx = {
      storage: {
        get: async key => key === "activeHubLease" ? storedLease : undefined,
        delete: async key => {
          expect(key).toBe("activeHubLease");
          deletedStorageKey = true;
          storedLease = undefined;
        },
      },
    };
    hub.env = {
      DB: {
        prepare: sql => ({
          bind: (...args) => ({
            run: async () => {
              calls.push({ sql, args });
              databaseLeasePresent = false;
              return { success: true };
            },
            first: async () => {
              calls.push({ sql, args });
              return databaseLeasePresent ? { lease_token: "persisted-owner-token" } : null;
            },
          }),
        }),
      },
    };

    const result = await hub.clearActiveHub();

    expect(result).toEqual({ confirmed: true, leasePresent: true });
    expect(calls).toHaveLength(2);
    expect(calls[0].sql).toContain("DELETE FROM provider_hub_leases");
    expect(calls[0].sql).toContain("hub_key = ? AND lease_token = ?");
    expect(calls[0].args).toEqual(["biquote:indicative:global", "persisted-owner-token"]);
    expect(calls[1].sql).toContain("SELECT lease_token FROM provider_hub_leases");
    expect(calls[1].args).toEqual(["biquote:indicative:global", "persisted-owner-token"]);
    expect(deletedStorageKey).toBe(true);
    expect(storedLease).toBeUndefined();
  });


  it("does not clear Durable Object lease storage while the D1 lease remains", async () => {
    let storageDeleteCalls = 0;
    const hub = Object.create(BiquoteQuoteHub.prototype);
    hub.hubKey = "biquote:indicative:global";
    hub.leaseToken = "lease-still-present";
    hub.ctx = {
      storage: {
        async get() {
          return { hubKey: "biquote:indicative:global", leaseToken: "lease-still-present" };
        },
        async delete() { storageDeleteCalls += 1; },
      },
    };
    hub.env = {
      DB: {
        prepare(sql) {
          return {
            bind() { return this; },
            async run() { return { success: true }; },
            async first() {
              expect(sql).toContain("SELECT lease_token FROM provider_hub_leases");
              return { lease_token: "lease-still-present" };
            },
          };
        },
      },
    };

    await expect(hub.clearActiveHub()).resolves.toEqual({
      confirmed: false,
      reason: "database_lease_still_present",
    });
    expect(storageDeleteCalls).toBe(0);
    expect(hub.leaseToken).toBe("lease-still-present");
  });
  it("rejects malformed canonical instrument IDs before creating a socket", async () => {
    const response = await exports.default.fetch(new Request(
      "https://native.test/ws/biquote-quotes?canonicalInstrumentId=not-a-uuid",
      { headers: { Upgrade: "websocket" } },
    ), env);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "canonical_instrument_required",
    });
  });
});
