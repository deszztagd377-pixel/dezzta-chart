import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { assertSpotCatalogReadback, fetchSpotInstruments, syncSpotCatalog, type SpotInstrument } from "../services/spotMarketDataClient";
import { spotMarketDataSeriesStore, useSpotMarketDataSeriesRevision } from "../services/spotMarketDataSeriesStore";
import { buildScannerPairCatalogOptions, compareScannerPairs, resolveScannerPairSelection, type ScannerPairBar } from "../services/scannerPairMath";
import { analyzeOrderBookSnapshot, describeOrderBookSnapshot, type OrderBookLargeVisibleLevel, type OrderBookSnapshot } from "../services/scannerPairOrderBook";
import { explainScannerPairEvidence } from "../services/scannerPairExplanation";
import {
  fetchBinanceSpotPublicCatalog,
  fetchBinanceSpotPublicScannerSnapshot,
  rankBinanceSpotScannerRows,
  type BinanceSpotPublicCatalogInstrument,
  type BinanceSpotPublicScannerSnapshot,
  type BinanceSpotScannerRankingMode,
} from "../services/binanceSpotBookTicker";
import { explainBinanceSpotTopOfBookPair } from "../services/binanceSpotScannerExplanation";
import { classifyBinanceSpotTopOfBookRegime } from "../services/binanceSpotScannerRegime";
import { scannerDepthSnapshotStore, useScannerDepthSnapshotCache } from "../services/scannerPairDepthStore";
import { startScannerSnapshotAutoRefresh } from "../services/scannerSnapshotAutoRefresh";
import { assessBinanceSpotSnapshotFreshness } from "../services/binanceSpotSnapshotFreshness";
import { compareBinanceSpotTopOfBookSnapshots, type BinanceSpotTopOfBookChangeSet } from "../services/binanceSpotTopOfBookChange";
import { isScannerTradeFlowFresh, ScannerPairTradeFlowAccumulator, type ScannerTradeFlowSnapshot } from "../services/scannerPairTradeFlow";
import { ScannerTradeActivityAccumulator, type ScannerTradeActivitySnapshot } from "../services/scannerPairTradeActivity";
import { ScannerLiquidityChangeAccumulator, type ScannerLiquidityChangeSnapshot, type ScannerRemovedLargeLevel } from "../services/scannerPairLiquidityChange";
import { ScannerSelectedPairStream } from "../services/scannerSelectedPairStream";
import { MpoFaeSelectedPairStream } from "../services/mpofaeSelectedPairStream";
import { MPOFAE_PROVIDERS, type MpoFaeProvider } from "../services/mpofaeWebSocketTicket";
import type { MpoFaeStreamState } from "../services/mpofaeWebSocketClient";
import { mpofaeMarketDataStore, useMpoFaeMarketDataSnapshot } from "../services/mpofaeMarketDataStore";
import "./ScannerPairPanel.css";

const MAX_BAR_AGE_MS = 180_000;
const MAX_LATEST_TIME_SKEW_MS = 60_000;
const TOP_OF_BOOK_PAGE_SIZE = 50;
const TOP_OF_BOOK_AUTO_REFRESH_MS = 15_000;

export function buildScannerCoverageDetails(snapshot: Pick<
  BinanceSpotPublicScannerSnapshot,
  "catalogSymbols" | "eligibleSymbols" | "missingSymbols" | "rejectedRows"
>): string {
  const missingSymbols = snapshot.missingSymbols;
  const sample = missingSymbols.slice(0, 8);
  const remainder = missingSymbols.length - sample.length;
  const missingDescription = sample.length
    ? `Symbols without a validated provider row: ${sample.join(", ")}${remainder > 0 ? `; +${remainder} more` : ""}.`
    : "Every catalogue symbol returned a validated provider row.";
  return `Validated ${snapshot.eligibleSymbols}/${snapshot.catalogSymbols}; rejected rows ${snapshot.rejectedRows}; missing or invalid coverage ${missingSymbols.length}. ${missingDescription}`;
}

type LoadState = "idle" | "loading" | "ready" | "error";

export async function stopScannerPairStream(options: {
  stream: Pick<ScannerSelectedPairStream, "stop">;
  isMounted: () => boolean;
  onStatus: (status: "closed" | "error") => void;
  onError: (error: Error) => void;
}): Promise<void> {
  try {
    await options.stream.stop();
    if (options.isMounted()) options.onStatus("closed");
  } catch (reason) {
    const error = reason instanceof Error ? reason : new Error("Scanner stream shutdown was not confirmed.");
    if (options.isMounted()) options.onStatus("error");
    options.onError(error);
  }
}

export async function switchScannerSelectedPair(options: {
  stream: Pick<ScannerSelectedPairStream, "start" | "stop">;
  instrument: SpotInstrument;
  resume: boolean;
  isCurrent: () => boolean;
  onSelectedPair: () => void;
  onStatus: (status: "closed" | "connecting" | "subscribed" | "error") => void;
  onError: (error: Error) => void;
}): Promise<void> {
  try {
    // Never request the next pair until the previous upstream socket is confirmed closed.
    await options.stream.stop();
    if (!options.isCurrent()) return;
    options.onSelectedPair();
    if (!options.resume) return;

    options.onStatus("connecting");
    const started = await options.stream.start(options.instrument);
    if (options.isCurrent() && !started) options.onStatus("closed");
  } catch (reason) {
    if (!options.isCurrent()) return;
    options.onStatus("error");
    options.onError(reason instanceof Error ? reason : new Error("Selected-pair handoff failed."));
  }
}
/** Coalesces high-frequency provider events into at most one UI publish per animation frame. */
export function createScannerFrameScheduler(
  requestFrame: (callback: FrameRequestCallback) => number,
  cancelFrame: (frameId: number) => void,
  flush: () => void,
): { schedule: () => void; cancel: () => void } {
  let pendingFrame: number | null = null;
  return {
    schedule() {
      if (pendingFrame !== null) return;
      pendingFrame = requestFrame(() => {
        pendingFrame = null;
        flush();
      });
    },
    cancel() {
      if (pendingFrame === null) return;
      cancelFrame(pendingFrame);
      pendingFrame = null;
    },
  };
}


function formatPercent(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(3)}%`;
}
function formatPoints(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(3)} pp`;
}
export function findSelectedPairDepthSnapshot(
  snapshots: readonly OrderBookSnapshot[],
  instrument: Pick<SpotInstrument, "canonicalInstrumentId" | "rawSymbol" | "venue">,
): OrderBookSnapshot | undefined {
  const canonicalInstrumentId = instrument.canonicalInstrumentId.toLowerCase();
  return snapshots.find(snapshot =>
    typeof snapshot.canonicalInstrumentId === "string" &&
    snapshot.canonicalInstrumentId.toLowerCase() === canonicalInstrumentId &&
    snapshot.symbol === instrument.rawSymbol &&
    snapshot.venue === instrument.venue,
  );
}

export function scannerQuoteAssetLabel(instrument: Pick<SpotInstrument, "quoteAsset"> | null | undefined): string {
  const quoteAsset = instrument?.quoteAsset;
  return typeof quoteAsset === "string" && /^[A-Z0-9]{2,12}$/.test(quoteAsset)
    ? quoteAsset
    : "quote asset";
}

export function describeScannerLargeVisibleLevels(
  levels: readonly OrderBookLargeVisibleLevel[],
  quoteAsset: string,
): string[] {
  return levels.slice(0, 10).map(level => {
    const distance = level.distancePct === null
      ? "distance unavailable"
      : `${level.distancePct.toFixed(2)}% from midpoint`;
    const presence = level.observedDurationMs === null
      ? "aggregate-level presence unavailable"
      : `aggregate-level present ${(level.observedDurationMs / 1000).toFixed(1)}s`;
    return `${level.side.toUpperCase()} ${formatDepth(level.quoteNotional)} ${quoteAsset} @ ${formatDepth(level.price)} · ${level.threshold} · ${distance} · ${presence}`;
  });
}

