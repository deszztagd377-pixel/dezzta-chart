import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { connectSpotWebSocket, type SpotMarketEvent, type SpotStreamStatus, type SpotWebSocketConnection } from '../services/spotWebSocketClient';
import { requestSpotWebSocketTicket } from '../services/spotWebSocketTicket';
import { fetchSpotInstruments, selectPreferredSpotInstrument, syncSpotCatalog, type SpotInstrument } from '../services/spotMarketDataClient';
import { fetchBinanceSpotPublicCatalog } from '../services/binanceSpotBookTicker';
import { spotMarketDataSeriesStore } from '../services/spotMarketDataSeriesStore';
import { binanceSpotGlpeEventStore } from '../services/binanceSpotGlpeEventStore';
import { scannerDepthSnapshotStore } from '../services/scannerPairDepthStore';
import { observeSpotStreamBackground, shouldRetrySpotStreamAfterControlCheck, waitForPreviousSpotStreamShutdown } from '../services/spotStreamLifecycle';
import { canSpotStream } from '../services/marketStreamEligibility';
import { getSpotStreamBlockReason } from '../services/spotStreamPresentation';
import {
  disableSpotGlobalUpstream,
  enableSpotGlobalUpstream,
  fetchSpotGlobalControl,
  type SpotGlobalControlState,
} from '../services/spotUpstreamControl';
import './SpotMarketDataPanel.css';

type PanelStatus = SpotStreamStatus | 'loading' | 'unavailable' | 'error';
const LABELS: Record<PanelStatus, string> = {
  connecting: 'CONNECTING', subscribed: 'SUBSCRIBED', closed: 'CLOSED',
  loading: 'LOADING CATALOGUE', unavailable: 'UNAVAILABLE', error: 'ERROR',
};

function eventSummary(event: SpotMarketEvent): string {
  const value = event as Record<string, unknown>;
  if (event.type === 'trade') return `${value.aggregate === true ? 'AGG TRADE' : 'TRADE'} · ${String(value.takerSide ?? 'unknown').toUpperCase()} · ${String(value.price)} · qty ${String(value.quantity)}`;
  if (event.type === 'book_ticker') return `BOOK TICKER · BID ${String(value.bidPrice)} × ${String(value.bidQuantity)} · ASK ${String(value.askPrice)} × ${String(value.askQuantity)}`;
  if (event.type === 'depth_update') {
    const bids = Array.isArray(value.bids) ? value.bids as unknown[][] : [];
    const asks = Array.isArray(value.asks) ? value.asks as unknown[][] : [];
    const bestBid = bids[0];
    const bestAsk = asks[0];
    return `DEPTH ${value.snapshot === true ? 'SNAPSHOT' : 'UPDATE'} · ID ${String(value.finalUpdateId)} · BID ${bestBid ? String(bestBid[0]) + ' × ' + String(bestBid[1]) : '—'} · ASK ${bestAsk ? String(bestAsk[0]) + ' × ' + String(bestAsk[1]) : '—'}`;
  }
  return `KLINE · ${String(value.interval)} · O ${String(value.open)} H ${String(value.high)} L ${String(value.low)} C ${String(value.close)} · ${value.closed === true ? 'CLOSED' : 'OPEN'}`;
}

