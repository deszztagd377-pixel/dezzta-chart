import { env, exports } from "cloudflare:workers";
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
