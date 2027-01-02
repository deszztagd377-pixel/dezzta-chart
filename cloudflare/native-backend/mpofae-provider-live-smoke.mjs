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
  parseStrikeL3Snapshot,
  parseStrikeL3Frame,
} from "./strike-l3-adapter.mjs";
import {
  alcorBookRestBaseUrl,
  alcorBookWebSocketUrl,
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
import { selectAlcorDiagnosticMarketAcrossChains } from "./alcor-market-discovery.mjs";

const WINDOW_MS = 18_000;
const FETCH_TIMEOUT_MS = 10_000;

function parseFrame(raw) {
  return JSON.parse(typeof raw === "string" ? raw : String(raw));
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

async function readSnapshot(url, parser) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    const snapshot = parser(body);
    return {
      status: "REST_SNAPSHOT_OK",
      sequence: snapshot.sequence ?? null,
      bidLevels: Array.isArray(snapshot.bids) ? snapshot.bids.length : null,
      askLevels: Array.isArray(snapshot.asks) ? snapshot.asks.length : null,
      orderCount: Array.isArray(snapshot.orders) ? snapshot.orders.length : null,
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
        for (const message of subscriptions) socket.send(JSON.stringify(message));
      } catch (error) {
        report.firstParseError = String(error?.message ?? error).slice(0, 240);
      }
    });

    socket.addEventListener("message", message => {
      if (settled) return;
      let frame;
      try {
        frame = parseFrame(message.data);
        if (isAck(frame)) report.subscriptionAck = true;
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
    isAck: frame => frame.type === "subscribed" || frame.type === "subscription_ack" ||
      (frame.id === 1 && frame.error === undefined),
    parse: raw => parseStrikeL3Frame(raw, { symbol: "BTC-USD", marketType: "perpetual" }),
    snapshot: () => readSnapshot(
      createStrikeL3SnapshotUrl("BTC-USD"),
      body => parseStrikeL3Snapshot(body, { symbol: "BTC-USD", marketType: "perpetual" }),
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

const strikePolicy = strikeProbePolicy();
async function probeProvider(provider) {
  const [websocket, restSnapshot] = await Promise.all([
    probeWebSocket(provider),
    provider.snapshot ? provider.snapshot() : Promise.resolve({ status: "WSS_SNAPSHOT_EXPECTED" }),
  ]);
  return {
    provider: provider.provider,
    symbol: provider.symbol,
    marketType: provider.marketType,
    venue: provider.venue,
    marketId: provider.marketId ?? null,
    restSnapshot,
    websocket,
  };
}

async function probeAlcorProvider() {
  try {
    const chains = ["wax", "telos", "xpr"];
    const catalogueResults = await Promise.all(chains.map(async chain => {
      try {
        const response = await fetch(alcorBookRestBaseUrl(chain) + "/markets", {
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        return { chain, markets: await response.json() };
      } catch (error) {
        return { chain, error: String(error?.message ?? error).slice(0, 160) };
      }
    }));
    const market = selectAlcorDiagnosticMarketAcrossChains(
      catalogueResults.filter(item => Array.isArray(item.markets)),
    );
    const provider = {
      provider: "alcor_exchange",
      symbol: market.symbol,
      marketType: "dex_spot",
      venue: "alcor:" + market.chain,
      marketId: market.marketId,
      url: alcorBookWebSocketUrl(market.chain),
      subscriptions: [createAlcorSubscribeMessage(market.marketId)],
      isAck: frame => frame.ok === true && frame.channel === "market:" + market.marketId,
      parse: raw => parseAlcorMboFrame(raw, { marketId: market.marketId, symbol: market.symbol, chain: market.chain }),
      snapshot: () => readSnapshot(
        createAlcorSnapshotUrl(market.marketId, market.chain),
        body => parseAlcorMboSnapshot(body, { marketId: market.marketId, symbol: market.symbol, chain: market.chain }),
      ),
    };
    const result = await probeProvider(provider);
    return {
      ...result,
      marketDiscovery: {
        status: "MARKET_SELECTED_FROM_LIVE_CATALOGUE",
        chain: market.chain,
        dayTrades: market.dayTrades,
        dayQuoteVolumeRaw: market.dayQuoteVolumeRaw,
        catalogueErrors: catalogueResults.filter(item => item.error).map(item => ({ chain: item.chain, error: item.error })),
      },
    };
  } catch (error) {
    const reason = String(error?.message ?? error).slice(0, 240);
    return {
      provider: "alcor_exchange",
      symbol: null,
      marketType: "dex_spot",
      venue: null,
      marketId: null,
      marketDiscovery: { status: "MARKET_DISCOVERY_FAILED", error: reason },
      restSnapshot: { status: "MARKET_DISCOVERY_FAILED", error: reason },
      websocket: {
        provider: "alcor_exchange",
        websocketUrl: null,
        handshake: "NOT_STARTED",
        subscriptionAck: false,
        actualEventCount: 0,
        eventCounts: {},
        firstEvent: null,
        firstBookEvent: null,
        parseErrorCount: 0,
        firstParseError: null,
        transportError: reason,
        closeCode: null,
        closeReason: null,
        status: "MARKET_DISCOVERY_FAILED",
      },
    };
  }
}

const results = await Promise.all([
  ...providers.map(probeProvider),
  probeAlcorProvider(),
]);

const report = {
  schemaVersion: 1,
  probe: "bounded_read_only_mpo_fae_upstream_wss_diagnostic",
  generatedAt: new Date().toISOString(),
  durationWindowMs: WINDOW_MS,
  noAuthentication: true,
  noDatabaseWrites: true,
  noProviderFeedActivation: true,
  strikeRightsBoundary: {
    publicWssDiagnostic: strikePolicy.basis,
    rawFeedRedistribution: "NOT_VERIFIED_BY_READ_ONLY_DIAGNOSTIC",
  },
  results,
  interpretation: "LIVE_EVENT_RECEIVED proves at least one provider frame parsed. SUBSCRIBED_NO_EVENT_WITHIN_WINDOW proves only handshake/subscription acknowledgement; it is not live-event proof. REST snapshot success is separate from WSS event proof.",
};

const reportPath = process.env.MPOFAE_LIVE_SMOKE_REPORT || "mpofae-provider-live-smoke.json";
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify(report, null, 2));
