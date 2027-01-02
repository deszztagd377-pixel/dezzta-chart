import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function verifyFirebasePublicConfig({
  baseUrl,
  expectedAppId,
  fetchImpl = fetch,
}) {
  const base = new URL(baseUrl);
  assert.equal(base.protocol, "https:", "Firebase config must be fetched over HTTPS");
  assert.ok(
    typeof expectedAppId === "string" && expectedAppId.length >= 8,
    "Expected Firebase App ID must be configured in the Worker source",
  );

  const endpoint = new URL("/v1/public/auth/config", base);
  const response = await fetchImpl(endpoint, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
  });
  if (!response.ok) {
    throw new Error(`Firebase public config endpoint returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  assert.equal(typeof payload?.apiKey, "string", "Firebase API key is missing");
  assert.ok(payload.apiKey.length >= 20 && payload.apiKey.length <= 256,
    "Firebase API key has an invalid length");
  assert.equal(typeof payload?.projectId, "string", "Firebase project ID is missing");
  assert.match(payload.projectId, /^[a-z0-9-]{3,64}$/,
    "Firebase project ID has an invalid format");
  assert.equal(payload.authDomain, `${payload.projectId}.firebaseapp.com`,
    "Firebase auth domain does not match the project ID");
  assert.equal(payload.appId, expectedAppId,
    "Deployed Firebase App ID does not match the checked-in Worker configuration");

  // Return only non-secret identifiers; never print or return the API key.
  return { projectId: payload.projectId, appIdMatches: true };
}

async function main() {
  const configPath = resolve("cloudflare/native-backend/wrangler.jsonc");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const expectedAppId = config?.vars?.FIREBASE_APP_ID;
  const baseUrl = process.env.HTTP_INGRESS_BASE_URL ??
    "https://dezzta-chart-http-ingress.deszztagd377.workers.dev";
  const result = await verifyFirebasePublicConfig({ baseUrl, expectedAppId });
  console.log(`Firebase public client config verified for project ${result.projectId}; App ID matches Worker source.`);
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (import.meta.url === invokedPath) {
  main().catch((error) => {
    console.error("Firebase public client config verification failed:", error.message);
    process.exitCode = 1;
  });
}
