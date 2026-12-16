import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { connectSpotWebSocket, type SpotMarketEvent, type SpotStreamStatus } from '../services/spotWebSocketClient';
import { requestSpotWebSocketTicket } from '../services/spotWebSocketTicket';
import { fetchSpotInstruments, type SpotInstrument } from '../services/spotMarketDataClient';
import { spotMarketDataSeriesStore } from '../services/spotMarketDataSeriesStore';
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
  apiBaseUrl: string;
  isActive: boolean;
  chartInstrumentId?: string | null;
  onOpenChart?: (instrument: SpotInstrument | null) => void;
}> = ({ apiBaseUrl, isActive, chartInstrumentId = null, onOpenChart }) => {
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
  const connectionRef = useRef<ReturnType<typeof connectSpotWebSocket> | null>(null);
  const globalStopRequestedRef = useRef(false);
  const selected = useMemo(
    () => instruments.find((item) => item.canonicalInstrumentId === selectedId) ?? null,
    [instruments, selectedId],
  );

  useEffect(() => {
    if (isActive) {
      globalStopRequestedRef.current = false;
      return;
    }
    if (!user || !apiBaseUrl.trim() || globalControl?.enabled !== true ||
        globalStopRequestedRef.current) return;
    globalStopRequestedRef.current = true;
    let active = true;
    setEnabled(false);
    void user.getIdToken()
      .then((idToken) => disableSpotGlobalUpstream(apiBaseUrl, idToken))
      .then((state) => { if (active) setGlobalControl(state); })
      .catch((reason: unknown) => {
        if (active) setGlobalError(reason instanceof Error
          ? reason.message : 'Global Spot OFF saat meninggalkan layar tidak terkonfirmasi.');
      });
    return () => { active = false; };
  }, [apiBaseUrl, globalControl?.enabled, isActive, user]);

  useEffect(() => {
    if (!user || !apiBaseUrl.trim()) return;
    const stopOnBackground = () => {
      if (globalStopRequestedRef.current) return;
      globalStopRequestedRef.current = true;
      void user.getIdToken()
        .then((idToken) => disableSpotGlobalUpstream(apiBaseUrl, idToken, true))
        .catch(() => {
          // The downstream socket close remains the fallback if the platform
          // suspends the page before the keepalive owner-OFF request completes.
        });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') stopOnBackground();
      else globalStopRequestedRef.current = false;
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', stopOnBackground);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', stopOnBackground);
    };
  }, [apiBaseUrl, user]);

  useEffect(() => {
    if (!isActive || !user || !apiBaseUrl.trim()) {
      setGlobalControl(null);
      setGlobalError('');
      setGlobalLoading(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setGlobalLoading(true);
    setGlobalError('');
    void getIdToken().then((idToken) => fetchSpotGlobalControl(apiBaseUrl, idToken, controller.signal))
      .then((state) => { if (active) setGlobalControl(state); })
      .catch((reason: unknown) => {
        if (!active || controller.signal.aborted) return;
        setGlobalControl(null);
        setGlobalError(reason instanceof Error ? reason.message : 'Status global Spot tidak tersedia.');
      })
      .finally(() => { if (active) setGlobalLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [apiBaseUrl, getIdToken, isActive, user]);

  const handleGlobalOff = async () => {
    if (!user || globalBusy || !globalControl?.enabled) return;
    setGlobalBusy(true);
    setGlobalError('');
    try {
      const idToken = await user.getIdToken();
      const state = await disableSpotGlobalUpstream(apiBaseUrl, idToken);
      setGlobalControl(state);
      setEnabled(false);
      if (selected) spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
      setEvents([]);
      setStatus(instruments.length ? 'closed' : 'unavailable');
    } catch (reason) {
      setGlobalError(reason instanceof Error ? reason.message : 'Global Spot shutdown tidak terkonfirmasi.');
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
      const state = await enableSpotGlobalUpstream(apiBaseUrl, idToken);
      setGlobalControl(state);
      // Global ON only opens the approval-gated control plane. It deliberately
      // does not start market traffic; the selected instrument still needs its
      // own explicit STREAM ON action.
    } catch (reason) {
      setGlobalError(reason instanceof Error ? reason.message : 'Global Spot ON ditolak oleh server.');
    } finally {
      setGlobalBusy(false);
    }
  };

  useEffect(() => {
    if (!isActive || !user || !apiBaseUrl.trim()) {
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
    void getIdToken().then((idToken) => fetchSpotInstruments({
      baseUrl: apiBaseUrl, idToken, signal: controller.signal,
    })).then((items) => {
      if (!active) return;
      setInstruments(items);
      setSelectedId((current) => items.some((item) => item.canonicalInstrumentId === current)
        ? current : items[0]?.canonicalInstrumentId ?? '');
      setStatus(items.length ? 'closed' : 'unavailable');
      if (!items.length) setError('Tidak ada instrumen Spot yang sudah dipetakan dan diizinkan untuk akun ini.');
    }).catch((reason: unknown) => {
      if (!active || controller.signal.aborted) return;
      setInstruments([]);
      setSelectedId('');
      setStatus('unavailable');
      setError(reason instanceof Error ? reason.message : 'Katalog Spot tidak tersedia.');
    });
    return () => { active = false; controller.abort(); };
  }, [apiBaseUrl, getIdToken, isActive, user]);

  useEffect(() => {
    if (!enabled || !isActive || !user || !selected || globalControl?.enabled === false) {
      if (selected) spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
      setEvents([]);
      if (!enabled || globalControl?.enabled === false) setStatus(instruments.length ? 'closed' : 'unavailable');
      return;
    }
    let active = true;
    let connection: ReturnType<typeof connectSpotWebSocket> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let connecting = false;
    const scheduleRetry = () => {
      if (!active || retryTimer) return;
      const delay = Math.min(30_000, 1_000 * (2 ** Math.min(attempt, 5)));
      attempt += 1;
      retryTimer = setTimeout(() => { retryTimer = null; void connect(); }, delay);
    };
    const connect = async () => {
      if (!active || connecting) return;
      connecting = true;
      setStatus('connecting');
      setError('');
      try {
        const idToken = await user.getIdToken();
        const ticket = await requestSpotWebSocketTicket(apiBaseUrl, idToken, selected.rawSymbol, selected.canonicalInstrumentId);
        if (!active) return;
        connection = connectSpotWebSocket({
          baseUrl: apiBaseUrl,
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
            setError(reason.message);
          },
          onClose: () => {
            if (!active) return;
            spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
            scheduleRetry();
          },
        });
        connectionRef.current = connection;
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
      if (retryTimer) clearTimeout(retryTimer);
      if (connectionRef.current === connection) connectionRef.current = null;
      connection?.close();
    };
  }, [apiBaseUrl, enabled, globalControl?.enabled, isActive, selected, user, instruments.length]);

  return (
    <section className="spot-market-panel" aria-label="Binance Spot educational market data">
      <header className="spot-market-panel__header">
        <div>
          <strong>BINANCE SPOT · MARKET DATA</strong>
          <span>READ-ONLY · EDUCATIONAL ORDER FLOW</span>
        </div>
        <span className={`spot-market-panel__status spot-market-panel__status--${status}`}>{LABELS[status]}</span>
      </header>
      <div className="spot-market-panel__controls spot-market-panel__global-controls">
        <span>GLOBAL: {globalLoading ? 'CHECKING' : globalControl ? (globalControl.enabled ? 'ON' : 'OFF') : 'UNAVAILABLE'}</span>
        <button type="button" disabled={!globalControl?.enabled || globalBusy || !isActive} onClick={() => void handleGlobalOff()}>
          {globalBusy ? 'STOPPING…' : 'GLOBAL OFF'}
        </button>
        <button type="button" disabled={!globalControl?.canEnable || globalControl.enabled || globalBusy || !isActive}
          onClick={() => void handleGlobalOn()}>
          {globalBusy && !globalControl?.enabled ? 'ENABLING…' : globalControl?.canEnable ? 'GLOBAL ON' : 'GLOBAL ON · GATED'}
        </button>
      </div>
      {globalError && <p className="spot-market-panel__message" role="status">{globalError}</p>}
      <div className="spot-market-panel__controls">
        <select aria-label="Pilih instrumen Spot" value={selectedId} disabled={!instruments.length}
          onChange={(event) => {
            const nextId = event.target.value;
            void (async () => {
              const previous = connectionRef.current;
              if (previous) {
                const closed = await previous.closeAndWait(1_500);
                if (!closed) {
                  setEnabled(false);
                  setStatus('error');
                  setError('Pair sebelumnya belum mengonfirmasi penutupan stream. Pair baru ditahan agar tidak terjadi streaming ganda.');
                  return;
                }
                if (connectionRef.current === previous) connectionRef.current = null;
              }
              if (selected) spotMarketDataSeriesStore.markStale({ canonicalInstrumentId: selected.canonicalInstrumentId, rawSymbol: selected.rawSymbol });
              setSelectedId(nextId);
              setEvents([]);
            })();
          }}>
          {!instruments.length && <option value="">Tidak ada instrumen Spot berizin</option>}
          {instruments.map((item) => <option key={item.canonicalInstrumentId} value={item.canonicalInstrumentId}>
            {item.rawSymbol} · {item.venue.toUpperCase()}
          </option>)}
        </select>
        <button type="button" disabled={!selected || !user || !isActive || globalControl?.enabled === false}
          className={enabled ? 'is-enabled' : ''} onClick={() => {
            if (!enabled) {
              setEnabled(true);
              return;
            }
            void (async () => {
              const previous = connectionRef.current;
              const closed = previous ? await previous.closeAndWait(1_500) : true;
              setEnabled(false);
              if (previous && connectionRef.current === previous) connectionRef.current = null;
              if (!closed) {
                setStatus('error');
                setError('Penutupan stream belum terkonfirmasi. Feed baru tidak akan diaktifkan sampai koneksi lama tertutup.');
              }
            })();
          }}>
          {enabled ? 'STREAM OFF' : 'STREAM ON'}
        </button>
        <button type="button" disabled={!selected || !onOpenChart}
          onClick={() => onOpenChart?.(chartInstrumentId === selected?.canonicalInstrumentId ? null : selected)}>
          {chartInstrumentId === selected?.canonicalInstrumentId ? 'BACK TO FUTURES' : 'OPEN IN MAIN CHART'}
        </button>
      </div>
      {error && <p className="spot-market-panel__message" role="status">{error}</p>}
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
      <footer>Data publik Spot untuk pembelajaran. Tidak ada order, eksekusi, atau sinyal transaksi.</footer>
    </section>
  );
};

export default SpotMarketDataPanel;