const SpotMarketDataPanel: React.FC<{
  httpApiBaseUrl: string;
  marketDataApiBaseUrl: string;
  isActive: boolean;
  chartInstrumentId?: string | null;
  onOpenChart?: (instrument: SpotInstrument | null) => void;
}> = ({ httpApiBaseUrl, marketDataApiBaseUrl, isActive, chartInstrumentId = null, onOpenChart }) => {
  const { user, getIdToken } = useAuth();
  const [instruments, setInstruments] = useState<SpotInstrument[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<PanelStatus>('unavailable');
  const [events, setEvents] = useState<SpotMarketEvent[]>([]);
  const [error, setError] = useState('');
  const [globalControl, setGlobalControl] = useState<SpotGlobalControlState | null>(null);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalBusy, setGlobalBusy] = useState(false);
  const [globalError, setGlobalError] = useState('');
  const [catalogSyncBusy, setCatalogSyncBusy] = useState(false);
  const [catalogSyncMessage, setCatalogSyncMessage] = useState('');
  const [catalogRefreshRevision, setCatalogRefreshRevision] = useState(0);
  const pendingConnectionRef = useRef<SpotWebSocketConnection | null>(null);
  const catalogAutoSyncAttempted = useRef(false);
  const selected = useMemo(
    () => instruments.find((item) => item.canonicalInstrumentId === selectedId) ?? null,
    [instruments, selectedId],
  );
  const selectedPairIsOpenInMainChart = canSpotStream(chartInstrumentId, selected?.canonicalInstrumentId);
  const streamBlockReason = getSpotStreamBlockReason({
    authenticated: Boolean(user),
    selectedSymbol: selected?.rawSymbol ?? null,
    globalLoading,
    globalControl,
    selectedPairIsOpenInMainChart,
    enabled,
  });

  useEffect(() => {
    if (!isActive || !user || !httpApiBaseUrl.trim()) {
      setGlobalControl(null);
      setGlobalError('');
      setGlobalLoading(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    let requestVersion = 0;
    const refreshGlobalControl = () => {
      if (document.visibilityState !== 'visible') return;
      const version = ++requestVersion;
      setGlobalLoading(true);
      setGlobalError('');
      void getIdToken().then((idToken) => fetchSpotGlobalControl(httpApiBaseUrl, idToken, controller.signal))
        .then((state) => {
          if (active && version === requestVersion) setGlobalControl(state);
        })
        .catch((reason: unknown) => {
          if (!active || controller.signal.aborted || version !== requestVersion) return;
          setGlobalControl(null);
          setGlobalError(reason instanceof Error ? reason.message : 'Status feed akun Spot tidak tersedia.');
        })
        .finally(() => {
          if (active && version === requestVersion) setGlobalLoading(false);
        });
    };
    refreshGlobalControl();
    document.addEventListener('visibilitychange', refreshGlobalControl);
    return () => {
      active = false;
      controller.abort();
      document.removeEventListener('visibilitychange', refreshGlobalControl);
    };
  }, [httpApiBaseUrl, getIdToken, isActive, user]);


  const handleCatalogSync = async () => {
    if (!user || catalogSyncBusy || !httpApiBaseUrl.trim()) return;
    setCatalogSyncBusy(true);
    setCatalogSyncMessage('');
    setError('');
    try {
      const idToken = await getIdToken();
      const catalogSnapshot = await fetchBinanceSpotPublicCatalog();
      const result = await syncSpotCatalog({ baseUrl: httpApiBaseUrl, idToken, catalogSnapshot });
      setCatalogSyncMessage(`Metadata Binance diperbarui: ${result.symbolCount} simbol dari exchangeInfo resmi. Feed tetap OFF.`);
      setCatalogRefreshRevision(value => value + 1);
    } catch (reason) {
      setCatalogSyncMessage(reason instanceof Error ? reason.message : 'Sinkronisasi metadata Binance gagal.');
    } finally {
      setCatalogSyncBusy(false);
    }
  };

  const handleGlobalOff = async () => {
    if (!user || globalBusy || !httpApiBaseUrl.trim()) return;
    setGlobalBusy(true);
    setGlobalError('');
    // Stop the local selected-pair stream immediately. The effect cleanup
    // cancels retries and closes the socket while the authenticated server
    // OFF request is still in flight. A failed server request must not leave
    // this app continuing to consume or display a live feed.
    setEnabled(false);
    if (selected) spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
    setEvents([]);
    if (selected) binanceSpotGlpeEventStore.clear(selected.canonicalInstrumentId);
    setStatus(instruments.length ? 'closed' : 'unavailable');
    try {
      const idToken = await user.getIdToken();
      const state = await disableSpotGlobalUpstream(httpApiBaseUrl, idToken);
      setGlobalControl(state);
    } catch (reason) {
      // The remote state is unknown after a failed OFF request; block STREAM ON
      // until the account status is fetched and verified again.
      setGlobalControl(null);
      setGlobalError(`Account Spot feed OFF tidak terkonfirmasi; local stream tetap OFF. ${reason instanceof Error ? reason.message : 'Server OFF belum dapat diverifikasi.'}`);
    } finally {
      setGlobalBusy(false);
    }
  };

  const handleGlobalOn = async () => {
    if (!user || globalBusy || globalControl?.enabled || !globalControl?.canEnable) return;
    setGlobalBusy(true);
    setGlobalError('');
    try {
      const idToken = await user.getIdToken();
      const state = await enableSpotGlobalUpstream(httpApiBaseUrl, idToken);
      setGlobalControl(state);
      // Account feed ON only opens the approval-gated control plane. It deliberately
      // does not start market traffic; the selected instrument still needs its
      // own explicit STREAM ON action.
    } catch (reason) {
      setGlobalError(reason instanceof Error ? reason.message : 'Account Spot ON ditolak oleh server.');
    } finally {
      setGlobalBusy(false);
    }
  };

  useEffect(() => {
    if (!isActive || !user || !httpApiBaseUrl.trim()) {
      // A transient catalogue bootstrap failure must not permanently disable
      // the automatic retry path. Reopening Markets (or restoring auth/API
      // configuration) starts a fresh, owner-authenticated attempt.
      catalogAutoSyncAttempted.current = false;
      setInstruments([]);
      setSelectedId('');
      setEnabled(false);
      setStatus('unavailable');
      return;
    }
    const controller = new AbortController();
    let active = true;
    setStatus('loading');
    setError('');
    void getIdToken().then(async (idToken) => {
      let items = await fetchSpotInstruments({
        baseUrl: httpApiBaseUrl, idToken, signal: controller.signal,
      });
      // Metadata bootstrap is read-only against Binance exchangeInfo and never
      // enables the market feed. Run once per mounted panel when the owner has
      // no catalog entries, then reload the persisted canonical mappings.
      if (!items.length && !catalogAutoSyncAttempted.current && active) {
        catalogAutoSyncAttempted.current = true;
        try {
          const catalogSnapshot = await fetchBinanceSpotPublicCatalog({ signal: controller.signal });
          await syncSpotCatalog({ baseUrl: httpApiBaseUrl, idToken, catalogSnapshot, signal: controller.signal });
          if (active && !controller.signal.aborted) {
            items = await fetchSpotInstruments({
              baseUrl: httpApiBaseUrl, idToken, signal: controller.signal,
            });
          }
        } catch (syncError) {
          if (active && !controller.signal.aborted) {
            setCatalogSyncMessage(syncError instanceof Error
              ? syncError.message : 'Sinkronisasi metadata Binance otomatis gagal.');
          }
        }
      }
      if (!active || controller.signal.aborted) return;
      setInstruments(items);
      setSelectedId((current) => items.some((item) => item.canonicalInstrumentId === current)
        ? current : selectPreferredSpotInstrument(items)?.canonicalInstrumentId ?? '');
      setStatus(items.length ? 'closed' : 'unavailable');
      if (!items.length) setError('Katalog metadata kosong atau akun tidak memiliki instrumen yang diizinkan. Feed tetap OFF.');
    }).catch((reason: unknown) => {
      if (!active || controller.signal.aborted) return;
      setInstruments([]);
      setSelectedId('');
      setStatus('unavailable');
      setError(reason instanceof Error ? reason.message : 'Katalog Spot tidak tersedia.');
    });
    return () => { active = false; controller.abort(); };
  }, [httpApiBaseUrl, getIdToken, isActive, user, catalogRefreshRevision]);

  useEffect(() => {
    if (enabled && document.visibilityState !== 'visible') {
      setEnabled(false);
      setStatus('closed');
      return;
    }
    const selectedPairIsOpenInMainChart = canSpotStream(chartInstrumentId, selected?.canonicalInstrumentId);
    if (!enabled || !isActive || !user || !httpApiBaseUrl.trim() || !marketDataApiBaseUrl.trim() || !selected || !selectedPairIsOpenInMainChart || globalControl?.enabled === false) {
      if (selected) {
        spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
        binanceSpotGlpeEventStore.clear(selected.canonicalInstrumentId);
      }
      setEvents([]);
      if (!enabled || !selectedPairIsOpenInMainChart || globalControl?.enabled === false) {
        setStatus(instruments.length ? 'closed' : 'unavailable');
      }
      if (!selectedPairIsOpenInMainChart) setEnabled(false);
      return;
    }
    let active = true;
    let connection: ReturnType<typeof connectSpotWebSocket> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let connecting = false;
    let retryControlCheckInFlight = false;
    const stopForBackground = () => {
      if (!active) return;
      active = false;
      // App.tsx owns the single batched keepalive shutdown for every provider.
      // This observer only closes the local socket; a Spot-only OFF here would
      // repeat the account-scoped shutdown request on the same background transition.
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      if (connection) {
        const previous = connection;
        pendingConnectionRef.current = previous;
        void waitForPreviousSpotStreamShutdown(previous).then(() => {
          if (pendingConnectionRef.current === previous) pendingConnectionRef.current = null;
        }).catch(() => undefined);
      }
      spotMarketDataSeriesStore.markStale({
        canonicalInstrumentId: selected.canonicalInstrumentId,
        rawSymbol: selected.rawSymbol,
      });
      binanceSpotGlpeEventStore.clear(selected.canonicalInstrumentId);
      setEvents([]);
      setEnabled(false);
      setStatus('closed');
    };
    const removeBackgroundObserver = observeSpotStreamBackground(stopForBackground);
    const scheduleRetry = () => {
      if (!active || retryTimer) return;
      const delay = Math.min(30_000, 1_000 * (2 ** Math.min(attempt, 5)));
      attempt += 1;
      retryTimer = setTimeout(() => { retryTimer = null; void connect(); }, delay);
    };
    const verifyServerBeforeRetry = async () => {
      if (!active || retryControlCheckInFlight) return;
      retryControlCheckInFlight = true;
      try {
        const idToken = await getIdToken();
        const control = await fetchSpotGlobalControl(httpApiBaseUrl, idToken);
        if (!active) return;
        setGlobalControl(control);
        if (shouldRetrySpotStreamAfterControlCheck(control)) {
          scheduleRetry();
          return;
        }
        setEnabled(false);
        setStatus('closed');
        setError(control.enabled
          ? 'Account Spot feed is ON, but the provider stream is not ready. Check readiness before reconnecting.'
          : 'Account Spot feed is OFF. Automatic reconnect stopped; turn the account feed ON manually before streaming.');
      } catch {
        if (!active) return;
        setGlobalControl(null);
        setGlobalError('Status server Spot tidak dapat diverifikasi; reconnect otomatis dihentikan demi mencegah feed hidup kembali tanpa konfirmasi.');
        setEnabled(false);
        setStatus('error');
      } finally {
        retryControlCheckInFlight = false;
      }
    };
    binanceSpotGlpeEventStore.clear(selected.canonicalInstrumentId);
    const connect = async () => {
      if (!active || connecting) return;
      connecting = true;
      setStatus('connecting');
      setError('');
      try {
        const previous = pendingConnectionRef.current;
        if (previous) {
          await waitForPreviousSpotStreamShutdown(previous);
          if (pendingConnectionRef.current === previous) pendingConnectionRef.current = null;
        }
        if (!active) return;
        const idToken = await user.getIdToken();
        const ticket = await requestSpotWebSocketTicket(httpApiBaseUrl, idToken, selected.rawSymbol, selected.canonicalInstrumentId);
        if (!active) return;
        connection = connectSpotWebSocket({
          baseUrl: marketDataApiBaseUrl,
          symbol: selected.rawSymbol,
          ticket,
          onSnapshot: (history) => {
            if (!active) return;
            spotMarketDataSeriesStore.publishSnapshot({
              canonicalInstrumentId: selected.canonicalInstrumentId,
              rawSymbol: selected.rawSymbol,
            }, history);
          },
          onEvent: (event) => {
            if (!active) return;
            attempt = 0;
            if (event.type === 'kline') {
              spotMarketDataSeriesStore.publishUpdate({
                canonicalInstrumentId: selected.canonicalInstrumentId,
                rawSymbol: selected.rawSymbol,
              }, event);
            }
            if (event.type === 'trade') {
              spotMarketDataSeriesStore.publishTrade({
                canonicalInstrumentId: selected.canonicalInstrumentId,
                rawSymbol: selected.rawSymbol,
              }, event);
            }
            if (event.type === 'trade' || event.type === 'book_ticker') {
              binanceSpotGlpeEventStore.publish(selected.canonicalInstrumentId, selected.venue, selected.rawSymbol, event);
            }
            if (event.type === 'depth_update') {
              scannerDepthSnapshotStore.publish(event, {
                canonicalInstrumentId: selected.canonicalInstrumentId,
                rawSymbol: selected.rawSymbol,
                venue: selected.venue,
              });
            }
            setEvents((current) => [event, ...current].slice(0, 30));
          },
          onStatus: (next) => {
            if (!active) return;
            setStatus(next);
            if (next === 'subscribed') attempt = 0;
          },
          onError: (reason) => {
            if (!active) return;
            spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
            binanceSpotGlpeEventStore.clear(selected.canonicalInstrumentId);
            setError(reason.message);
          },
          onClose: () => {
            if (!active) return;
            spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
            binanceSpotGlpeEventStore.clear(selected.canonicalInstrumentId);
            void verifyServerBeforeRetry();
          },
        });
      } catch (reason) {
        if (!active) return;
        setStatus('error');
        setError(reason instanceof Error ? reason.message : 'Koneksi Spot WebSocket gagal.');
        const statusCode = typeof reason === 'object' && reason !== null &&
          'status' in reason ? Number((reason as { status?: unknown }).status) : 0;
        const transientStatus = [408, 425, 429, 500, 502, 503, 504].includes(statusCode);
        const explicitlyRetryable = typeof reason === 'object' && reason !== null &&
          'retryable' in reason ? (reason as { retryable?: unknown }).retryable === true : undefined;
        if (explicitlyRetryable ?? (statusCode === 0 || transientStatus)) scheduleRetry();
      } finally { connecting = false; }
    };
    void connect();
    return () => {
      active = false;
      binanceSpotGlpeEventStore.clear(selected.canonicalInstrumentId);
      removeBackgroundObserver();
      if (retryTimer) clearTimeout(retryTimer);
      if (connection) {
        const previous = connection;
        pendingConnectionRef.current = previous;
        void waitForPreviousSpotStreamShutdown(previous).then(() => {
          if (pendingConnectionRef.current === previous) pendingConnectionRef.current = null;
        }).catch(() => undefined);
      }
    };
  }, [httpApiBaseUrl, marketDataApiBaseUrl, chartInstrumentId, enabled, globalControl?.enabled, isActive, selected, user, instruments.length]);

  return (
    <section className="spot-market-panel" aria-label="Binance Spot live market data">
      <header className="spot-market-panel__header">
        <div>
          <strong>BINANCE SPOT · MARKET DATA</strong>
          <span>READ-ONLY · MARKET MICROSTRUCTURE</span>
        </div>
        <span className={`spot-market-panel__status spot-market-panel__status--${status}`}>{LABELS[status]}</span>
      </header>
      <div className="spot-market-panel__controls spot-market-panel__global-controls">
        <span className="spot-market-panel__global-status" data-global-state={globalLoading ? 'loading' : globalControl ? (globalControl.enabled ? 'on' : 'off') : 'unknown'}>ACCOUNT FEED: {globalLoading ? 'CHECKING' : globalControl ? (globalControl.enabled ? 'ON' : 'OFF') : 'UNAVAILABLE'}</span>
        <button type="button" disabled={!user || globalBusy || !isActive || !httpApiBaseUrl.trim()} onClick={() => void handleGlobalOff()}>
          {globalBusy ? 'STOPPING…' : 'ACCOUNT FEED OFF'}
        </button>
        <button type="button" disabled={!globalControl?.canEnable || globalControl.enabled || globalBusy || !isActive}
          onClick={() => void handleGlobalOn()}>
          {globalBusy && !globalControl?.enabled ? 'ENABLING…' : globalControl?.canEnable ? 'ACCOUNT FEED ON' : 'ACCOUNT FEED ON · GATED'}
        </button>
        <button type="button" disabled={!user || catalogSyncBusy || !isActive}
          onClick={() => void handleCatalogSync()}>
          {catalogSyncBusy ? 'SYNCING…' : 'SYNC METADATA'}
        </button>
      </div>
      {globalError && <p className="spot-market-panel__message" role="status">{globalError}</p>}
      {catalogSyncMessage && <p className="spot-market-panel__message" role="status">{catalogSyncMessage}</p>}
      <div className="spot-market-panel__controls">
        <select aria-label="Pilih instrumen Spot" value={selectedId} disabled={!instruments.length}
          onChange={(event) => {
            if (selected) spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
            setSelectedId(event.target.value);
            setEnabled(false);
            setEvents([]);
          }}>
          {!instruments.length && <option value="">Tidak ada instrumen Spot berizin</option>}
          {instruments.map((item) => <option key={item.canonicalInstrumentId} value={item.canonicalInstrumentId}>
            {item.rawSymbol} · {item.venue.toUpperCase()}
          </option>)}
        </select>
        <button type="button" disabled={!selected || !user || !isActive || !selectedPairIsOpenInMainChart || !globalControl?.enabled || !globalControl.canEnable || globalBusy}
          className={enabled ? 'is-enabled' : ''} onClick={() => setEnabled((value) => !value)}>
          {enabled ? 'STREAM OFF' : 'STREAM ON'}
        </button>
        <button type="button" disabled={!selected || !onOpenChart}
          onClick={() => onOpenChart?.(selectedPairIsOpenInMainChart ? null : selected)}>
          {chartInstrumentId === selected?.canonicalInstrumentId ? 'BACK TO FUTURES' : 'OPEN IN MAIN CHART'}
        </button>
      </div>
      <p className="spot-market-panel__message" role="status" aria-live="polite">{streamBlockReason}</p>
      {error && <p className="spot-market-panel__message" role="alert">{error}</p>}
      <div className="spot-market-panel__events" aria-live="polite">
        {events.length === 0 ? (
          <p>Belum ada event Spot terverifikasi. Stream hanya dimulai setelah diaktifkan dan server menyetujui akses.</p>
        ) : events.map((event, index) => (
          <div className="spot-market-panel__event" key={`${event.type}:${String((event as Record<string, unknown>).tradeId ?? (event as Record<string, unknown>).finalUpdateId ?? (event as Record<string, unknown>).updateId ?? index)}:${index}`}>
            <span>{eventSummary(event)}</span>
            <small>{event.symbol}</small>
          </div>
        ))}
      </div>
      <footer>Data pasar Spot publik untuk analisis order-flow dan likuiditas. Panel ini tidak mengeksekusi order.</footer>
    </section>
  );
};

export default SpotMarketDataPanel;
