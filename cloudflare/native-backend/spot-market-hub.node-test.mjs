import test from "node:test";
import assert from "node:assert/strict";
import { SpotMarketHub } from "./spot-market-hub.mjs";

function harness({ enabled = 0, approved = "false", terms = "false", zeroCost = "true", mapping = null } = {}) {
  const tables = new Map();
  const sql = {
    exec(statement, ...args) {
      if (statement.startsWith("SELECT payload_json")) {
        const [symbol,eventId] = args;
        return { toArray: () => tables.has(symbol+":"+eventId) ? [{payload:tables.get(symbol+":"+eventId)}] : [] };
      }
      if (statement.startsWith("INSERT INTO spot_market_events")) {
        const [symbol,eventId,type,seq,time,received,payload] = args;
        tables.set(symbol+":"+eventId,payload);
      }
      if (statement.startsWith("DELETE FROM spot_market_events")) {
        const symbol=args[0]; const rows=[...tables.keys()].filter(k=>k.startsWith(symbol+":"));
        for (const key of rows.slice(2_000)) tables.delete(key);
      }
      if (statement.startsWith("SELECT event_type")) return {toArray:()=>[]};
      return {toArray:()=>[]};
    },
  };
  const ctx={storage:{sql},getWebSockets(){return [];},waitUntil(promise){return promise;}};
  const env={BINANCE_SPOT_SOURCE_APPROVED:approved,BINANCE_SPOT_PROVIDER_TERMS_VERIFIED:terms,BINANCE_SPOT_ZERO_COST_BILLING_VERIFIED:zeroCost,BINANCE_SPOT_ALLOWED_SYMBOLS:"BTCUSDT",
    DB:{prepare:()=>({first:async()=>({enabled}),bind:()=>({first:async()=>mapping})})}};
  return new SpotMarketHub(ctx,env);
}

const identity={provider:"binance_spot",dataset:"SPOT",marketType:"spot",symbol:"BTCUSDT",baseAsset:"BTC",quoteAsset:"USDT",canonicalInstrumentId:"123e4567-e89b-42d3-a456-426614174000"};
const event={type:"trade",provider:"binance_spot",symbol:"BTCUSDT",tradeId:1,price:"100",quantity:"0.1",eventTimeMs:1700000000000,buyerIsMaker:false,takerSide:"buy",stream:"btcusdt@trade",receivedAtMs:1700000000001};

test("Spot ingest fails closed while approval/terms/control are OFF", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/internal/ingest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identity,event})}));
  assert.equal(response.status,409);
});

test("Spot ingest requires an active canonical mapping", async()=>{
  const hub=harness({enabled:1,approved:"true",terms:"true"});
  const response=await hub.fetch(new Request("https://spot.internal/internal/ingest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identity,event})}));
  assert.equal(response.status,403);
});

test("Spot hub reports downstream WebSocket implementation without activation", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/internal/health"));
  assert.deepEqual(await response.json(),{status:"ready",scope:"spot-ingest-store",downstreamWebSocket:"implemented-not-activated"});
});

test("Spot downstream endpoint rejects non-WebSocket requests", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/connect"));
  assert.equal(response.status,426);
});

