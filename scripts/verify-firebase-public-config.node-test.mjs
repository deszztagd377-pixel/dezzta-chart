import assert from "node:assert/strict";
import test from "node:test";
import { verifyFirebasePublicConfig } from "./verify-firebase-public-config.mjs";

const baseUrl = "https://dezzta-chart-http-ingress.example.workers.dev";
const expectedAppId = "1:123456789:web:abcdef123456";
const validPayload = {
  apiKey: "public-firebase-api-key-1234567890",
  authDomain: "dezzta-project.firebaseapp.com",
  projectId: "dezzta-project",
  appId: expectedAppId,
};

test("accepts a valid deployed Firebase client config without returning the API key", async () => {
  let requestedUrl;
  let requestedInit;
  const result = await verifyFirebasePublicConfig({
    baseUrl,
    expectedAppId,
    fetchImpl: async (url, init) => {
      requestedUrl = url.toString();
      requestedInit = init;
      return new Response(JSON.stringify(validPayload), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  assert.equal(requestedUrl, `${baseUrl}/v1/public/auth/config`);
  assert.equal(requestedInit.method, "GET");
  assert.equal(requestedInit.credentials, "omit");
  assert.deepEqual(result, { projectId: "dezzta-project", appIdMatches: true });
  assert.equal(Object.hasOwn(result, "apiKey"), false);
});

test("fails closed when the deployed endpoint is not ready", async () => {
  await assert.rejects(
    verifyFirebasePublicConfig({
      baseUrl,
      expectedAppId,
      fetchImpl: async () => new Response(
        JSON.stringify({ error: "firebase_client_config_not_configured" }),
        { status: 503 },
      ),
    }),
    /returned HTTP 503/,
  );
});

test("rejects a deployed App ID that differs from the checked-in Worker config", async () => {
  await assert.rejects(
    verifyFirebasePublicConfig({
      baseUrl,
      expectedAppId,
      fetchImpl: async () => new Response(JSON.stringify({
        ...validPayload,
        appId: "1:987654321:web:different",
      }), { status: 200 }),
    }),
    /does not match the checked-in Worker configuration/,
  );
});

test("rejects non-HTTPS config endpoints before making a request", async () => {
  let called = false;
  await assert.rejects(
    verifyFirebasePublicConfig({
      baseUrl: "http://dezzta-chart-http-ingress.example.workers.dev",
      expectedAppId,
      fetchImpl: async () => { called = true; return new Response("{}"); },
    }),
    /must be fetched over HTTPS/,
  );
  assert.equal(called, false);
});
