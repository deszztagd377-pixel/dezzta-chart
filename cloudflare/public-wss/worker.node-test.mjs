import test from "node:test";
import assert from "node:assert/strict";
import worker, { verifyFirebaseIdToken } from "./worker.mjs";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

test("health explicitly reports that a provider is not configured", async () => {
  const response = await worker.fetch(new Request("https://wss.example.workers.dev/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    transport: "websocket",
    providerConnected: false,
    dataStatus: "provider_not_configured",
  });
});

test("credential query parameters are rejected", async () => {
  const response = await worker.fetch(new Request("https://wss.example.workers.dev/ws/market-data?ticket=secret"), {});
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "credentials_in_query_not_allowed");
});

test("ticket issuance rejects an unapproved Origin before auth processing", async () => {
  const response = await worker.fetch(new Request("https://wss.example.workers.dev/v1/auth/websocket-ticket", {
    method: "POST",
    headers: { Origin: "https://attacker.example", Authorization: "Bearer invalid" },
  }), { ALLOWED_ORIGINS: "https://app.example", FIREBASE_PROJECT_ID: "dezzta-test" });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "origin_not_allowed");
});

test("Firebase token verifier rejects malformed and wrong-audience tokens without accepting them", async () => {
  assert.equal(await verifyFirebaseIdToken("not-a-jwt", "dezzta-test"), null);
  const token = [
    encode({ alg: "RS256", kid: "not-a-real-key" }),
    encode({
      aud: "another-project",
      iss: "https://securetoken.google.com/another-project",
      sub: "user-123",
      exp: Math.floor(Date.now() / 1000) + 300,
      iat: Math.floor(Date.now() / 1000),
    }),
    "c2lnbmF0dXJl",
  ].join(".");
  assert.equal(await verifyFirebaseIdToken(token, "dezzta-test"), null);
});
