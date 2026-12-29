import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  user: null as { uid: string } | null,
  getIdToken: vi.fn(async () => "owner-token"),
}));

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => authState,
}));

import ScannerPairPanel, { buildScannerCoverageDetails, createScannerFrameScheduler, describeScannerLargeVisibleLevels, describeScannerRemovedLargeLevels, findSelectedPairDepthSnapshot, stopScannerPairStream, switchScannerSelectedPair } from "./ScannerPairPanel";
import type { SpotInstrument } from "../services/spotMarketDataClient";
import { scannerQuoteAssetLabel } from "./ScannerPairPanel";

describe("createScannerFrameScheduler", () => {
  it("coalesces many provider callbacks into one UI flush per animation frame", () => {
    let nextId = 0;
    const callbacks = new Map<number, FrameRequestCallback>();
    const flush = vi.fn();
    const scheduler = createScannerFrameScheduler(
      callback => { const id = ++nextId; callbacks.set(id, callback); return id; },
      id => { callbacks.delete(id); },
      flush,
    );

    scheduler.schedule();
    scheduler.schedule();
    scheduler.schedule();
    expect(callbacks.size).toBe(1);
    expect(flush).not.toHaveBeenCalled();

    const [frameId, callback] = [...callbacks.entries()][0];
    callbacks.delete(frameId);
    callback(16);
    expect(flush).toHaveBeenCalledOnce();
    expect(callbacks.size).toBe(0);

    scheduler.schedule();
    expect(callbacks.size).toBe(1);
    const [nextFrameId, nextCallback] = [...callbacks.entries()][0];
    callbacks.delete(nextFrameId);
    nextCallback(32);
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it("cancels a queued UI flush during pair reset or component teardown", () => {
    let nextId = 0;
    const callbacks = new Map<number, FrameRequestCallback>();
    const flush = vi.fn();
    const cancel = vi.fn(id => { callbacks.delete(id); });
    const scheduler = createScannerFrameScheduler(
      callback => { const id = ++nextId; callbacks.set(id, callback); return id; },
      cancel,
      flush,
    );

    scheduler.schedule();
    scheduler.cancel();
    scheduler.cancel();
    expect(cancel).toHaveBeenCalledOnce();
    expect(callbacks.size).toBe(0);
    expect(flush).not.toHaveBeenCalled();
  });
});

describe("findSelectedPairDepthSnapshot", () => {
  const canonicalInstrumentId = "223e4567-e89b-42d3-a456-426614174000";
  const instrument = {
    canonicalInstrumentId,
    rawSymbol: "BTCUSDT",
    venue: "binance_spot",
  };
  const snapshot = (venue: string, symbol = "BTCUSDT") => ({
    canonicalInstrumentId,
    symbol,
    sourceId: venue,
    venue,
    sequence: 10,
    timestampMs: 1_800_000_000_000,
    bids: [{ price: 100, size: 1 }],
    asks: [{ price: 101, size: 1 }],
  });

  it("selects the exact venue and symbol when multiple venues share one canonical instrument", () => {
    const ctrader = snapshot("ctrader");
    const binance = snapshot("binance_spot");
    expect(findSelectedPairDepthSnapshot([ctrader, binance], instrument)).toBe(binance);
  });

  it("does not fall back to another venue or a different symbol", () => {
    expect(findSelectedPairDepthSnapshot([
      snapshot("ctrader"),
      snapshot("binance_spot", "BTCFDUSD"),
    ], instrument)).toBeUndefined();
  });

  it("matches canonical UUIDs regardless of provider UUID casing", () => {
    const upperCaseSnapshot = {
      ...snapshot("binance_spot"),
      canonicalInstrumentId: canonicalInstrumentId.toUpperCase(),
    };
    expect(findSelectedPairDepthSnapshot([upperCaseSnapshot], instrument)).toBe(upperCaseSnapshot);
  });
});

describe("scannerQuoteAssetLabel", () => {
  it("uses the selected instrument quote asset instead of assuming USDT", () => {
    expect(scannerQuoteAssetLabel({ quoteAsset: "USDT" })).toBe("USDT");
    expect(scannerQuoteAssetLabel({ quoteAsset: "BTC" })).toBe("BTC");
    expect(scannerQuoteAssetLabel({ quoteAsset: "FDUSD" })).toBe("FDUSD");
  });

  it("fails closed to a neutral label when quote metadata is missing or invalid", () => {
    expect(scannerQuoteAssetLabel(null)).toBe("quote asset");
    expect(scannerQuoteAssetLabel(undefined)).toBe("quote asset");
    expect(scannerQuoteAssetLabel({ quoteAsset: "usdt" })).toBe("quote asset");
    expect(scannerQuoteAssetLabel({ quoteAsset: "" })).toBe("quote asset");
  });
});

describe("describeScannerLargeVisibleLevels", () => {
  it("shows quote-denominated size, distance and aggregate price-level presence without implying individual order age", () => {
    expect(describeScannerLargeVisibleLevels([{
      side: "bid",
      price: 100,
      size: 5_000,
      quoteNotional: 500_000,
      distancePct: 0.5,
      observedDurationMs: 12_500,
      threshold: ">=500k quote",
    }], "USDT")).toEqual([
      "BID 500,000 USDT @ 100 · >=500k quote · 0.50% from midpoint · aggregate-level present 12.5s",
    ]);
  });

  it("marks missing duration and distance as unavailable and caps the rendered sample", () => {
    const levels = Array.from({ length: 12 }, (_, index) => ({
      side: "ask" as const,
      price: 101 + index,
      size: 10_000,
      quoteNotional: 1_010_000 + index,
      distancePct: null,
      observedDurationMs: null,
      threshold: ">=1M quote" as const,
    }));
    const result = describeScannerLargeVisibleLevels(levels, "USDT");
    expect(result).toHaveLength(10);
    expect(result[0]).toContain("distance unavailable");
    expect(result[0]).toContain("aggregate-level presence unavailable");
  });
});

describe("describeScannerRemovedLargeLevels", () => {
  it("reports removed aggregate levels with observed duration and disappearance interval", () => {
    expect(describeScannerRemovedLargeLevels([{
      side: "ask",
      price: 101,
      quoteNotional: 1_010_000,
      observedDurationMs: 8_000,
      removalIntervalMs: 100,
    }], "USDT")).toEqual([
      "ASK 1,010,000 USDT @ 101 · aggregate-level observed 8.0s · disappeared between snapshots in 100ms",
    ]);
  });

  it("does not invent an observed duration when provider continuity metadata is absent", () => {
    expect(describeScannerRemovedLargeLevels([{
      side: "bid",
      price: 99,
      quoteNotional: 600_000,
      observedDurationMs: null,
      removalIntervalMs: 250,
    }], "USDT")[0]).toContain("aggregate-level duration unavailable");
  });
});

describe("buildScannerCoverageDetails", () => {
  it("identifies validated coverage and lists exact missing or invalid catalogue symbols", () => {
    expect(buildScannerCoverageDetails({
      catalogSymbols: 4, eligibleSymbols: 2, rejectedRows: 1,
      missingSymbols: ["BADUSDT", "SOLBTC"],
    })).toBe("Validated 2/4; rejected rows 1; missing or invalid coverage 2. Symbols without a validated provider row: BADUSDT, SOLBTC.");
  });

  it("bounds the displayed sample while preserving the total uncovered count", () => {
    const missingSymbols = Array.from({ length: 10 }, (_, index) => `COIN${index}USDT`);
    expect(buildScannerCoverageDetails({
      catalogSymbols: 20, eligibleSymbols: 10, rejectedRows: 2, missingSymbols,
    })).toContain("COIN0USDT, COIN1USDT, COIN2USDT, COIN3USDT, COIN4USDT, COIN5USDT, COIN6USDT, COIN7USDT; +2 more");
  });

  it("reports complete provider coverage without implying full-depth or WSS coverage", () => {
    expect(buildScannerCoverageDetails({
      catalogSymbols: 3, eligibleSymbols: 3, rejectedRows: 0, missingSymbols: [],
    })).toBe("Validated 3/3; rejected rows 0; missing or invalid coverage 0. Every catalogue symbol returned a validated provider row.");
  });
});

describe("ScannerPairPanel", () => {
  beforeEach(() => {
    authState.user = null;
    authState.getIdToken.mockClear();
  });

  it("renders a cache-only scanner and does not expose a feed activation control", () => {
    const markup = renderToStaticMarkup(
      <ScannerPairPanel apiBaseUrl="https://example.invalid" marketDataApiBaseUrl="https://wss.example.invalid" isActive />,
    );

    expect(markup).toContain("Scanner Pair");
    expect(markup).toContain("Mode publik:");
    expect(markup).toContain("top-of-book REST tanpa login");
    expect(markup).toContain("Pair WSS tetap nonaktif");
    expect(markup).not.toContain("Login diperlukan");
    expect(markup).toContain("FEED INTEGRITY");
    expect(markup).toContain("60-second rolling accepted-event window");
    expect(markup).toContain("WAITING");
    expect(markup).toContain("READ-ONLY");
    expect(markup).toContain("Refresh cache");
    expect(markup).toContain('aria-label="Base pair selector"');
    expect(markup).toContain('aria-label="Refresh cached pair data"');
    expect(markup).toContain('aria-label="Scan Binance Spot catalogue pairs"');
    expect(markup).toContain("Scan public Binance Spot pairs");
    expect(markup).toContain("katalog publik exchangeInfo");
    expect(markup).toContain('aria-label="Auto-refresh Binance scanner every 15 seconds"');
    expect(markup).toContain('aria-label="Scanner ranking mode"');
    expect(markup).toContain("Spread terlebar");
    expect(markup).toContain("Imbalance absolut");
    expect(markup).toContain("Auto refresh 15 detik");
    expect(markup).toContain("Connect selected pair");
    expect(markup).toContain("Stop pair stream");
    expect(markup).toContain("Selected pair WSS");
    expect(markup).toContain("Trade count: —");
    expect(markup).toContain("Buy volume: —");
    expect(markup).toContain("Recent trades / sec: —");
    expect(markup).toContain("WAITING FOR ACTIVE STREAM");
    expect(markup).toContain('role="status"');
    expect(markup).toContain("tidak mengaktifkan WebSocket atau upstream");
    expect(markup).not.toContain("STREAM ON");
    expect(markup).not.toContain("GLOBAL ON");
  });


  it("closes the previous pair before activating the newly selected pair", async () => {
    const instrument: SpotInstrument = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      symbol: "ETHUSDT",
      rawSymbol: "ETHUSDT",
      baseAsset: "ETH",
      quoteAsset: "USDT",
      venue: "binance_spot",
    };
    const order: string[] = [];
    const stream = {
      stop: vi.fn(async () => { order.push("stop-old-pair"); }),
      start: vi.fn(async () => { order.push("start-new-pair"); return true; }),
    };
    const onSelectedPair = vi.fn(() => {
      order.push("reset-pair-metrics");
      order.push("select-new-pair");
    });
    const onStatus = vi.fn(status => order.push("status:" + status));

    await switchScannerSelectedPair({
      stream,
      instrument,
      resume: true,
      isCurrent: () => true,
      onSelectedPair,
      onStatus,
      onError: vi.fn(),
    });

    expect(order).toEqual([
      "stop-old-pair",
      "reset-pair-metrics",
      "select-new-pair",
      "status:connecting",
      "start-new-pair",
    ]);
    expect(stream.start).toHaveBeenCalledWith(instrument);
  });

  it("does not restart a stream when the user had already left it OFF", async () => {
    const instrument: SpotInstrument = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      symbol: "ETHUSDT",
      rawSymbol: "ETHUSDT",
      baseAsset: "ETH",
      quoteAsset: "USDT",
      venue: "binance_spot",
    };
    const stream = { stop: vi.fn().mockResolvedValue(undefined), start: vi.fn() };
    const onSelectedPair = vi.fn();

    await switchScannerSelectedPair({
      stream,
      instrument,
      resume: false,
      isCurrent: () => true,
      onSelectedPair,
      onStatus: vi.fn(),
      onError: vi.fn(),
    });

    expect(stream.stop).toHaveBeenCalledOnce();
    expect(onSelectedPair).toHaveBeenCalledOnce();
    expect(stream.start).not.toHaveBeenCalled();
  });

  it("does not start a stale pair handoff after a newer OFF or pair-change intent", async () => {
    const instrument: SpotInstrument = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      symbol: "ETHUSDT",
      rawSymbol: "ETHUSDT",
      baseAsset: "ETH",
      quoteAsset: "USDT",
      venue: "binance_spot",
    };
    let releaseStop!: () => void;
    let current = true;
    const stream = {
      stop: vi.fn(() => new Promise<void>(resolve => { releaseStop = resolve; })),
      start: vi.fn().mockResolvedValue(true),
    };
    const onSelectedPair = vi.fn();
    const switching = switchScannerSelectedPair({
      stream,
      instrument,
      resume: true,
      isCurrent: () => current,
      onSelectedPair,
      onStatus: vi.fn(),
      onError: vi.fn(),
    });

    current = false;
    releaseStop();
    await switching;

    expect(onSelectedPair).not.toHaveBeenCalled();
    expect(stream.start).not.toHaveBeenCalled();
  });

  it("fails closed when the previous socket shutdown cannot be confirmed", async () => {
    const instrument: SpotInstrument = {
      canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174000",
      symbol: "ETHUSDT",
      rawSymbol: "ETHUSDT",
      baseAsset: "ETH",
      quoteAsset: "USDT",
      venue: "binance_spot",
    };
    const failure = new Error("socket shutdown was not confirmed");
    const stream = {
      stop: vi.fn().mockRejectedValue(failure),
      start: vi.fn(),
    };
    const onSelectedPair = vi.fn();
    const onStatus = vi.fn();
    const onError = vi.fn();

    await switchScannerSelectedPair({
      stream,
      instrument,
      resume: true,
      isCurrent: () => true,
      onSelectedPair,
      onStatus,
      onError,
    });

    expect(onSelectedPair).not.toHaveBeenCalled();
    expect(stream.start).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenCalledWith("error");
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it("offers an explicit owner catalog bootstrap without enabling any feed", () => {
    authState.user = { uid: "owner" };
    const markup = renderToStaticMarkup(
      <ScannerPairPanel apiBaseUrl="https://example.invalid" isActive />,
    );

    expect(markup).toContain('aria-label="Sync Binance Spot catalogue"');
    expect(markup).toContain("katalog publik exchangeInfo");
    expect(markup).toContain("tanpa membuat ID kanonis atau menulis D1");
    expect(markup).toContain("Feed dan WebSocket tetap OFF");
    expect(markup).not.toContain("STREAM ON");
    expect(authState.getIdToken).not.toHaveBeenCalled();
  });
});


describe("stopScannerPairStream", () => {
  it("marks the stream closed only after upstream shutdown is confirmed", async () => {
    const order: string[] = [];
    await stopScannerPairStream({
      stream: { stop: vi.fn(async () => { order.push("upstream-closed"); }) },
      isMounted: () => true,
      onStatus: status => order.push("status:" + status),
      onError: vi.fn(),
    });
    expect(order).toEqual(["upstream-closed", "status:closed"]);
  });

  it("reports a failed shutdown instead of leaving the UI marked live", async () => {
    const failure = new Error("upstream close failed");
    const onStatus = vi.fn();
    const onError = vi.fn();
    await stopScannerPairStream({
      stream: { stop: vi.fn().mockRejectedValue(failure) },
      isMounted: () => true,
      onStatus,
      onError,
    });
    expect(onStatus).toHaveBeenCalledWith("error");
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it("does not update component state after unmount", async () => {
    const onStatus = vi.fn();
    const failure = new Error("upstream close failed after unmount");
    const onError = vi.fn();
    await stopScannerPairStream({
      stream: { stop: vi.fn().mockRejectedValue(failure) },
      isMounted: () => false,
      onStatus,
      onError,
    });
    expect(onStatus).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(failure);
  });
});