test("Spot ingest remains disabled unless zero-cost billing verification is explicit", async()=>{
  const hub=harness({enabled:1,approved:"true",terms:"true",zeroCost:"false",mapping:{canonicalId:identity.canonicalInstrumentId}});
  const response=await hub.fetch(new Request("https://spot.internal/internal/ingest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identity,event})}));
  assert.equal(response.status,409);
  assert.deepEqual(await response.json(),{error:"spot_source_unapproved_or_disabled"});
});

test("Spot downstream WebSocket refuses connection without zero-cost billing verification", async()=>{
  const hub=harness({enabled:1,approved:"true",terms:"true",zeroCost:"false",mapping:{canonicalId:identity.canonicalInstrumentId}});
  const response=await hub.fetch(new Request("https://spot.internal/connect",{method:"GET",headers:{
    Upgrade:"websocket","sec-websocket-protocol":"dezzta.spot.v1",
    "x-spot-symbol":"BTCUSDT","x-spot-canonical-id":identity.canonicalInstrumentId,"x-spot-subject":"owner",
  }}));
  assert.equal(response.status,503);
});

test("Spot hub stores recent events in bounded memory and deduplicates without SQL writes", async()=>{
  const hub=harness({enabled:1,approved:"true",terms:"true",mapping:{canonicalId:identity.canonicalInstrumentId}});
  const ingest=()=>hub.fetch(new Request("https://spot.internal/internal/ingest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identity,event})}));
  const first=await ingest();
  assert.equal(first.status,200);
  assert.equal((await first.json()).duplicate,false);
  const second=await ingest();
  assert.equal(second.status,200);
  assert.equal((await second.json()).duplicate,true);
  const cached=hub.eventsByInstrument.get("BTCUSDT:"+identity.canonicalInstrumentId);
  assert.equal(cached.length,1);
  assert.equal(cached[0].event.tradeId,1);
  assert.equal(hub.sql,undefined,"live market events must not write a Durable Object SQL row per tick");
});

test("co-located upstream control endpoint stays fail-closed when approvals are OFF", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/internal/upstream/start",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({symbols:["BTCUSDT"]})}));
  assert.equal(response.status,409);
  assert.deepEqual(await response.json(),{error:"spot_source_terms_or_zero_cost_billing_not_verified"});
});

test("co-located upstream health endpoint reports the single shared DO state", async()=>{
  const hub=harness();
  const response=await hub.fetch(new Request("https://spot.internal/internal/upstream/health"));
  assert.equal(response.status,200);
  const value=await response.json();
  assert.equal(value.status,"stopped");
  assert.equal(value.connected,false);
});


test("Spot feed activates only for the instrument with an authorized live subscriber and reuses that feed", async () => {
  const hub = harness({ enabled: 1, approved: "true", terms: "true",
    mapping: { canonicalId: identity.canonicalInstrumentId } });
  const starts = [];
  hub.upstream.start = async symbols => {
    starts.push([...symbols]);
    hub.upstream.running = true;
    hub.upstream.socket = { readyState: 1 };
    hub.upstream.symbols = [...symbols];
    hub.upstream.identities.set(symbols[0], identity);
    return { ok: true };
  };
  assert.deepEqual(await hub.ensureUpstream("BTCUSDT"), { ok: true });
  assert.deepEqual(await hub.ensureUpstream("BTCUSDT"), { ok: true, reused: true });
  assert.deepEqual(starts, [["BTCUSDT"]]);
  assert.deepEqual(hub.upstream.symbols, ["BTCUSDT"]);
});

test("Spot feed stops after the last downstream socket closes", async () => {
  const hub = harness();
  let stops = 0;
  hub.upstream.running = true;
  hub.upstream.stop = async () => { stops += 1; hub.upstream.running = false; return true; };
  hub.ctx.getWebSockets = () => [];
  await hub.webSocketClose();
  assert.equal(stops, 1);
  assert.equal(hub.upstream.running, false);
});

test("Spot feed remains isolated to one canonical instrument per Durable Object shard", async () => {
  const hub = harness({ enabled: 1, approved: "true", terms: "true",
    mapping: { canonicalId: identity.canonicalInstrumentId } });
  const starts = [];
  hub.upstream.start = async symbols => {
    starts.push([...symbols]);
    hub.upstream.running = true;
    hub.upstream.socket = { readyState: 1 };
    hub.upstream.symbols = [...symbols];
    hub.upstream.identities.set(symbols[0], identity);
    return { ok: true };
  };
  await hub.ensureUpstream("BTCUSDT");
  assert.equal(starts.length, 1);
  assert.equal(starts[0].length, 1);
  assert.equal(starts[0][0], "BTCUSDT");
  assert.throws(() => hub.upstream.constructor === undefined, /./);
});
