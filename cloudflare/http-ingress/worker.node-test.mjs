import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { validateIngressRequest } from "./worker.mjs";
import originWorker from "../origin/worker.mjs";
import nativeBackendWorker from "../native-backend/worker.mjs";
const ENV = { PRODUCTION_ORIGIN_URL: "https://api-origin.example.net" };
const request = (path, init={}) => new Request("https://dezzta-chart-http-ingress.workers.dev"+path, init);

test("HTTP ingress exposes HTTP routes and rejects all WebSocket paths/upgrades", () => {
  assert.equal(validateIngressRequest(request("/health"), ENV).ok, true);
  assert.equal(validateIngressRequest(request("/v1/instruments?root=ES"), ENV).ok, true);
  for (const path of ["/ws/market-data", "/ws/biquote-quotes", "/ws/spot-market-data"]) {
    assert.equal(validateIngressRequest(request(path, {headers:{Upgrade:"websocket"}}), ENV).response.status, 404);
  }
  assert.equal(validateIngressRequest(request("/health", {headers:{Upgrade:"websocket"}}), ENV).response.status, 400);
});

test("HTTP ingress terminates valid CORS preflight locally and rejects invalid origins/headers", async () => {
  let forwarded=false;
  const env={PRODUCTION_ORIGIN:{async fetch(){forwarded=true;return new Response(null,{status:204});}}};
  const response=await worker.fetch(request("/health",{method:"OPTIONS",headers:{
    Origin:"https://dezzta-chart.vercel.app",
    "Access-Control-Request-Method":"GET",
    "Access-Control-Request-Headers":"accept",
  }}),env);
  assert.equal(response.status,204);
  assert.equal(response.headers.get("access-control-allow-origin"),"https://dezzta-chart.vercel.app");
  assert.ok(response.headers.get("access-control-allow-methods").split(",").map(v=>v.trim()).includes("GET"));
  assert.equal(forwarded,false,"preflight must terminate at the HTTP ingress");

  const deniedOrigin=await worker.fetch(request("/health",{method:"OPTIONS",headers:{
    Origin:"https://untrusted.example","Access-Control-Request-Method":"GET",
  }}),env);
  assert.equal(deniedOrigin.status,403);

  const deniedHeader=await worker.fetch(request("/health",{method:"OPTIONS",headers:{
    Origin:"https://dezzta-chart.vercel.app",
    "Access-Control-Request-Method":"GET",
    "Access-Control-Request-Headers":"x-unknown",
  }}),env);
  assert.equal(deniedHeader.status,403);

  assert.equal(validateIngressRequest(request("/health",{method:"OPTIONS",headers:{
    "Access-Control-Request-Method":"POST",
  }}),ENV).response.status,405);
});

test("HTTP E2E: ingress -> origin -> backend serves health and futures catalog", async () => {
  const env={PRODUCTION_ORIGIN:{fetch:req=>originWorker.fetch(req,{
    FASTAPI_BACKEND:{fetch:req=>nativeBackendWorker.fetch(req,{
      CORS_ALLOWED_ORIGINS:"https://dezzta-chart.vercel.app",
    })}
  })}};
  const health=await worker.fetch(request("/health",{headers:{Origin:"https://dezzta-chart.vercel.app"}}),env);
  assert.equal(health.status,200);
  assert.equal(health.headers.get("access-control-allow-origin"),"https://dezzta-chart.vercel.app");
  assert.equal((await health.json()).service,"dezzta-chart-native-backend");
  const catalog=await worker.fetch(request("/v1/instruments?root=ES",{headers:{Origin:"https://dezzta-chart.vercel.app"}}),env);
  assert.equal(catalog.status,200);
  assert.equal(catalog.headers.get("access-control-allow-origin"),"https://dezzta-chart.vercel.app");
  const body=await catalog.json();
  assert.equal(body.requested_root,"ES");
  assert.equal(body.state,"definitions_unavailable");
  assert.equal(body.contract_count,0);
});

test("HTTP ingress manifest exposes only the dedicated HTTP Worker", () => {
  const config=JSON.parse(readFileSync(new URL("./wrangler.jsonc",import.meta.url),"utf8"));
  assert.equal(config.name,"dezzta-chart-http-ingress");
  assert.equal(config.workers_dev,true);
  assert.equal(config.preview_urls,false);
  assert.equal(config.limits,undefined,"Workers Free does not support CPU limit overrides");
  assert.deepEqual(config.services,[{binding:"PRODUCTION_ORIGIN",service:"dezzta-chart-wss-origin"}]);
});
