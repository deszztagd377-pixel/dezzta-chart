import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import {
  createChart,
  CandlestickSeries,
} from 'lightweight-charts';
import type { CandlestickData, IChartApi } from 'lightweight-charts';
import type { Timeframe } from '../types';
import type { FuturesContractDto } from '../types/instrumentCatalogApi';
import { demoCandles, getDemoCandleValidationErrors } from '../data/demoCandles';
import { ohlcvSeriesSupervisorRegistry } from '../services/ohlcvSeriesSupervisorRegistry';
import { getOhlcvStreamLifecycle } from '../services/ohlcvStreamLifecycle';
import { resetMarketDataSnapshot, isSameMarketSeriesIdentity } from '../services/marketDataStore';
import { marketDataSeriesStore } from '../services/marketDataSeriesStore';
import { useMarketDataSeriesSnapshot } from '../services/useMarketDataSeriesSnapshot';
import { toCandlestickSeriesData } from '../utils/candlestickSeriesData';
import { buildChartOptions } from '../utils/chartOptions';
import { getMeasurableChartSize } from '../utils/chartViewport';
import { getBucketIdentityForTimeframe } from '../utils/ohlcvBucketPolicy';
import { canRequestOhlcvStream } from '../services/ohlcvStreamPolicy';
import { sqliteOhlcvRepository } from '../services/sqliteOhlcvRepository';

interface CandlestickChartProps {
  /** Whether the chart tab is active; inactive tabs must release live streams. */
  isActive: boolean;
  timeframe: Timeframe;
  showGrid: boolean;
  selectedContract: FuturesContractDto | null;
  pairEnabled: boolean;
  secondTimeframesEnabled: boolean;
  marketDataApiBaseUrl: string;
  httpApiBaseUrl: string;
}

type MarketDataStatus = 'demo' | 'loading' | 'ready' | 'degraded' | 'unavailable' | 'error';

