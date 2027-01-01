import { writeFile } from "node:fs/promises";
import { strikeProbePolicy, providerSequenceAvailable } from "./mpofae-live-smoke-policy.mjs";
import {
  LIGHTER_MARKET_WS_URL,
  createLighterSubscribeMessages,
  parseLighterMarketFrame,
} from "./lighter-market-adapter.mjs";
import {
  STRIKE_L3_WS_URL,
  createStrikeL3SubscribeMessage,
  createStrikeL3SnapshotUrl,
  isStrikeL3SubscriptionAck,
  parseStrikeL3Snapshot,
  parseStrikeL3Frame,
} from "./strike-l3-adapter.mjs";
import {
  ALCOR_TELOS_BOOK_WS_URL,
  createAlcorSubscribeMessage,
  createAlcorSnapshotUrl,
  parseAlcorMboSnapshot,
  parseAlcorMboFrame,
} from "./alcor-mbo-adapter.mjs";
import {
  HIBACHI_V1_MARKET_WS_URL,
  createHibachiV1SubscribeRequest,
  parseHibachiV1MarketFrame,
} from "./hibachi-market-adapter.mjs";

const WINDOW_MS = Number(process.env.MPOFAE_SMOKE_WINDOW_MS || 18_000);
if (!Number.isSafeInteger(WINDOW_MS) || WINDOW_MS < 5_000 || WINDOW_MS > 120_000) {
  throw new TypeError("MPOFAE_SMOKE_WINDOW_MS must be between 5000 and 120000");
}
const FETCH_TIMEOUT_MS = 10_000;

function parseFrames(raw) {
  const text = typeof raw === "string" ? raw : String(raw);
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => JSON.parse(line));
}

function recordEvent(report, event) {
  report.actualEventCount += 1;
  const eventType = String(event.type ?? "unknown");
  report.eventCounts[eventType] = (report.eventCounts[eventType] || 0) + 1;
  if (!report.firstBookEvent && ["book_snapshot", "book_delta", "mbo_order_event"].includes(eventType)) {
    report.firstBookEvent = {
      type: eventType,
      eventTimeMs: event.eventTimeMs ?? null,
      sequence: event.sequence ?? null,
      sequenceAvailable: providerSequenceAvailable(event),
      venue: event.venue ?? null,
    };
  }
  if (!report.firstEvent) {
    report.firstEvent = {
      type: event.type ?? null,
      eventTimeMs: event.eventTimeMs ?? null,
      sequence: event.sequence ?? null,
      sequenceAvailable: providerSequenceAvailable(event),
      venue: event.venue ?? null,
    };
  }
}

async function readSnapshot(url, parser, { rawText = false, headers = {} } = {}) {
  try {
    const response = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = rawText ? await response.text() : await response.json();
    const snapshot = parser(body);
    return {
      status: "REST_SNAPSHOT_OK",
      sequence: snapshot.sequence ?? null,
      bidLevels: Array.isArray(snapshot.bids) ? snapshot.bids.length : null,
      askLevels: Array.isArray(snapshot.asks) ? snapshot.asks.length : null,
      orderCountSource: Array.isArray(snapshot.orders) ? "orders[]" :
        Number.isSafeInteger(snapshot.orderCount) ? "snapshot.orderCount" : "fifo_orders_in_bid_ask_levels",
      orderCount: Array.isArray(snapshot.orders) ? snapshot.orders.length :
        Number.isSafeInteger(snapshot.orderCount) ? snapshot.orderCount :
        (Array.isArray(snapshot.bids) ? snapshot.bids.reduce((sum, level) => sum + (level.orders?.length || 0), 0) : 0) +
        (Array.isArray(snapshot.asks) ? snapshot.asks.reduce((sum, level) => sum + (level.orders?.length || 0), 0) : 0),
    };
  } catch (error) {
    return { status: "REST_SNAPSHOT_FAILED", error: String(error?.message ?? error).slice(0, 240) };
  }
}