export function describeScannerRemovedLargeLevels(
  levels: readonly ScannerRemovedLargeLevel[],
  quoteAsset: string,
): string[] {
  return levels.slice(0, 5).map(level => {
    const presence = level.observedDurationMs === null
      ? "aggregate-level duration unavailable"
      : `aggregate-level observed ${(level.observedDurationMs / 1000).toFixed(1)}s`;
    return `${level.side.toUpperCase()} ${formatDepth(level.quoteNotional)} ${quoteAsset} @ ${formatDepth(level.price)} · ${presence} · disappeared between snapshots in ${level.removalIntervalMs}ms`;
  });
}

function formatDepth(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(value);
}
function formatSignedDepth(value: number): string {
  return `${value >= 0 ? "+" : ""}${formatDepth(value)}`;
}

const ScannerPairPanel: React.FC<{ apiBaseUrl: string; marketDataApiBaseUrl: string; isActive: boolean }> = ({ apiBaseUrl, marketDataApiBaseUrl, isActive }) => {
  const { user, getIdToken } = useAuth();
  const [instruments, setInstruments] = useState<SpotInstrument[]>([]);
  const [baseId, setBaseId] = useState("");
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [error, setError] = useState("");
  const [catalogSyncState, setCatalogSyncState] = useState<"idle" | "syncing">("idle");
  const [catalogSyncMessage, setCatalogSyncMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [topOfBookSnapshot, setTopOfBookSnapshot] = useState<BinanceSpotPublicScannerSnapshot | null>(null);
  const [topOfBookChangeSet, setTopOfBookChangeSet] = useState<BinanceSpotTopOfBookChangeSet | null>(null);
  const [publicScannerCatalog, setPublicScannerCatalog] = useState<BinanceSpotPublicCatalogInstrument[] | null>(null);
  const [topOfBookCatalogSource, setTopOfBookCatalogSource] = useState<"owner_d1" | "public_exchange_info" | null>(null);
  const [topOfBookState, setTopOfBookState] = useState<LoadState>("idle");
  const [topOfBookError, setTopOfBookError] = useState("");
  const [topOfBookAutoRefresh, setTopOfBookAutoRefresh] = useState(false);
  const [topOfBookRanking, setTopOfBookRanking] = useState<BinanceSpotScannerRankingMode>("quote_notional");
  const [topOfBookPage, setTopOfBookPage] = useState(0);
  const [scannerLiveStatus, setScannerLiveStatus] = useState<"closed" | "connecting" | "subscribed" | "error">("closed");
  const [scannerLiveError, setScannerLiveError] = useState("");
  const [scannerLiveEventCount, setScannerLiveEventCount] = useState(0);
  const [mpofaeLiveStatus, setMpoFaeLiveStatus] = useState<MpoFaeStreamState>("closed");
  const [mpofaeLiveError, setMpoFaeLiveError] = useState("");
  const [mpofaeEventCount, setMpoFaeEventCount] = useState(0);
  const [mpofaeLastSource, setMpoFaeLastSource] = useState("");
  const [mpofaeProviderStatuses, setMpoFaeProviderStatuses] = useState<Partial<Record<MpoFaeProvider, string>>>({});
  const [mpofaeRequested, setMpoFaeRequested] = useState(false);
  const isMounted = useRef(false);
  const pairSwitchGeneration = useRef(0);
  const tradeFlowAccumulator = useRef(new ScannerPairTradeFlowAccumulator());
  const [tradeFlowSnapshot, setTradeFlowSnapshot] = useState<ScannerTradeFlowSnapshot | null>(null);
  const tradeActivityAccumulator = useRef(new ScannerTradeActivityAccumulator());
  const [tradeActivitySnapshot, setTradeActivitySnapshot] = useState<ScannerTradeActivitySnapshot | null>(null);
  const liquidityChangeAccumulator = useRef(new ScannerLiquidityChangeAccumulator());
  const [liquidityChangeSnapshot, setLiquidityChangeSnapshot] = useState<ScannerLiquidityChangeSnapshot | null>(null);
  const accumulatorPairKey = useRef("");
  const topOfBookController = useRef<AbortController | null>(null);
  const refreshTopOfBookRef = useRef<() => Promise<void>>(async () => {});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pendingLiveEventCount = useRef(0);
  const pendingTradeFlowSnapshot = useRef<ScannerTradeFlowSnapshot | null>(null);
  const pendingTradeActivitySnapshot = useRef<ScannerTradeActivitySnapshot | null>(null);
  const pendingLiquidityChangeSnapshot = useRef<ScannerLiquidityChangeSnapshot | null>(null);
  const scannerFrameScheduler = useRef<ReturnType<typeof createScannerFrameScheduler> | null>(null);
  if (scannerFrameScheduler.current === null) {
    scannerFrameScheduler.current = createScannerFrameScheduler(
      callback => window.requestAnimationFrame(callback),
      frameId => window.cancelAnimationFrame(frameId),
      () => {
        const eventCount = pendingLiveEventCount.current;
        pendingLiveEventCount.current = 0;
        if (eventCount > 0) setScannerLiveEventCount(count => count + eventCount);
        const tradeFlow = pendingTradeFlowSnapshot.current;
        pendingTradeFlowSnapshot.current = null;
        if (tradeFlow) setTradeFlowSnapshot(tradeFlow);
        const tradeActivity = pendingTradeActivitySnapshot.current;
        pendingTradeActivitySnapshot.current = null;
        if (tradeActivity) setTradeActivitySnapshot(tradeActivity);
        const liquidityChange = pendingLiquidityChangeSnapshot.current;
        pendingLiquidityChangeSnapshot.current = null;
        if (liquidityChange) setLiquidityChangeSnapshot(liquidityChange);
      },
    );
  }
  const resetSelectedPairAccumulators = useCallback((instrument: SpotInstrument) => {
    const pairKey = `${instrument.canonicalInstrumentId.toLowerCase()}:${instrument.rawSymbol}`;
    if (accumulatorPairKey.current === pairKey) return;
    accumulatorPairKey.current = pairKey;
    // Do not allow a queued frame from the previous pair to overwrite the new pair's metrics.
    scannerFrameScheduler.current?.cancel();
    pendingTradeFlowSnapshot.current = null;
    pendingTradeActivitySnapshot.current = null;
    pendingLiquidityChangeSnapshot.current = null;
    const pendingCount = pendingLiveEventCount.current;
    pendingLiveEventCount.current = 0;
    if (pendingCount > 0) setScannerLiveEventCount(count => count + pendingCount);
    const identity = {
      canonicalInstrumentId: instrument.canonicalInstrumentId,
      rawSymbol: instrument.rawSymbol,
    };
    tradeFlowAccumulator.current.reset(identity);
    setTradeFlowSnapshot(tradeFlowAccumulator.current.snapshot());
    tradeActivityAccumulator.current.reset(identity);
    setTradeActivitySnapshot(tradeActivityAccumulator.current.snapshot(Date.now()));
    liquidityChangeAccumulator.current.reset();
    setLiquidityChangeSnapshot(null);
  }, []);
  const depthCache = useScannerDepthSnapshotCache();
  const providerSeriesRevision = useSpotMarketDataSeriesRevision();
  const selectedPairStream = useMemo(() => new ScannerSelectedPairStream({
    httpApiBaseUrl: apiBaseUrl,
    marketDataApiBaseUrl,
    getIdToken,
    onEvent: (event, instrument) => {
      pendingLiveEventCount.current += 1;
      if (event.type === "trade" && tradeFlowAccumulator.current.publish(event, instrument)) {
        pendingTradeFlowSnapshot.current = tradeFlowAccumulator.current.snapshot();
      }
      if (event.type === "trade" && tradeActivityAccumulator.current.publish(event, instrument)) {
        pendingTradeActivitySnapshot.current = tradeActivityAccumulator.current.snapshot(Date.now());
      }
      if (event.type === "kline") spotMarketDataSeriesStore.publishUpdate(instrument, event);
      if (event.type === "depth_update") {
        const selected = instruments.find(item => item.canonicalInstrumentId === instrument.canonicalInstrumentId);
        if (selected && scannerDepthSnapshotStore.publish(event, {
          canonicalInstrumentId: selected.canonicalInstrumentId,
          rawSymbol: selected.rawSymbol,
          venue: selected.venue,
        })) {
          const latestSnapshot = findSelectedPairDepthSnapshot(
            scannerDepthSnapshotStore.getSnapshot().snapshots,
            selected,
          );
          if (latestSnapshot) {
            const change = liquidityChangeAccumulator.current.publish(latestSnapshot);
            if (change) pendingLiquidityChangeSnapshot.current = change;
          }
        }
      }
      scannerFrameScheduler.current?.schedule();
    },
    onStatus: status => setScannerLiveStatus(status),
    onError: reason => {
      setScannerLiveError(reason.message);
      setScannerLiveStatus("error");
    },
  }), [apiBaseUrl, marketDataApiBaseUrl, getIdToken, instruments]);
  const mpofaeSelectedPairStream = useMemo(() => new MpoFaeSelectedPairStream({
    httpApiBaseUrl: apiBaseUrl,
    marketDataApiBaseUrl,
    providers: MPOFAE_PROVIDERS,
    getIdToken,
    onMessage: message => {
      if (message.type === "provider_status") {
        setMpoFaeProviderStatuses(current => ({ ...current, [message.provider]: message.status }));
      } else if (message.type === "market_data") {
        if (mpofaeMarketDataStore.publish(message)) {
          setMpoFaeEventCount(count => count + 1);
          setMpoFaeLastSource(message.provider + " · " + message.venue);
        }
      } else if (message.type === "book_reset") {
        mpofaeMarketDataStore.publish(message);
      }
    },
    onStatus: setMpoFaeLiveStatus,
    onError: reason => {
      setMpoFaeLiveError(reason.message);
      setMpoFaeLiveStatus("error");
    },
  }), [apiBaseUrl, marketDataApiBaseUrl, getIdToken]);

  useEffect(() => {
    if (!isActive) {
      void mpofaeSelectedPairStream.stop().then(() => {
        setMpoFaeRequested(false);
        setMpoFaeLiveStatus("closed");
      }).catch(reason => {
        setMpoFaeLiveError(reason instanceof Error ? reason.message : "MPOFAE OFF was not confirmed.");
        setMpoFaeLiveStatus("error");
      });
    }
    return () => {
      void mpofaeSelectedPairStream.stop().catch(reason => {
        console.error("MPOFAE stream shutdown was not confirmed after unmount.", reason);
      });
    };
  }, [mpofaeSelectedPairStream, isActive]);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      scannerFrameScheduler.current?.cancel();
      pendingLiveEventCount.current = 0;
      pendingTradeFlowSnapshot.current = null;
      pendingTradeActivitySnapshot.current = null;
      pendingLiquidityChangeSnapshot.current = null;
    };
  }, []);

  useEffect(() => () => {
    pairSwitchGeneration.current += 1;
    void stopScannerPairStream({
      stream: selectedPairStream,
      isMounted: () => isMounted.current,
      onStatus: setScannerLiveStatus,
      onError: reason => {
        if (isMounted.current) setScannerLiveError(reason.message);
        else console.error("Scanner stream shutdown was not confirmed after unmount.", reason);
      },
    });
  }, [selectedPairStream, isActive]);

  // Re-evaluate cached-bar freshness while the scanner is visible. This is a
  // local clock only: it does not poll the API, open a socket, or consume quota.
  useEffect(() => {
    if (!isActive) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, [isActive]);

  useEffect(() => {
    if (!isActive || !apiBaseUrl.trim()) {
      setLoadState("idle");
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoadState("loading");
    setError("");
    void fetchSpotInstruments({ baseUrl: apiBaseUrl, signal: controller.signal })
      .then(items => {
        if (!active || controller.signal.aborted) return;
        setInstruments(items);
        setBaseId(current => resolveScannerPairSelection(items, current));
        setLoadState("ready");
      })
      .catch(reason => {
        if (!active || controller.signal.aborted) return;
        setInstruments([]);
        setLoadState("error");
        setError(reason instanceof Error ? reason.message : "Katalog instrumen tidak tersedia.");
      });
    return () => { active = false; controller.abort(); };
  }, [apiBaseUrl, isActive]);

  useEffect(() => {
    if (!isActive) {
      topOfBookController.current?.abort();
      topOfBookController.current = null;
      setTopOfBookSnapshot(null);
      setTopOfBookChangeSet(null);
      setTopOfBookCatalogSource(null);
      setTopOfBookState("idle");
      setTopOfBookError("");
      setTopOfBookAutoRefresh(false);
      return;
    }
    return () => {
      topOfBookController.current?.abort();
      topOfBookController.current = null;
    };
  }, [isActive]);

  const syncCatalog = async () => {
    if (!user || !apiBaseUrl.trim() || catalogSyncState === "syncing") return;
    setCatalogSyncState("syncing");
    setCatalogSyncMessage("");
    setError("");
    try {
      const idToken = await getIdToken();
      const catalogSnapshot = await fetchBinanceSpotPublicCatalog();
      const result = await syncSpotCatalog({ baseUrl: apiBaseUrl, idToken, catalogSnapshot });
      const items = await fetchSpotInstruments({ baseUrl: apiBaseUrl, idToken });
      assertSpotCatalogReadback(result, items);
      setInstruments(items);
      setBaseId(current => resolveScannerPairSelection(items, current));
      setLoadState("ready");
      setCatalogSyncMessage(
        `Katalog Binance Spot tersinkron: ${result.symbolCount} simbol. Feed dan WebSocket tetap OFF sampai diaktifkan secara terpisah.`,
      );
    } catch (reason) {
      setCatalogSyncMessage("");
      setError(reason instanceof Error ? reason.message : "Sinkronisasi katalog Binance Spot gagal.");
    } finally {
      setCatalogSyncState("idle");
    }
  };

  const refreshTopOfBook = async () => {
    if (!isActive || topOfBookController.current) return;
    const controller = new AbortController();
    topOfBookController.current = controller;
    setTopOfBookState("loading");
    setTopOfBookError("");
    try {
      let scannerInstruments: readonly { rawSymbol: string; baseAsset: string; quoteAsset: string }[];
      let catalogueSource: "owner_d1" | "public_exchange_info";
      if (instruments.length > 0) {
        scannerInstruments = instruments.map(instrument => ({
          rawSymbol: instrument.rawSymbol,
          baseAsset: instrument.baseAsset,
          quoteAsset: instrument.quoteAsset,
        }));
        catalogueSource = "owner_d1";
      } else {
        const publicCatalog = publicScannerCatalog ?? (
          await fetchBinanceSpotPublicCatalog({ signal: controller.signal })
        ).instruments;
        if (controller.signal.aborted) return;
        if (publicScannerCatalog === null) setPublicScannerCatalog([...publicCatalog]);
        scannerInstruments = publicCatalog;
        catalogueSource = "public_exchange_info";
      }
      const snapshot = await fetchBinanceSpotPublicScannerSnapshot({
        instruments: scannerInstruments,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setTopOfBookChangeSet(compareBinanceSpotTopOfBookSnapshots(topOfBookSnapshot, snapshot));
      setTopOfBookSnapshot(snapshot);
      setTopOfBookCatalogSource(catalogueSource);
      setTopOfBookPage(0);
      setTopOfBookState("ready");
    } catch (reason) {
      if (controller.signal.aborted) return;
      setTopOfBookState("error");
      setTopOfBookError(reason instanceof Error ? reason.message : "Binance top-of-book snapshot unavailable.");
    } finally {
      if (topOfBookController.current === controller) topOfBookController.current = null;
    }
  };

  refreshTopOfBookRef.current = refreshTopOfBook;
  useEffect(() => {
    if (!isActive || !topOfBookAutoRefresh) return;
    return startScannerSnapshotAutoRefresh(
      () => refreshTopOfBookRef.current(),
      TOP_OF_BOOK_AUTO_REFRESH_MS,
      {
        onLifecycleStop: () => {
          topOfBookController.current?.abort();
          topOfBookController.current = null;
          setTopOfBookAutoRefresh(false);
        },
      },
    );
  }, [isActive, topOfBookAutoRefresh]);

  const cached = useMemo(() => {
    const bars: ScannerPairBar[] = [];
    let cachedSeriesCount = 0;
    for (const instrument of instruments) {
      const snapshot = spotMarketDataSeriesStore.getSnapshot({
        canonicalInstrumentId: instrument.canonicalInstrumentId,
        rawSymbol: instrument.rawSymbol,
      });
      if (snapshot.candles.length < 2) continue;
      cachedSeriesCount += 1;
      const previous = snapshot.candles[snapshot.candles.length - 2];
      const latest = snapshot.candles[snapshot.candles.length - 1];
      bars.push({
        canonicalInstrumentId: instrument.canonicalInstrumentId,
        symbol: instrument.rawSymbol,
        previousClose: Number(previous.close),
        latestClose: Number(latest.close),
        previousTimestampMs: previous.openTimeMs,
        latestTimestampMs: latest.openTimeMs,
      });
    }
    return { bars, cachedSeriesCount };
  }, [instruments, revision, providerSeriesRevision]);

  const availableBars = useMemo(() => cached.bars.filter(bar =>
    Number.isFinite(bar.latestTimestampMs) && nowMs >= bar.latestTimestampMs &&
    nowMs - bar.latestTimestampMs <= MAX_BAR_AGE_MS
  ), [cached.bars, nowMs]);
  const selectablePairOptions = useMemo(() => buildScannerPairCatalogOptions(
    instruments,
    new Set(availableBars.map(bar => bar.canonicalInstrumentId)),
  ), [instruments, availableBars]);
  const result = useMemo(() => baseId
    ? compareScannerPairs(availableBars, baseId, nowMs, {
        maxBarAgeMs: MAX_BAR_AGE_MS,
        maxLatestTimeSkewMs: MAX_LATEST_TIME_SKEW_MS,
      })
    : null, [availableBars, baseId, nowMs]);

  useEffect(() => {
    if (instruments.length && !instruments.some(instrument => instrument.canonicalInstrumentId === baseId)) {
      setBaseId(resolveScannerPairSelection(instruments, baseId));
    }
  }, [instruments, baseId]);

  const rankedTopOfBookRows = useMemo(
    () => rankBinanceSpotScannerRows(topOfBookSnapshot?.rows ?? [], topOfBookRanking),
    [topOfBookSnapshot, topOfBookRanking],
  );
  const topOfBookFreshness = topOfBookSnapshot
    ? assessBinanceSpotSnapshotFreshness(topOfBookSnapshot.receivedAtMs, nowMs)
    : null;
  const topOfBookChangeBySymbol = useMemo(() => new Map(
    (topOfBookChangeSet?.changes ?? []).map(change => [change.symbol, change] as const),
  ), [topOfBookChangeSet]);
  const topOfBookPageCount = Math.max(1, Math.ceil(rankedTopOfBookRows.length / TOP_OF_BOOK_PAGE_SIZE));
  const topOfBookPageRows = rankedTopOfBookRows.slice(
    topOfBookPage * TOP_OF_BOOK_PAGE_SIZE,
    (topOfBookPage + 1) * TOP_OF_BOOK_PAGE_SIZE,
  );
  const topOfBookRankingLabel = topOfBookRanking === "spread"
    ? "spread terlebar"
    : topOfBookRanking === "imbalance"
      ? "absolute imbalance terbesar"
      : "quote notional terbesar";
  const baseInstrument = instruments.find(item => item.canonicalInstrumentId === baseId);
  const mpofaeDataSnapshot = useMpoFaeMarketDataSnapshot(baseInstrument?.canonicalInstrumentId ?? null);
  const excludedCount = result?.excluded.length ?? 0;
  useEffect(() => {
    const selected = instruments.find(item => item.canonicalInstrumentId === baseId);
    if (!selected) {
      accumulatorPairKey.current = "";
      setTradeFlowSnapshot(null);
      setTradeActivitySnapshot(null);
      setLiquidityChangeSnapshot(null);
      return;
    }
    resetSelectedPairAccumulators(selected);
  }, [baseId, instruments, resetSelectedPairAccumulators]);

  // Age the 5-second activity window even when no new trades arrive, so quiet
  // or disconnected streams cannot leave stale metrics looking current.
  useEffect(() => {
    setTradeActivitySnapshot(tradeActivityAccumulator.current.snapshot(nowMs));
  }, [nowMs]);
  useEffect(() => {
    if (isActive) return;
    liquidityChangeAccumulator.current.reset();
    setLiquidityChangeSnapshot(null);
  }, [isActive]);

  const depthRows = useMemo(() => depthCache.snapshots.map(snapshot => ({
    snapshot,
    analysis: analyzeOrderBookSnapshot(snapshot, {
      nowMs,
      maxSnapshotAgeMs: 5_000,
      maxFutureSkewMs: 500,
      maxLevelsPerSide: 50,
    }),
  })), [depthCache, nowMs]);
  const freshDepthRows = depthRows.filter(row => row.analysis.ok);
  const selectedDepthSnapshot = baseInstrument
    ? findSelectedPairDepthSnapshot(depthCache.snapshots, baseInstrument)
    : undefined;
  const selectedDepthRow = selectedDepthSnapshot
    ? depthRows.find(row => row.snapshot === selectedDepthSnapshot)
    : undefined;
  const selectedDepthFeedIntegrity = selectedDepthRow?.snapshot.feedIntegrity ?? null;
  const hasTradeFlowObservation = Boolean(baseInstrument && isScannerTradeFlowFresh(tradeFlowSnapshot, nowMs, undefined, baseInstrument));
  const hasLiveActivityWindow = scannerLiveStatus === "subscribed" &&
    tradeActivitySnapshot?.canonicalInstrumentId === baseId.toLowerCase();
  const freshDepthByInstrument = useMemo(() => new Map(
    freshDepthRows.flatMap(row => row.analysis.ok
      ? [[row.analysis.canonicalInstrumentId, row.analysis] as const]
      : []),
  ), [freshDepthRows]);

  return (
    <section className="scanner-pair" aria-labelledby="scanner-pair-title">
      <header className="scanner-pair__header">
        <div>
          <p className="scanner-pair__eyebrow">READ-ONLY · LIVE REST + CACHED MARKET DATA</p>
          <h2 id="scanner-pair-title">Scanner Pair</h2>
          <p>Perbandingan perubahan harga relatif dari candle Binance Spot yang sudah tersimpan.</p>
        </div>
        <span className={`scanner-pair__status scanner-pair__status--${loadState}`} role="status" aria-live="polite">
          {loadState === "loading" ? "LOADING" : loadState === "ready" ? "CACHE ONLY" : loadState === "error" ? "UNAVAILABLE" : "IDLE"}
        </span>
      </header>

      {!user && <p className="scanner-pair__message">Mode publik: tombol Scan public Binance Spot pairs membaca katalog dan top-of-book REST tanpa login. Pair WSS tetap nonaktif sampai katalog kanonis server dan otorisasi server tersedia.</p>}
      {error && <p className="scanner-pair__message scanner-pair__message--error" role="alert">{error}</p>}

      <div className="scanner-pair__controls">
        <label>
          <span>Base pair</span>
          <select aria-label="Base pair selector" value={baseId} disabled={!instruments.length} onChange={event => {
            const nextId = event.target.value;
            const nextInstrument = instruments.find(item => item.canonicalInstrumentId === nextId);
            if (!nextInstrument || nextId === baseId) return;
            const generation = ++pairSwitchGeneration.current;
            const resume = scannerLiveStatus === "subscribed" || scannerLiveStatus === "connecting";
            void switchScannerSelectedPair({
              stream: selectedPairStream,
              instrument: nextInstrument,
              resume,
              isCurrent: () => pairSwitchGeneration.current === generation && isActive,
              onSelectedPair: () => {
                // Reset pair-scoped metrics synchronously before the next socket can emit.
                resetSelectedPairAccumulators(nextInstrument);
                setBaseId(nextId);
                if (mpofaeRequested) {
                  setMpoFaeEventCount(0);
                  setMpoFaeLiveError("");
                  setMpoFaeLiveStatus("connecting");
                  void mpofaeSelectedPairStream.start({ canonicalInstrumentId: nextInstrument.canonicalInstrumentId })
                    .then(started => { if (!started) setMpoFaeRequested(mpofaeSelectedPairStream.requiresOffConfirmation); })
                    .catch(reason => {
                      setMpoFaeRequested(mpofaeSelectedPairStream.requiresOffConfirmation);
                      setMpoFaeLiveError(reason instanceof Error ? reason.message : "MPOFAE pair switch failed.");
                      setMpoFaeLiveStatus("error");
                    });
                }
              },
              onStatus: setScannerLiveStatus,
              onError: reason => {
                setScannerLiveError(reason.message);
                setScannerLiveStatus("error");
              },
            });
          }}>
            {!selectablePairOptions.length && <option value="">Katalog pair belum tersedia</option>}
            {selectablePairOptions.map(option => (
              <option key={option.canonicalInstrumentId} value={option.canonicalInstrumentId}>
                {option.rawSymbol}{option.hasFreshBars ? "" : " · menunggu candle segar"}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Ranking top-of-book</span>
          <select aria-label="Scanner ranking mode" value={topOfBookRanking} onChange={event => setTopOfBookRanking(event.target.value as BinanceSpotScannerRankingMode)}>
            <option value="quote_notional">Likuiditas Level 1</option>
            <option value="spread">Spread terlebar</option>
            <option value="imbalance">Imbalance absolut</option>
          </select>
        </label>
        <button type="button" aria-label="Connect selected pair live stream" onClick={() => {
          if (!baseInstrument || !isActive || !user) return;
          pairSwitchGeneration.current += 1;
          setScannerLiveError("");
          setScannerLiveEventCount(0);
          setScannerLiveStatus("connecting");
          void selectedPairStream.start(baseInstrument).catch(reason => {
            setScannerLiveError(reason instanceof Error ? reason.message : "Selected-pair WSS connection failed.");
            setScannerLiveStatus("error");
          });
        }} disabled={!isActive || !user || !baseInstrument || scannerLiveStatus === "connecting" || scannerLiveStatus === "subscribed"}>
          {scannerLiveStatus === "connecting" ? "Connecting…" : scannerLiveStatus === "subscribed" ? "Pair stream live" : "Connect selected pair"}
        </button>
        <button type="button" aria-label="Connect MPOFAE selected pair providers" onClick={() => {
          if (!baseInstrument || !isActive || !user || mpofaeRequested) return;
          setMpoFaeRequested(true);
          setMpoFaeLiveError("");
          setMpoFaeEventCount(0);
          setMpoFaeProviderStatuses({});
          setMpoFaeLiveStatus("connecting");
          void mpofaeSelectedPairStream.start({ canonicalInstrumentId: baseInstrument.canonicalInstrumentId })
            .then(started => { if (!started) setMpoFaeRequested(mpofaeSelectedPairStream.requiresOffConfirmation); })
            .catch(reason => {
              setMpoFaeRequested(mpofaeSelectedPairStream.requiresOffConfirmation);
              setMpoFaeLiveError(reason instanceof Error ? reason.message : "MPOFAE provider connection failed.");
              setMpoFaeLiveStatus("error");
            });
        }} disabled={!isActive || !user || !baseInstrument || mpofaeRequested}>
          {mpofaeRequested ? "MPOFAE requested" : "Connect MPOFAE providers"}
        </button>
        <button type="button" aria-label="Stop MPOFAE providers" onClick={() => {
          void mpofaeSelectedPairStream.stop().then(() => {
            setMpoFaeRequested(false);
            setMpoFaeLiveError("");
            setMpoFaeLiveStatus("closed");
          }).catch(reason => {
            setMpoFaeLiveError(reason instanceof Error ? reason.message : "MPOFAE account OFF was not confirmed.");
            setMpoFaeLiveStatus("error");
          });
        }} disabled={!mpofaeRequested}>
          Stop MPOFAE
        </button>
        <button type="button" aria-label="Stop selected pair live stream" onClick={() => {
          pairSwitchGeneration.current += 1;
          void selectedPairStream.stop().catch(reason => {
            setScannerLiveError(reason instanceof Error ? reason.message : "Selected-pair WSS shutdown was not confirmed.");
            setScannerLiveStatus("error");
          });
        }} disabled={scannerLiveStatus === "closed"}>
          Stop pair stream
        </button>
        <button type="button" aria-label="Refresh cached pair data" onClick={() => setRevision(value => value + 1)} disabled={!isActive}>
          Refresh cache
        </button>
        <button type="button" aria-label="Scan Binance Spot catalogue pairs" onClick={() => void refreshTopOfBook()} disabled={!isActive || topOfBookState === "loading"}>
          {topOfBookState === "loading"
            ? "Loading…"
            : instruments.length
              ? "Scan " + Math.min(instruments.length, 10_000).toLocaleString() + " catalogue pairs"
              : "Scan public Binance Spot pairs"}
        </button>
        <label className="scanner-pair__auto-refresh">
          <input type="checkbox" aria-label="Auto-refresh Binance scanner every 15 seconds" checked={topOfBookAutoRefresh} disabled={!isActive} onChange={event => setTopOfBookAutoRefresh(event.target.checked)} />
          <span>Auto refresh 15 detik · REST</span>
        </label>
      </div>

      {isActive && user && apiBaseUrl.trim() && instruments.length === 0 && loadState !== "loading" && (
        <div className="scanner-pair__catalog-bootstrap">
          <p>Katalog kanonis Binance Spot belum tersedia di Cloudflare D1. Pemindaian Level 1 tetap dapat memakai katalog publik exchangeInfo tanpa membuat ID kanonis atau menulis D1; pemilihan pair, candle, depth penuh, dan selected-pair WSS tetap menunggu sinkronisasi owner ke D1. Feed dan WebSocket tetap OFF sampai ON manual dilakukan secara terpisah.</p>
          <button
            type="button"
            aria-label="Sync Binance Spot catalogue"
            onClick={() => void syncCatalog()}
            disabled={catalogSyncState === "syncing"}
          >
            {catalogSyncState === "syncing" ? "Syncing catalogue…" : "Sync Binance Spot catalogue"}
          </button>
        </div>
      )}
      {catalogSyncMessage && <p className="scanner-pair__message" role="status">{catalogSyncMessage}</p>}
      <section className="scanner-pair__live-control" aria-label="Selected pair WebSocket status">
        <p role="status">Selected pair WSS: <strong>{scannerLiveStatus.toUpperCase()}</strong> · {baseInstrument?.rawSymbol ?? "No pair selected"} · {scannerLiveEventCount} provider events</p>
        {scannerLiveError && <p className="scanner-pair__message scanner-pair__message--error" role="alert">{scannerLiveError}</p>}
        <div className="scanner-pair__mpofae-status" aria-label="MPOFAE provider feed status">
          <p role="status">MPOFAE WSS: <strong>{mpofaeLiveStatus.toUpperCase()}</strong> · {mpofaeEventCount} market-data events · {mpofaeLastSource || "No provider event received"}</p>
          <p>Venue books stay separate. ON is explicit through Connect; Stop persists account-wide MPOFAE OFF. Provider rights and global gate are enforced by the backend.</p>
          <p>{MPOFAE_PROVIDERS.map(provider => provider + ": " + (mpofaeProviderStatuses[provider] ?? "NOT CONNECTED")).join(" · ")}</p>
          <p>Venue-isolated event store: {mpofaeDataSnapshot.sources.length > 0 ? mpofaeDataSnapshot.sources.map(source => `${source.provider} · ${source.venue} · ${source.eventCount} events · ${source.lastEventType ?? "no event"} · ${source.bookState}`).join(" | ") : "No MPOFAE event stored for this pair."}</p>
          {mpofaeLiveError && <p className="scanner-pair__message scanner-pair__message--error" role="alert">{mpofaeLiveError}</p>}
        </div>
        <p>Hanya pair terpilih yang berlangganan. Pair lain tidak membuka stream. Global server harus sudah ON secara manual di kontrol Spot.</p>
        <div className="scanner-pair__trade-flow" aria-live="polite" aria-label="Selected pair live trade flow">
          <strong>{hasTradeFlowObservation && scannerLiveStatus === "subscribed" ? "LIVE AGG-TRADE FLOW" : hasTradeFlowObservation ? "LAST SESSION AGG-TRADE FLOW" : (tradeFlowSnapshot?.canonicalInstrumentId === baseId.toLowerCase() && tradeFlowSnapshot?.rawSymbol === baseInstrument?.rawSymbol && (tradeFlowSnapshot?.tradeCount ?? 0) > 0) ? "STALE AGG-TRADE FLOW" : "WAITING FOR LIVE AGG-TRADE FLOW"} · {tradeFlowSnapshot?.canonicalInstrumentId === baseId.toLowerCase() && tradeFlowSnapshot?.rawSymbol === baseInstrument?.rawSymbol ? tradeFlowSnapshot.rawSymbol : baseInstrument?.rawSymbol ?? "—"}</strong>
          <span>Trade count: {hasTradeFlowObservation ? tradeFlowSnapshot?.tradeCount : "—"}</span>
          <span>Buy volume: {hasTradeFlowObservation ? tradeFlowSnapshot?.buyBaseVolume.toLocaleString(undefined, { maximumFractionDigits: 8 }) : "—"}</span>
          <span>Sell volume: {hasTradeFlowObservation ? tradeFlowSnapshot?.sellBaseVolume.toLocaleString(undefined, { maximumFractionDigits: 8 }) : "—"}</span>
          <span>CVD base: {hasTradeFlowObservation ? tradeFlowSnapshot?.cvdBase.toLocaleString(undefined, { maximumFractionDigits: 8 }) : "—"}</span>
          <span>CVD quote: {hasTradeFlowObservation ? tradeFlowSnapshot?.cvdQuote.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—"}</span>
          <div className="scanner-pair__activity" data-state={tradeActivitySnapshot?.state ?? "insufficient_baseline"}>
            <strong>TRADE ACTIVITY · {!hasLiveActivityWindow ? "WAITING FOR ACTIVE STREAM" : tradeActivitySnapshot?.state === "surge" ? "SURGE OBSERVED" : tradeActivitySnapshot?.state === "normal" ? "BASELINE RANGE" : "BUILDING BASELINE"}</strong>
            <span>Recent trades / sec: {hasLiveActivityWindow ? tradeActivitySnapshot?.tradesPerSecond.toFixed(2) : "—"}</span>
            <span>Quote notional / sec ({scannerQuoteAssetLabel(baseInstrument)}): {hasLiveActivityWindow ? tradeActivitySnapshot?.quoteNotionalPerSecond.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—"}</span>
            <span>Activity vs prior 55s: {!hasLiveActivityWindow ? "waiting for active stream" : tradeActivitySnapshot?.activityMultiple === null || tradeActivitySnapshot?.activityMultiple === undefined ? "insufficient baseline" : `${tradeActivitySnapshot.activityMultiple.toFixed(2)}×`}</span>
            <small>5-second observed Binance aggTrade window versus the preceding 55 seconds. Surge means elevated trade frequency only; it is not a price-direction forecast.</small>
          </div>
          <small>Source: Binance Spot aggTrade · 60-second rolling accepted-event window · resets on pair change. CVD is executed taker flow, not resting liquidity or participant identity.</small>
        </div>
      </section>

      <div className="scanner-pair__coverage" aria-live="polite">
        <span>Katalog: <strong>{instruments.length}</strong></span>
        <span>Cache 2+ candle: <strong>{cached.cachedSeriesCount}</strong></span>
        <span>Fresh: <strong>{availableBars.length}</strong></span>
        <span>Excluded: <strong>{excludedCount}</strong></span>
      </div>

      <section className="scanner-pair__live-book" aria-labelledby="scanner-pair-live-book-title">
        <header>
          <div>
            <h3 id="scanner-pair-live-book-title">All-catalog top-of-book snapshots · Binance Spot</h3>
            <p>Satu snapshot publik mencakup simbol dari katalog Spot aktif yang disinkronkan dari exchangeInfo, lintas quote asset, maksimal 3.000 baris. Ranking quote notional dikelompokkan menurut quote asset agar satuan berbeda tidak dibandingkan; spread dan imbalance Level 1 dapat dibandingkan lintas pair. Ini bukan full depth dan tidak membuka WebSocket.</p>
          </div>
          <strong>{topOfBookSnapshot ? `${topOfBookSnapshot.rows.length} rows · ${topOfBookSnapshot.eligibleSymbols}/${topOfBookSnapshot.catalogSymbols} valid` : topOfBookState.toUpperCase()}</strong>
        </header>
        {topOfBookError && <p className="scanner-pair__message scanner-pair__message--error" role="alert">{topOfBookError}</p>}
        {!topOfBookSnapshot && topOfBookState !== "loading" && !topOfBookError && (
          <p className="scanner-pair__depth-empty">Belum ada snapshot live. Tekan Scan catalogue pairs untuk mengambil satu snapshot publik Binance.</p>
        )}
        {topOfBookSnapshot && (
          <>
            <p className="scanner-pair__live-meta">Sumber: Binance public REST · katalog {topOfBookCatalogSource === "owner_d1" ? "owner-synced D1" : "public exchangeInfo"} · status {topOfBookFreshness?.state.toUpperCase() ?? "INVALID"} · umur lokal {topOfBookFreshness?.ageMs === null || topOfBookFreshness?.ageMs === undefined ? "tidak valid" : (topOfBookFreshness.ageMs / 1000).toFixed(1) + " detik"} · {topOfBookSnapshot.requestCount} request · {topOfBookSnapshot.eligibleSymbols}/{topOfBookSnapshot.catalogSymbols} simbol katalog valid · {topOfBookSnapshot.missingSymbols.length} simbol tanpa baris tervalidasi · {topOfBookSnapshot.rejectedRows} baris ditolak · ranking {topOfBookRankingLabel} · diterima {new Date(topOfBookSnapshot.receivedAtMs).toLocaleTimeString()}</p>
            <p className="scanner-pair__live-meta" role="status" aria-live="polite">
              {buildScannerCoverageDetails(topOfBookSnapshot)}
            </p>
            {topOfBookFreshness?.state !== "fresh" && (
              <p className="scanner-pair__message scanner-pair__message--error" role="status">
                Snapshot top-of-book sudah stale atau timestamp lokal tidak valid. Data tetap ditampilkan sebagai observasi historis, bukan kondisi live terkini. Ambil snapshot baru untuk memperbarui.
              </p>
            )}
            <div className="scanner-pair__table-wrap">
              <table className="scanner-pair__table scanner-pair__live-table">
                <thead><tr><th>Rank</th><th>Pair</th><th>Quote</th><th>Spread (bps)</th><th>Best bid</th><th>Best ask</th><th>Bid notional</th><th>Ask notional</th><th>Top-level imbalance</th><th>Combined notional</th><th>Δ since prior snapshot</th><th>Regime observasi</th><th>Pair evidence</th></tr></thead>
                <tbody>
                  {topOfBookPageRows.map(({ rank, ticker, quoteAsset, metrics, bestLevelQuoteNotional }) => {
                    const interpretation = explainBinanceSpotTopOfBookPair(ticker, metrics, quoteAsset);
                    const regime = classifyBinanceSpotTopOfBookRegime(ticker.symbol, metrics, quoteAsset);
                    return <tr key={ticker.symbol}>
                      <td>{rank}</td>
                      <td>{ticker.symbol}</td>
                      <td>{quoteAsset}</td>
                      <td>{metrics.spreadBps.toFixed(3)}</td>
                      <td>{ticker.bidPrice} × {ticker.bidQuantity}</td>
                      <td>{ticker.askPrice} × {ticker.askQuantity}</td>
                      <td>{formatDepth(metrics.bidNotional)}</td>
                      <td>{formatDepth(metrics.askNotional)}</td>
                      <td>{formatPercent(metrics.imbalance * 100)}</td>
                      <td>{formatDepth(bestLevelQuoteNotional)}</td>
                      <td className="scanner-pair__pair-evidence">{(() => {
                        const change = topOfBookChangeBySymbol.get(ticker.symbol);
                        if (!topOfBookChangeSet) return "Baseline: belum ada snapshot pembanding.";
                        if (!change) return "Tidak ada observasi pair pembanding dengan quote asset yang sama.";
                        return `Observed ${ (change.intervalMs / 1000).toFixed(1) }s · bid ${formatSignedDepth(change.bidNotionalDelta)} ${quoteAsset} · ask ${formatSignedDepth(change.askNotionalDelta)} ${quoteAsset} · combined ${formatSignedDepth(change.combinedNotionalDelta)} ${quoteAsset} · imbalance Δ ${formatPoints(change.imbalanceDelta * 100)} · spread Δ ${formatSignedDepth(change.spreadBpsDelta)} bps · bid/ask price Δ ${formatPercent(change.bidPriceDeltaPct)} / ${formatPercent(change.askPriceDeltaPct)}`;
                      })()}</td>
                      <td>{regime?.summary ?? "Regime tidak tersedia: metrik top-of-book tidak valid."}</td>
                      <td className="scanner-pair__pair-evidence">{interpretation} Best level only; not full depth, a wall, spoofing, or iceberg proof.</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <div className="scanner-pair__pagination" aria-label="Scanner result pages">
              <span>Menampilkan {rankedTopOfBookRows.length === 0 ? 0 : topOfBookPage * TOP_OF_BOOK_PAGE_SIZE + 1}–{Math.min((topOfBookPage + 1) * TOP_OF_BOOK_PAGE_SIZE, rankedTopOfBookRows.length)} dari {rankedTopOfBookRows.length} pair valid · halaman {topOfBookPage + 1}/{topOfBookPageCount}</span>
              <button type="button" aria-label="Previous scanner page" disabled={topOfBookPage === 0} onClick={() => setTopOfBookPage(page => Math.max(0, page - 1))}>Sebelumnya</button>
              <button type="button" aria-label="Next scanner page" disabled={topOfBookPage + 1 >= topOfBookPageCount} onClick={() => setTopOfBookPage(page => Math.min(topOfBookPageCount - 1, page + 1))}>Berikutnya</button>
            </div>
          </>
        )}
      </section>

      {!availableBars.length && loadState === "ready" && (
        <div className="scanner-pair__empty">
          <strong>Belum ada data cache multi-pair yang memenuhi batas freshness.</strong>
          <span>Scanner tidak membuka stream otomatis dan tidak meminta semua pair aktif. Buka pair secara manual untuk memperoleh candle provider, lalu kembali ke Scanner Pair.</span>
        </div>
      )}

      {availableBars.length > 0 && !result && (
        <p className="scanner-pair__message">Base pair belum memiliki dua candle valid atau tidak sebanding waktunya.</p>
      )}

      {result && (
        <>
          <div className="scanner-pair__summary">
            <span>BASE · {baseInstrument?.rawSymbol ?? "—"}</span>
            <strong>{formatPercent(result.baseReturnPct)}</strong>
            <small>{result.rows.length} pair dibandingkan · ranking berdasarkan |selisih return|, bukan prediksi arah.</small>
          </div>
          <div className="scanner-pair__table-wrap">
            <table className="scanner-pair__table">
              <thead><tr><th>Rank</th><th>Pair</th><th>Return</th><th>Δ vs base</th><th>Pair-specific evidence</th></tr></thead>
              <tbody>
                {result.rows.map((row, index) => (
                  <tr key={row.canonicalInstrumentId}>
                    <td>{index + 1}</td>
                    <td>{row.symbol}</td>
                    <td>{formatPercent(row.returnPct)}</td>
                    <td>{formatPoints(row.deltaVsBasePctPoints)}</td>
                    <td className="scanner-pair__pair-evidence">{explainScannerPairEvidence(
                      row,
                      baseInstrument?.rawSymbol ?? "base pair",
                      freshDepthByInstrument.get(row.canonicalInstrumentId) ?? null,
                      { tradeFlow: tradeFlowSnapshot, liquidityChange: liquidityChangeSnapshot, nowMs },
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <section className="scanner-pair__depth" aria-labelledby="scanner-pair-depth-title">
        <header>
          <div>
            <h3 id="scanner-pair-depth-title">Order book depth · Binance Spot</h3>
            <p>Snapshot provider tervalidasi per pair; imbalance hanya dihitung saat bid dan ask sama-sama terlihat. Band 0.5–10% dan presence memakai level yang benar-benar terlihat, maksimal umur 5 detik.</p>
          </div>
          <strong>{freshDepthRows.length} fresh</strong>
        </header>
        <div className="scanner-pair__feed-integrity" data-state={!selectedDepthFeedIntegrity ? "unavailable" : selectedDepthRow?.analysis.ok ? "observed" : "stale"} aria-live="polite">
          <strong>FEED INTEGRITY · {baseInstrument?.rawSymbol ?? "SELECT PAIR"} · {selectedDepthRow ? (selectedDepthRow.analysis.ok ? "FRESH" : "STALE") : "WAITING"}</strong>
          {selectedDepthFeedIntegrity ? (
            <>
              <span>Sequence gaps: {selectedDepthFeedIntegrity.sequenceGaps}</span>
              <span>Out-of-order: {selectedDepthFeedIntegrity.outOfOrderFrames}</span>
              <span>Duplicate / replay: {selectedDepthFeedIntegrity.duplicateOrReplayFrames}</span>
              <span>Event ingest age: {selectedDepthFeedIntegrity.ingestAgeMs === null ? "clock skew / unavailable" : selectedDepthFeedIntegrity.ingestAgeMs + " ms"}</span>
            </>
          ) : <span>Belum ada telemetry integrity dari snapshot depth pair aktif.</span>}
          <small>Counter berasal dari sesi upstream Binance dan reset saat upstream reconnect. Event ingest age adalah waktu terima Worker dikurangi event timestamp bursa; bukan end-to-end client latency.</small>
        </div>
        <div className="scanner-pair__liquidity-change" data-state={liquidityChangeSnapshot?.state ?? "waiting"} aria-live="polite">
          <strong>VISIBLE LIQUIDITY CHANGE · {liquidityChangeSnapshot?.symbol ?? baseInstrument?.rawSymbol ?? "SELECT PAIR"}</strong>
          {liquidityChangeSnapshot?.state === "observed" && liquidityChangeSnapshot.bid && liquidityChangeSnapshot.ask ? (
            <>
              <span>Bid net: {formatDepth(liquidityChangeSnapshot.bid.netQuoteDelta)} quote</span>
              <span>Bid added / removed: {formatDepth(liquidityChangeSnapshot.bid.addedQuote)} / {formatDepth(liquidityChangeSnapshot.bid.removedQuote)}</span>
              <span>Ask net: {formatDepth(liquidityChangeSnapshot.ask.netQuoteDelta)} quote</span>
              <span>Ask added / removed: {formatDepth(liquidityChangeSnapshot.ask.addedQuote)} / {formatDepth(liquidityChangeSnapshot.ask.removedQuote)}</span>
              <span>Sequence: {liquidityChangeSnapshot.previousSequence} → {liquidityChangeSnapshot.sequence} · {(liquidityChangeSnapshot.intervalMs ?? 0)} ms</span>
              {liquidityChangeSnapshot.removedLargeLevels?.length ? (
                <span>
                  Large aggregate levels disappeared: {describeScannerRemovedLargeLevels(
                    liquidityChangeSnapshot.removedLargeLevels,
                    scannerQuoteAssetLabel(baseInstrument),
                  ).join("; ")}
                  {liquidityChangeSnapshot.removedLargeLevels.length > 5
                    ? `; +${liquidityChangeSnapshot.removedLargeLevels.length - 5} more`
                    : ""}
                </span>
              ) : (
                <span>No qualifying ≥500k quote aggregate level disappeared in this interval.</span>
              )}
            </>
          ) : <span>{liquidityChangeSnapshot ? "Baseline captured; waiting for the next consecutive depth snapshot." : "Menunggu dua snapshot depth berurutan untuk pair aktif."}</span>}
          <small>Perubahan quote notional pada level harga agregat yang terlihat di dua snapshot Binance berurutan. Penambahan/penarikan level bukan bukti spoofing, iceberg, atau identitas pelaku.</small>
        </div>
        {freshDepthRows.length === 0 ? (
          <p className="scanner-pair__depth-empty">Belum ada snapshot depth segar. Scanner tidak membuka stream tambahan; buka pair secara manual untuk menerima feed.</p>
        ) : (
          <div className="scanner-pair__table-wrap">
            <table className="scanner-pair__table scanner-pair__depth-table">
              <thead><tr><th>Pair</th><th>Spread (bps)</th><th>Bid depth</th><th>Ask depth</th><th>Imbalance</th><th>Top concentration B/A</th><th>Imbalance by distance</th><th>Largest visible level B/A</th><th>Observed price-level presence</th><th>Large visible levels ≥500k quote</th><th>Interpretasi snapshot</th></tr></thead>
              <tbody>
                {freshDepthRows.map(({ snapshot, analysis }) => {
                  if (!analysis.ok) return null;
                  const quoteAsset = instruments.find(instrument =>
                    instrument.canonicalInstrumentId.toLowerCase() === snapshot.canonicalInstrumentId.toLowerCase(),
                  )?.quoteAsset ?? "quote asset";
                  const largeLevelDetails = describeScannerLargeVisibleLevels(analysis.largeVisibleLevels, quoteAsset);
                  return (
                  <tr key={snapshot.canonicalInstrumentId}>
                    <td>{analysis.symbol}</td>
                    <td>{analysis.spreadBps === null ? "—" : analysis.spreadBps.toFixed(3)}</td>
                    <td>{formatDepth(analysis.bidDepth)}</td>
                    <td>{formatDepth(analysis.askDepth)}</td>
                    <td>{analysis.depthImbalance === null ? "Incomplete · one-sided" : formatPercent(analysis.depthImbalance * 100)}</td>
                    <td>{formatPercent(analysis.bidTopLevelConcentration * 100)} / {formatPercent(analysis.askTopLevelConcentration * 100)}</td>
                    <td className="scanner-pair__bands">{analysis.depthBands
                      ? analysis.depthBands.map(band => (
                        <span key={band.distancePct} className={band.imbalance === null ? "scanner-pair__bands--incomplete" : undefined}>{band.distancePct}%: {band.imbalance === null ? (band.bidDepth === 0 && band.askDepth === 0 ? "No visible depth" : "One-sided · incomplete") : formatPercent(band.imbalance * 100)}</span>
                      ))
                      : "Midpoint tidak tersedia"}</td>
                    <td className="scanner-pair__bands">
                      <span>Bid: {analysis.largestBidLevel ? `${formatDepth(analysis.largestBidLevel.quoteNotional)} quote · ${analysis.largestBidLevel.distancePct === null ? "—" : analysis.largestBidLevel.distancePct.toFixed(2) + "%"}` : "—"}</span>
                      <span>Ask: {analysis.largestAskLevel ? `${formatDepth(analysis.largestAskLevel.quoteNotional)} quote · ${analysis.largestAskLevel.distancePct === null ? "—" : analysis.largestAskLevel.distancePct.toFixed(2) + "%"}` : "—"}</span>
                    </td>
                    <td className="scanner-pair__bands">
                      <span>Bid max: {analysis.maxBidLevelPresenceMs === null ? "—" : `${(analysis.maxBidLevelPresenceMs / 1000).toFixed(1)}s`}</span>
                      <span>Ask max: {analysis.maxAskLevelPresenceMs === null ? "—" : `${(analysis.maxAskLevelPresenceMs / 1000).toFixed(1)}s`}</span>
                    </td>
                    <td className="scanner-pair__bands">
                      {largeLevelDetails.length ? (
                        <>
                          {largeLevelDetails.map((detail, index) => (
                            <span key={`${snapshot.canonicalInstrumentId}:large-level:${index}`}>{detail}</span>
                          ))}
                          {analysis.largeVisibleLevels.length > largeLevelDetails.length && (
                            <span>+{analysis.largeVisibleLevels.length - largeLevelDetails.length} more visible levels</span>
                          )}
                        </>
                      ) : "No visible aggregate level ≥500k quote."}
                    </td>
                    <td className="scanner-pair__interpretation">{describeOrderBookSnapshot(analysis)}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <footer className="scanner-pair__footnote">
        Halaman ini tidak mengaktifkan WebSocket atau upstream. Scanner top-of-book memakai katalog owner-synced D1 bila tersedia; jika D1 kosong, fallback membaca katalog publik exchangeInfo Binance tanpa membuat canonical ID atau menulis D1. Satu snapshot bookTicker manual atau satu request tiap 15 detik hanya berjalan setelah opt-in dan berhenti saat halaman tidak aktif. Maksimal 3.000 baris Level 1 yang benar-benar dikembalikan Binance ditampilkan lintas quote asset; ranking notional dikelompokkan menurut quote asset. Pemilihan pair, candle, depth penuh, dan selected-pair WSS tetap memerlukan instrumen kanonis D1. Analitik order book penuh hanya memakai snapshot depth Binance tervalidasi yang terakhir diterima; snapshot kedaluwarsa otomatis dikeluarkan. Band jarak dihitung relatif terhadap midpoint snapshot. Durasi observed price-level adalah keberadaan level harga agregat pada snapshot berurutan, bukan umur satu order individual dan bukan bukti iceberg atau spoofing.
      </footer>
    </section>
  );
};

export default ScannerPairPanel;