const CandlestickChart: React.FC<CandlestickChartProps> = ({
  isActive,
  timeframe,
  showGrid,
  selectedContract,
  pairEnabled,
  secondTimeframesEnabled,
  marketDataApiBaseUrl,
  httpApiBaseUrl,
}) => {
  const { user, getIdToken } = useAuth();
  const demoFallbackEnabled = import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_MARKET_DATA === 'true';
  const fallbackCandles = demoFallbackEnabled ? demoCandles : [];
  const panelOwnerId = useId();
  const marketDataIdentity = useMemo(() => {
    if (!selectedContract) return null;
    const bucketIdentity = getBucketIdentityForTimeframe(
      timeframe,
      selectedContract.session_calendar_id,
      selectedContract.session_calendar_version,
    );
    return {
      dataset: selectedContract.dataset,
      publisherId: selectedContract.publisher_id,
      instrumentId: selectedContract.instrument_id,
      rawSymbol: selectedContract.raw_symbol,
      timeframe,
      ...bucketIdentity,
    };
  }, [selectedContract, timeframe]);
  const marketDataSnapshot = useMarketDataSeriesSnapshot(marketDataIdentity);
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const setSeriesDataRef = useRef<((data: CandlestickData[]) => void) | null>(null);
  const updateSeriesRef = useRef<((data: CandlestickData) => void) | null>(null);
  const lastRenderedRevisionRef = useRef<number | null>(null);
  const lastRenderedTimestampRef = useRef<number | null>(null);

  const [isChartReady, setIsChartReady] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [marketDataStatus, setMarketDataStatus] = useState<MarketDataStatus>(demoFallbackEnabled ? 'demo' : 'unavailable');
  const [marketDataDetail, setMarketDataDetail] = useState<string | null>(
    demoFallbackEnabled
      ? 'Development-only sample OHLC candles are enabled.'
      : 'No verified backend bars are available. Synthetic candles are disabled.',
  );
  const [streamLifecycle, setStreamLifecycle] = useState(() => getOhlcvStreamLifecycle(
    typeof navigator === 'undefined' || navigator.onLine,
    typeof document === 'undefined' ? 'visible' : document.visibilityState,
  ));

  // Mobile browsers may suspend timers while the app is backgrounded.
  // Pause on hidden/pagehide/offline; resume with a fresh authenticated
  // supervisor and snapshot on visible/pageshow/online.
  useEffect(() => {
    const syncLifecycle = () => {
      setStreamLifecycle(getOhlcvStreamLifecycle(
        navigator.onLine,
        document.visibilityState,
      ));
    };
    const pauseForPageHide = () => {
      setStreamLifecycle(getOhlcvStreamLifecycle(navigator.onLine, 'hidden'));
    };

    window.addEventListener('online', syncLifecycle);
    window.addEventListener('offline', syncLifecycle);
    window.addEventListener('pageshow', syncLifecycle);
    window.addEventListener('pagehide', pauseForPageHide);
    document.addEventListener('visibilitychange', syncLifecycle);
    syncLifecycle();

    return () => {
      window.removeEventListener('online', syncLifecycle);
      window.removeEventListener('offline', syncLifecycle);
      window.removeEventListener('pageshow', syncLifecycle);
      window.removeEventListener('pagehide', pauseForPageHide);
      document.removeEventListener('visibilitychange', syncLifecycle);
    };
  }, []);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const chartOptions = buildChartOptions(timeframe, showGrid);

    let chart: IChartApi | null = null;
    let observer: ResizeObserver | null = null;
    let removeWindowResizeListener: (() => void) | null = null;
    let isActive = true;

    try {
      if (demoFallbackEnabled) {
        const validationErrors = getDemoCandleValidationErrors(demoCandles);
        if (validationErrors.length > 0) {
          throw new Error(`Invalid demo candle fixture: ${validationErrors.join(' ')}`);
        }
      }

      const activeChart = createChart(container, chartOptions);
      chart = activeChart;
      chartRef.current = activeChart;

      const candleSeries = activeChart.addSeries(CandlestickSeries, {
        upColor: '#26a69a',
        downColor: '#ef5350',
        borderDownColor: '#ef5350',
        borderUpColor: '#26a69a',
        wickDownColor: '#ef5350',
        wickUpColor: '#26a69a',
      });

      setSeriesDataRef.current = (data) => candleSeries.setData(data);
      updateSeriesRef.current = (data) => candleSeries.update(data);
      lastRenderedRevisionRef.current = null;
      lastRenderedTimestampRef.current = null;
      candleSeries.setData(fallbackCandles);
      activeChart.timeScale().fitContent();

      const updateChartSize = () => {
        if (!isActive) return;

        const size = getMeasurableChartSize(container.getBoundingClientRect());
        if (size) {
          activeChart.resize(size.width, size.height);
          setIsChartReady(true);
        }
      };

      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(updateChartSize);
        observer.observe(container);
      } else {
        window.addEventListener('resize', updateChartSize, { passive: true });
        removeWindowResizeListener = () => {
          window.removeEventListener('resize', updateChartSize);
        };
      }

      updateChartSize();
    } catch (error) {
      console.error('DEZZTA CHART initialization failed:', error);
      if (isActive) {
        setChartError('Chart could not be initialized. Please reload the page.');
      }
      observer?.disconnect();
      removeWindowResizeListener?.();
      chart?.remove();
      chartRef.current = null;
      setSeriesDataRef.current = null;
      updateSeriesRef.current = null;
      lastRenderedRevisionRef.current = null;
      lastRenderedTimestampRef.current = null;
      return;
    }

    return () => {
      isActive = false;
      observer?.disconnect();
      removeWindowResizeListener?.();
      chart?.remove();
      chartRef.current = null;
      setSeriesDataRef.current = null;
      updateSeriesRef.current = null;
      lastRenderedRevisionRef.current = null;
      lastRenderedTimestampRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    chart.timeScale().applyOptions({
      secondsVisible: timeframe.endsWith('s'),
    });
  }, [timeframe]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    chart.applyOptions({
      grid: {
        vertLines: { visible: showGrid },
        horzLines: { visible: showGrid },
      },
    });
  }, [showGrid]);

  useEffect(() => {
    if (!isChartReady || !marketDataIdentity) return;
    let active = true;
    void sqliteOhlcvRepository.loadSeries(marketDataIdentity).then((cached) => {
      if (!active || !cached) return;
      const current = marketDataSeriesStore.peekSnapshot(marketDataIdentity);
      // A live backend snapshot always outranks a cache read that finishes late.
      if (current.source === 'backend' && current.bars.length > 0) return;
      const savedAt = cached.updatedAtMs > 0
        ? new Date(cached.updatedAtMs).toISOString()
        : 'unknown time';
      marketDataSeriesStore.publishSnapshot({
        identity: marketDataIdentity,
        status: 'degraded',
        source: 'cache',
        bars: cached.candles,
        detail: `Local SQLite cache · ${cached.snapshot.provenance?.provider ?? 'provider'} · saved ${savedAt}. Cached candles are stale until refreshed.`,
      });
    }).catch((error) => {
      if (active) console.warn('DEZZTA local OHLCV cache read failed:', error);
    });
    return () => {
      active = false;
    };
  }, [isChartReady, marketDataIdentity]);

  // Each chart reads only its canonical series key. The keyed external store
  // prevents another panel's selection or updates from replacing this snapshot.
  useEffect(() => {
    if (!isChartReady || !selectedContract || !marketDataIdentity) return;

    const snapshot = marketDataSnapshot;
    if (!isSameMarketSeriesIdentity(snapshot.identity, marketDataIdentity)) return;

    const hasRetainedValidatedBars = (snapshot.source === 'backend' || snapshot.source === 'cache') &&
      snapshot.bars.length > 0;
    if (snapshot.status === 'loading') {
      if (hasRetainedValidatedBars) {
        setMarketDataStatus('degraded');
        setMarketDataDetail('Revalidating the stream. Last verified candles remain visible until the new snapshot arrives.');
      } else {
        setSeriesDataRef.current?.(fallbackCandles);
        lastRenderedRevisionRef.current = null;
        lastRenderedTimestampRef.current = null;
        setMarketDataStatus('loading');
        setMarketDataDetail(snapshot.detail ?? 'Waiting for a fresh validated snapshot.');
      }
      return;
    }

    if (snapshot.status === 'unavailable' || snapshot.status === 'error') {
      if (hasRetainedValidatedBars) {
        setMarketDataStatus('degraded');
        setMarketDataDetail(snapshot.detail ?? 'The stream is unavailable. Last verified candles remain visible.');
      } else {
        setSeriesDataRef.current?.(fallbackCandles);
        lastRenderedRevisionRef.current = null;
        lastRenderedTimestampRef.current = null;
        setMarketDataStatus(snapshot.status);
        setMarketDataDetail(snapshot.detail ?? 'No verified backend bars are available.');
      }
      return;
    }

    if ((snapshot.source !== 'backend' && snapshot.source !== 'cache') ||
        (snapshot.status !== 'ready' && snapshot.status !== 'degraded')) return;
    const candles = toCandlestickSeriesData(snapshot.bars);
    if (candles.length === 0) return;

    const lastChange = snapshot.lastChange;
    if (
      lastChange.type === 'update' &&
      lastRenderedRevisionRef.current === snapshot.revision - 1 &&
      lastRenderedTimestampRef.current !== null &&
      lastChange.bar.timestamp >= lastRenderedTimestampRef.current &&
      updateSeriesRef.current
    ) {
      const updateCandle = toCandlestickSeriesData([lastChange.bar])[0];
      if (updateCandle) updateSeriesRef.current(updateCandle);
      else setSeriesDataRef.current?.(candles);
    } else {
      // Snapshot replacements, missed revisions, and historical corrections
      // require a full ordered setData. Normal newest-candle updates use the
      // Lightweight Charts incremental API to avoid redrawing the full series.
      setSeriesDataRef.current?.(candles);
    }

    lastRenderedRevisionRef.current = snapshot.revision;
    lastRenderedTimestampRef.current = snapshot.bars[snapshot.bars.length - 1].timestamp;
    setMarketDataStatus(snapshot.status);
    setMarketDataDetail(snapshot.detail ?? `${candles.length} validated bars · ${timeframe}`);
  }, [isChartReady, selectedContract, timeframe, marketDataIdentity, marketDataSnapshot]);

  useEffect(() => {
    if (!isChartReady || !setSeriesDataRef.current) return;

    if (!selectedContract) {
      const status = demoFallbackEnabled ? 'demo' : 'unavailable';
      const detail = demoFallbackEnabled
        ? 'Development-only sample candles. No contract is selected.'
        : 'No contract is selected. Synthetic OHLC candles are disabled.';
      setSeriesDataRef.current(fallbackCandles);
      setMarketDataStatus(status);
      setMarketDataDetail(detail);
      resetMarketDataSnapshot(
        null,
        status,
        demoFallbackEnabled
          ? 'Development sample candles are excluded from indicator calculations.'
          : 'No verified backend OHLCV series is selected.',
      );
      return;
    }

    const identity = marketDataIdentity;
    if (!identity) return;

    const resetSelectedSeries = (
      status: 'loading' | 'unavailable',
      detail: string,
    ) => {
      marketDataSeriesStore.reset(identity, status, detail);
    };
    const hasRetainedValidatedBars = () => {
      const snapshot = marketDataSeriesStore.peekSnapshot(identity);
      return (snapshot.source === 'backend' || snapshot.source === 'cache') && snapshot.bars.length > 0;
    };

    // Selection alone is not consent to consume market-data resources. The
    // pair switch and global seconds switch are enforced before lease acquire.
    if (!canRequestOhlcvStream(timeframe, pairEnabled, secondTimeframesEnabled)) {
      const detail = !pairEnabled
        ? 'Pair market data is OFF. No live subscription is requested.'
        : 'Second-based timeframe streaming is OFF. No live subscription is requested.';
      if (hasRetainedValidatedBars()) {
        // Stop transport but keep the last verified candles as a static snapshot.
        setMarketDataStatus('degraded');
        setMarketDataDetail(`${detail} Last verified candles remain visible without live updates.`);
      } else {
        setSeriesDataRef.current(fallbackCandles);
        lastRenderedRevisionRef.current = null;
        lastRenderedTimestampRef.current = null;
        setMarketDataStatus('unavailable');
        setMarketDataDetail(detail);
        resetSelectedSeries('unavailable', detail);
      }
      return;
    }

    // A canonical ID must come from the validated instrument catalog. Never
    // derive it from raw_symbol or provider instrument identifiers.
    if (!selectedContract.canonical_instrument_id) {
      if (hasRetainedValidatedBars()) {
        setMarketDataStatus('degraded');
        setMarketDataDetail('No active canonical mapping is available for live streaming. Validated local SQLite candles remain visible as stale data.');
      } else {
        setSeriesDataRef.current(fallbackCandles);
        setMarketDataStatus('unavailable');
        setMarketDataDetail('This contract has no active canonical registry mapping; authenticated streaming is disabled.');
        resetSelectedSeries('unavailable', 'No active canonical instrument mapping exists.');
      }
      return;
    }

    if (!user) {
      if (hasRetainedValidatedBars()) {
        setMarketDataStatus('degraded');
        setMarketDataDetail('Firebase sign-in is required for live updates. Validated local SQLite candles remain visible as stale data.');
      } else {
        setSeriesDataRef.current(fallbackCandles);
        setMarketDataStatus('unavailable');
        setMarketDataDetail('Sign in with Firebase to request authenticated backend data.');
        resetSelectedSeries('unavailable', 'Firebase sign-in is required.');
      }
      return;
    }

    if (!isActive || !streamLifecycle.shouldConnect) {
      const detail = !isActive
        ? 'Chart tab is inactive. Authenticated market-data streaming is paused to conserve connection and server quota.'
        : streamLifecycle.reason === 'offline'
          ? 'Device is offline. Authenticated market-data streaming is paused until connectivity returns.'
          : 'Chart is in the background. Streaming is paused until the app becomes visible again.';
      if (hasRetainedValidatedBars()) {
        setMarketDataStatus('degraded');
        setMarketDataDetail(`${detail} Last verified candles are retained; reconnect will request a fresh snapshot and backfill.`);
      } else {
        setSeriesDataRef.current(fallbackCandles);
        lastRenderedRevisionRef.current = null;
        lastRenderedTimestampRef.current = null;
        setMarketDataStatus('unavailable');
        setMarketDataDetail(detail);
        resetSelectedSeries('unavailable', detail);
      }
      return;
    }

    // Keep the last verified series visible while authentication and the
    // atomic snapshot/watermark handoff are re-established after a pause.
    const retainedBars = hasRetainedValidatedBars();
    if (!retainedBars) {
      setSeriesDataRef.current(fallbackCandles);
      resetSelectedSeries('loading', 'Waiting for an authenticated WebSocket snapshot.');
    }
    setMarketDataStatus(retainedBars ? 'degraded' : 'loading');
    setMarketDataDetail(retainedBars
      ? `Revalidating WebSocket stream for ${identity.rawSymbol} · ${timeframe}; last verified candles remain visible.`
      : `Authenticating WebSocket stream for ${identity.rawSymbol} · ${timeframe}.`);

    let releaseLease: (() => void) | null = null;
    try {
      const lease = ohlcvSeriesSupervisorRegistry.acquire({
      baseUrl: marketDataApiBaseUrl,
      ticketBaseUrl: httpApiBaseUrl,
      identity,
      canonicalInstrumentId: selectedContract.canonical_instrument_id,
      preserveLastSnapshotOnStop: true,
      persistLocalHistory: true,
      getResumeCursor: () => sqliteOhlcvRepository.getHighWaterCursor(identity),
      getIdToken,
      onStatus: (status) => {
        if (status === 'connecting' || status === 'reconnecting') {
          const retained = hasRetainedValidatedBars();
          setMarketDataStatus(retained ? 'degraded' : 'loading');
          setMarketDataDetail(retained
            ? 'Stream reconnecting; last verified candles remain visible while a fresh snapshot is requested.'
            : status === 'reconnecting'
              ? 'Stream interrupted; requesting a fresh token and snapshot.'
              : 'Connecting to authenticated market-data WebSocket.');
        } else if (status === 'authenticated') {
          const retained = hasRetainedValidatedBars();
          setMarketDataStatus(retained ? 'degraded' : 'loading');
          setMarketDataDetail(retained
            ? 'Firebase identity verified; last verified candles remain visible until the fresh snapshot arrives.'
            : 'Firebase identity verified; subscribing to the canonical instrument.');
        } else if (status === 'subscribed') {
          // The validated snapshot replaces demo candles with a different time
          // range; fit once at snapshot arrival, not on every streaming tick.
          chartRef.current?.timeScale().fitContent();
          const snapshot = marketDataSeriesStore.getSnapshot(identity);
          setMarketDataStatus(snapshot.status === 'unavailable'
            ? 'unavailable'
            : snapshot.status === 'degraded' ? 'degraded' : 'ready');
          setMarketDataDetail(snapshot.detail ?? `Authenticated WebSocket · ${identity.rawSymbol} · ${timeframe}`);
        } else if (status === 'stopped') {
          const retained = hasRetainedValidatedBars();
          setMarketDataStatus(retained ? 'degraded' : 'unavailable');
          setMarketDataDetail(retained
            ? 'Authenticated market-data stream stopped. Last verified candles remain visible.'
            : 'Authenticated market-data stream stopped.');
        }
      },
      onError: (error) => {
        const retained = hasRetainedValidatedBars();
        setMarketDataStatus(retained ? 'degraded' : 'error');
        setMarketDataDetail(retained
          ? `${error.message} Last verified candles remain visible while the stream is unavailable.`
          : error.message);
      },
      }, panelOwnerId);
      releaseLease = () => lease.release();
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unable to acquire the authenticated market-data stream.';
      resetSelectedSeries('unavailable', detail);
      setMarketDataStatus('error');
      setMarketDataDetail(detail);
      return;
    }

    return () => releaseLease?.();
  }, [
    isChartReady,
    isActive,
    marketDataApiBaseUrl,
    httpApiBaseUrl,
    selectedContract,
    pairEnabled,
    secondTimeframesEnabled,
    timeframe,
    user,
    getIdToken,
    streamLifecycle.shouldConnect,
    streamLifecycle.reason,
  ]);

  const selectedSymbol = selectedContract?.raw_symbol;
  const isLocalCacheData = marketDataSnapshot.source === 'cache' && marketDataSnapshot.bars.length > 0;
  const badgeText = isLocalCacheData && selectedSymbol
    ? `LOCAL SQLITE CACHE · ${selectedSymbol} · STALE`
    : !selectedSymbol
    ? demoFallbackEnabled ? 'DEMO DATA · SAMPLE OHLC' : 'NO VERIFIED DATA · SELECT INSTRUMENT'
    : marketDataStatus === 'loading'
      ? demoFallbackEnabled ? `DEMO · REQUESTING ${selectedSymbol}` : `WAITING FOR VERIFIED DATA · ${selectedSymbol}`
      : marketDataStatus === 'ready'
        ? `BACKEND DATA · ${selectedSymbol} · READY`
        : marketDataStatus === 'degraded'
          ? `BACKEND DATA · ${selectedSymbol} · DEGRADED`
          : marketDataStatus === 'unavailable'
            ? demoFallbackEnabled ? `NO VERIFIED BARS · DEMO (${selectedSymbol})` : `NO VERIFIED BARS · ${selectedSymbol}`
            : marketDataStatus === 'error'
              ? demoFallbackEnabled ? `API ERROR · DEMO (${selectedSymbol})` : `API ERROR · ${selectedSymbol}`
              : demoFallbackEnabled ? 'DEMO DATA · SAMPLE OHLC' : 'NO VERIFIED MARKET DATA';

  const isBackendData = marketDataSnapshot.source === 'backend' &&
    (marketDataStatus === 'ready' || marketDataStatus === 'degraded');

  return (
    <div
      ref={chartContainerRef}
      role="region"
      aria-label={selectedSymbol
        ? `Chart for ${selectedSymbol}; data status ${marketDataStatus}`
        : demoFallbackEnabled ? 'Chart area showing development sample OHLC data' : 'Chart area waiting for verified market data; synthetic OHLC is disabled'}
      style={{
        width: '100%',
        height: '100%',
        minHeight: 0,
        position: 'relative',
      }}
    >
      <div
        aria-label={isBackendData ? 'Validated provider backend OHLCV data' : isLocalCacheData ? 'Stale local SQLite OHLCV cache, not live market data' : demoFallbackEnabled ? 'Development sample data, not live market data' : 'No verified market data; synthetic OHLC disabled'}
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          zIndex: 2,
          maxWidth: 'calc(100% - 20px)',
          padding: '6px 8px',
          border: `1px solid ${isBackendData ? '#245c4c' : isLocalCacheData ? '#66502b' : demoFallbackEnabled ? '#66502b' : '#374151'}`,
          borderRadius: 5,
          background: isBackendData ? 'rgba(14, 37, 31, 0.94)' : isLocalCacheData || demoFallbackEnabled ? 'rgba(25, 22, 17, 0.94)' : 'rgba(17, 24, 39, 0.94)',
          color: isBackendData ? '#8ee0bc' : isLocalCacheData || demoFallbackEnabled ? '#e7bd73' : '#aab6c5',
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: '0.4px',
          pointerEvents: 'none',
          overflowWrap: 'anywhere',
        }}
      >
        {badgeText}
      </div>
      {selectedSymbol && marketDataDetail && (
        <div
          role="status"
          style={{
            position: 'absolute',
            top: 39,
            left: 10,
            zIndex: 2,
            maxWidth: 'min(340px, calc(100% - 20px))',
            padding: '5px 7px',
            borderRadius: 4,
            background: 'rgba(13, 17, 23, 0.88)',
            color: '#aab6c5',
            fontSize: 9,
            lineHeight: 1.45,
            pointerEvents: 'none',
          }}
        >
          {marketDataDetail}
        </div>
      )}
      {chartError ? (
        <div
          role="alert"
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 'calc(100% - 32px)',
            maxWidth: 320,
            color: '#fca5a5',
            fontSize: 13,
            textAlign: 'center',
          }}
        >
          {chartError}
        </div>
      ) : !isChartReady ? (
        <div
          role="status"
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            color: '#9ca3af',
            fontSize: 14,
          }}
        >
          Loading chart...
        </div>
      ) : null}
    </div>
  );
};

export default CandlestickChart;