function probeWebSocket({ provider, url, subscriptions, parse, isAck, timeoutMs = WINDOW_MS }) {
  return new Promise(resolve => {
    const report = {
      provider,
      websocketUrl: url,
      handshake: "NOT_STARTED",
      subscriptionAck: false,
      subscriptionAckIds: [],
      actualEventCount: 0,
      eventCounts: {},
      firstEvent: null,
      firstBookEvent: null,
      parseErrorCount: 0,
      firstParseError: null,
      firstParseErrorFrame: null,
      transportError: null,
      closeCode: null,
      closeReason: null,
      status: "NOT_TESTED",
    };
    let socket;
    let timer;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (socket && socket.readyState < 2) {
        try { socket.close(1000, "bounded DEZZTA read-only smoke complete"); } catch {}
      }
      if (report.handshake !== "OPEN") report.status = "HANDSHAKE_FAILED";
      else if (!report.subscriptionAck) report.status = "CONNECTED_NO_SUBSCRIPTION_ACK";
      else if (report.actualEventCount > 0) report.status = "LIVE_EVENT_RECEIVED";
      else report.status = "SUBSCRIBED_NO_EVENT_WITHIN_WINDOW";
      resolve(report);
    };

    try {
      if (typeof WebSocket !== "function") throw new Error("Node.js WebSocket global is unavailable");
      socket = new WebSocket(url);
    } catch (error) {
      report.status = "HANDSHAKE_FAILED";
      report.firstParseError = String(error?.message ?? error).slice(0, 240);
      resolve(report);
      return;
    }

    timer = setTimeout(finish, timeoutMs);
    socket.addEventListener("open", () => {
      report.handshake = "OPEN";
      try {
        if (provider.provider === "strike_finance") {
          socket.send(subscriptions.map(message => JSON.stringify(message)).join("\n"));
        } else {
          for (const message of subscriptions) socket.send(JSON.stringify(message));
        }
      } catch (error) {
        report.firstParseError = String(error?.message ?? error).slice(0, 240);
      }
    });

    socket.addEventListener("message", message => {
      if (settled) return;
      let frame;
      try {
        const frames = parseFrames(message.data);
        for (const frame of frames) {
          if (isAck(frame)) {
            report.subscriptionAck = true;
            if (Number.isSafeInteger(frame.id) && !report.subscriptionAckIds.includes(frame.id)) {
              report.subscriptionAckIds.push(frame.id);
            }
          }
        }
        const events = parse(message.data);
        for (const event of events) recordEvent(report, event);
        if (report.actualEventCount > 0) report.subscriptionAck = true;
      } catch (error) {
        report.parseErrorCount += 1;
        if (!report.firstParseError) {
          report.firstParseError = String(error?.message ?? error).slice(0, 240);
          report.firstParseErrorFrame = String(message.data ?? "").slice(0, 1600);
        }
      }
    });

    socket.addEventListener("error", event => {
      report.transportError = String(event?.message ?? event?.error?.message ?? "WebSocket transport error").slice(0, 240);
      if (!report.firstParseError) report.firstParseError = report.transportError;
    });

    socket.addEventListener("close", event => {
      report.closeCode = Number.isInteger(event.code) ? event.code : null;
      report.closeReason = String(event.reason ?? "").slice(0, 160);
      finish();
    });
  });
}

const providers = [
  {
    provider: "lighter",
    symbol: "BTC",
    marketType: "perpetual",
    venue: "lighter:mainnet-perpetual",
    url: LIGHTER_MARKET_WS_URL,
    subscriptions: createLighterSubscribeMessages(1),
    isAck: frame => typeof frame.type === "string" && frame.type.startsWith("subscribed/"),
    parse: raw => parseLighterMarketFrame(raw, { marketId: 1, symbol: "BTC", marketType: "perpetual" }),
  },
  {
    provider: "strike_finance",
    symbol: "BTC-USD",
    marketType: "perpetual",
    venue: "strike_finance:mainnet-perpetual",
    url: STRIKE_L3_WS_URL,
    subscriptions: [createStrikeL3SubscribeMessage("BTC-USD")],
    isAck: frame => frame.id === 1 && frame.result === null && frame.error === undefined,
    parse: raw => parseStrikeL3Frame(raw, { symbol: "BTC-USD", marketType: "perpetual" }),
    snapshot: () => readSnapshot(
      createStrikeL3SnapshotUrl("BTC-USD"),
      body => parseStrikeL3Snapshot(body, { symbol: "BTC-USD", marketType: "perpetual" }),
      { rawText: true, headers: { "User-Agent": "DEZZTA-CHART-read-only-market-data/1.0" } },
    ),
  },
  {
    provider: "alcor_exchange",
    symbol: "TLOS-USDT",
    marketType: "dex_spot",
    venue: "alcor:telos",
    url: ALCOR_TELOS_BOOK_WS_URL,
    subscriptions: [createAlcorSubscribeMessage(2)],
    isAck: frame => frame.ok === true && frame.channel === "market:2",
    parse: raw => parseAlcorMboFrame(raw, { marketId: 2, symbol: "TLOS-USDT" }),
    snapshot: () => readSnapshot(
      createAlcorSnapshotUrl(2),
      body => parseAlcorMboSnapshot(body, { marketId: 2, symbol: "TLOS-USDT" }),
    ),
  },
  {
    provider: "hibachi",
    symbol: "ETH/USDT-P",
    marketType: "perpetual",
    venue: "hibachi:mainnet-perpetual",
    url: HIBACHI_V1_MARKET_WS_URL,
    subscriptions: [createHibachiV1SubscribeRequest("ETH/USDT-P")],
    isAck: frame => frame.symbol === "ETH/USDT-P" &&
      (frame.topic === "orderbook" || frame.topic === "trades"),
    parse: raw => parseHibachiV1MarketFrame(raw, { symbol: "ETH/USDT-P", marketType: "perpetual" }),
  },
];

const strikePolicy = strikeProbePolicy(process.env);
const eligibleProviders = providers.filter(provider =>
  provider.provider !== "strike_finance" || strikePolicy.allowed
);

const results = await Promise.all(eligibleProviders.map(async provider => {
  const [websocket, restSnapshot] = await Promise.all([
    probeWebSocket(provider),
    provider.snapshot ? provider.snapshot() : Promise.resolve({ status: "WSS_SNAPSHOT_EXPECTED" }),
  ]);
  return {
    provider: provider.provider,
    symbol: provider.symbol,
    marketType: provider.marketType,
    venue: provider.venue,
    restSnapshot,
    websocket,
  };
}));

if (!strikePolicy.allowed) {
  results.push({
    provider: "strike_finance",
    symbol: "BTC-USD",
    marketType: "perpetual",
    venue: "strike_finance:mainnet-perpetual",
    restSnapshot: { status: "BLOCKED_NOT_PROBED", reason: strikePolicy.reason },
    websocket: { status: "BLOCKED_NOT_PROBED", reason: strikePolicy.reason },
  });
}

const report = {
  schemaVersion: 1,
  probe: "bounded_read_only_mpo_fae_upstream_wss_and_strike_l3_mbo_diagnostic",
  generatedAt: new Date().toISOString(),
  durationWindowMs: WINDOW_MS,
  noAuthentication: true,
  noDatabaseWrites: true,
  noProviderFeedActivation: true,
  strikeProbeScope: strikePolicy.scope,
  strikeProductionApproval: strikePolicy.productionApproved,
  results,
  interpretation: "LIVE_EVENT_RECEIVED proves at least one provider frame parsed. For Strike Finance, the probe targets the separate public L3 MBO service and records individual-order lifecycle events; a REST snapshot success is independent of WSS event proof. SUBSCRIBED_NO_EVENT_WITHIN_WINDOW proves only handshake/subscription acknowledgement; it is not live-event proof. This diagnostic is read-only and does not approve production redistribution or activate a DEZZTA feed.",
};

const reportPath = process.env.MPOFAE_LIVE_SMOKE_REPORT || "mpofae-provider-live-smoke.json";
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify(report, null, 2));
