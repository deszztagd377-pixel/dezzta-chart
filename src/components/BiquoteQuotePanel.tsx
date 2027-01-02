import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import {
  connectBiquoteQuoteStream,
  fetchBiquoteInstruments,
  requestBiquoteQuoteTicket,
  setBiquoteAccountFeedEnabled,
  type BiquoteInstrument,
  type BiquoteQuoteEvent,
  type BiquoteQuoteIdentity,
  type BiquoteQuoteStatus,
} from '../services/biquoteQuoteClient';

interface BiquoteQuotePanelProps {
  apiBaseUrl: string;
  isActive: boolean;
  onInstrumentChange?: (instrument: BiquoteInstrument | null) => void;
  onQuoteChange?: (quote: BiquoteQuoteEvent | null) => void;
  onAccountOffStatusChange?: (message: string | null) => void;
}

const STATUS_LABELS: Record<BiquoteQuoteStatus | 'loading' | 'unavailable', string> = {
  connecting: 'MENGHUBUNGKAN',
  connected: 'TERAUTENTIKASI',
  live: 'LIVE QUOTE',
  snapshot: 'KUTIPAN TERAKHIR',
  closed: 'TERPUTUS',
  error: 'GANGGUAN',
  loading: 'MEMUAT INSTRUMEN',
  unavailable: 'TIDAK TERSEDIA',
};

const BiquoteQuotePanel: React.FC<BiquoteQuotePanelProps> = ({ apiBaseUrl, isActive, onInstrumentChange, onQuoteChange, onAccountOffStatusChange }) => {
  const { user, getIdToken } = useAuth();
  const [instruments, setInstruments] = useState<BiquoteInstrument[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [pairEnabled, setPairEnabled] = useState(false);
  const [quote, setQuote] = useState<BiquoteQuoteEvent | null>(null);
  const [midHistory, setMidHistory] = useState<number[]>([]);
  const [status, setStatus] = useState<BiquoteQuoteStatus | 'loading' | 'unavailable'>('unavailable');
  const [error, setError] = useState<string | null>(null);
  const previousPairEnabled = useRef(false);

  const selectedInstrument = useMemo(
    () => instruments.find((item) => item.canonicalInstrumentId === selectedId) ?? null,
    [instruments, selectedId],
  );

  useEffect(() => {
    onInstrumentChange?.(selectedInstrument);
  }, [onInstrumentChange, selectedInstrument]);

  useEffect(() => {
    if (!isActive || !user || !apiBaseUrl.trim()) {
      setInstruments([]);
      setSelectedId('');
      setPairEnabled(false);
      setStatus('unavailable');
      return;
    }
    const controller = new AbortController();
    let active = true;
    setStatus('loading');
    setError(null);
    void getIdToken()
      .then((token) => fetchBiquoteInstruments({
        baseUrl: apiBaseUrl,
        idToken: token,
        signal: controller.signal,
      }))
      .then((items) => {
        if (!active) return;
        setInstruments(items);
        setSelectedId((current) => (
          items.some((item) => item.canonicalInstrumentId === current)
            ? current
            : items[0]?.canonicalInstrumentId ?? ''
        ));
        setStatus(items.length ? 'closed' : 'unavailable');
      })
      .catch((reason: unknown) => {
        if (!active || controller.signal.aborted) return;
        setInstruments([]);
        setSelectedId('');
        setStatus('error');
        setError(reason instanceof Error ? reason.message : 'Katalog BIQUOTE gagal dimuat.');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [apiBaseUrl, getIdToken, isActive, user]);

  const tracePoints = useMemo(() => {
    if (midHistory.length < 2) return '';
    const minimum = Math.min(...midHistory);
    const maximum = Math.max(...midHistory);
    const range = maximum - minimum || Math.max(Math.abs(maximum) * 0.000001, 0.000001);
    return midHistory.map((value, index) => {
      const x = (index / (midHistory.length - 1)) * 600;
      const y = 52 - ((value - minimum) / range) * 44;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
  }, [midHistory]);

  const identity = useMemo<BiquoteQuoteIdentity | null>(() => {
    if (!selectedInstrument) return null;
    return {
      provider: 'biquote',
      dataset: 'INDICATIVE',
      venue: selectedInstrument.venue,
      canonicalInstrumentId: selectedInstrument.canonicalInstrumentId,
    };
  }, [selectedInstrument]);

  useEffect(() => {
    if (isActive || !pairEnabled) return;
    setPairEnabled(false);
  }, [isActive, pairEnabled]);

  useEffect(() => {
    if (!pairEnabled && previousPairEnabled.current && user && apiBaseUrl.trim()) {
      void getIdToken()
        .then((token) => setBiquoteAccountFeedEnabled({ baseUrl: apiBaseUrl, idToken: token }, false))
        .then(() => onAccountOffStatusChange?.(null))
        .catch((reason: unknown) => {
          const message = reason instanceof Error ? reason.message : "BIQUOTE account feed OFF belum terkonfirmasi.";
          setError(message);
          onAccountOffStatusChange?.(message);
        });
    }
    previousPairEnabled.current = pairEnabled;
  }, [apiBaseUrl, getIdToken, onAccountOffStatusChange, pairEnabled, user]);

  useEffect(() => {
    if (!pairEnabled || !isActive || !user || !identity || !apiBaseUrl.trim()) {
      setQuote(null);
      onQuoteChange?.(null);
      if (!pairEnabled) {
        setMidHistory([]);
        setStatus(instruments.length ? 'closed' : 'unavailable');
      }
      else if (!isActive || !user || !identity) setStatus('unavailable');
      return;
    }
    let active = true;
    let connection: ReturnType<typeof connectBiquoteQuoteStream> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryAttempt = 0;
    let connecting = false;
    setQuote(null);
    setMidHistory([]);
    setError(null);
    setStatus('connecting');

    const getFreshTicket = async (): Promise<string> => {
      const token = await user.getIdToken(true);
      return requestBiquoteQuoteTicket(
        { baseUrl: apiBaseUrl, idToken: token },
        identity,
      );
    };

    const scheduleRetry = (reason: string) => {
      if (!active || retryTimer || /instrument access denied|origin not allowed|provider.*gate.*blocked|account_feed_disabled|global.*off/i.test(reason)) {
        return;
      }
      const delay = /server is disabled/i.test(reason)
        ? 10_000
        : Math.min(30_000, 1_000 * (2 ** Math.min(retryAttempt, 5)));
      retryAttempt += 1;
      setStatus('connecting');
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        void connect();
      }, delay);
    };

    const connect = async (): Promise<void> => {
      if (!active || connecting) return;
      connecting = true;
      try {
        const token = await getIdToken();
        await setBiquoteAccountFeedEnabled({ baseUrl: apiBaseUrl, idToken: token }, true);
        const ticket = await requestBiquoteQuoteTicket(
          { baseUrl: apiBaseUrl, idToken: token },
          identity,
        );
        if (!active) return;
        connection = connectBiquoteQuoteStream({
          baseUrl: apiBaseUrl,
          identity,
          ticket,
          getRenewalTicket: getFreshTicket,
          onQuote: (event) => {
            if (active) {
              retryAttempt = 0;
              setQuote(event);
              onQuoteChange?.(event);
              setMidHistory((current) => [...current, Number(event.mid)].slice(-80));
            }
          },
          onStatus: (nextStatus) => {
            if (active) {
              if (nextStatus === 'live') retryAttempt = 0;
              if (nextStatus === 'connected' || nextStatus === 'live' || nextStatus === 'snapshot') setError(null);
              setStatus(nextStatus);
            }
          },
          onError: (reason) => {
            if (!active) return;
            setError(reason.message);
            scheduleRetry(reason.message);
          },
        });
      } catch (reason) {
        if (!active) return;
        const message = reason instanceof Error ? reason.message : 'Koneksi quote BIQUOTE gagal.';
        setError(message);
        setStatus('error');
        scheduleRetry(message);
      } finally {
        connecting = false;
      }
    };

    void connect();

    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
      connection?.close();
    };
  }, [apiBaseUrl, getIdToken, identity, instruments.length, isActive, onQuoteChange, pairEnabled, user]);

  const handleInstrumentChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    setPairEnabled(false);
    setQuote(null);
    onQuoteChange?.(null);
    setMidHistory([]);
    setError(null);
    setSelectedId(event.target.value);
  };

  const statusKey = status;
  const hasQuote = quote !== null;

  return (
    <section className="biquote-panel" aria-label="BIQUOTE indicative FX quotes">
      <div className="biquote-panel__header">
        <div className="biquote-panel__title">
          <span>BIQUOTE FX</span>
          <span className={`biquote-panel__status biquote-panel__status--${status}`}>
            {STATUS_LABELS[statusKey]}
          </span>
        </div>
        <span className="biquote-panel__type">INDICATIVE · BID / ASK / MID</span>
      </div>

      <div className="biquote-panel__controls">
        <select
          aria-label="Pilih pasangan FX"
          value={selectedId}
          onChange={handleInstrumentChange}
          disabled={!instruments.length || pairEnabled}
        >
          {!instruments.length && <option value="">Tidak ada pasangan berizin</option>}
          {instruments.map((item) => (
            <option key={item.canonicalInstrumentId} value={item.canonicalInstrumentId}>
              {item.symbol} · {item.venue.toUpperCase()}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={pairEnabled ? 'biquote-panel__toggle is-on' : 'biquote-panel__toggle'}
          disabled={!selectedInstrument || !isActive || !user}
          onClick={() => setPairEnabled((enabled) => !enabled)}
        >
          {pairEnabled ? 'PAIR OFF' : 'PAIR ON'}
        </button>
      </div>

      <div className="biquote-panel__prices" aria-live="polite">
        <div>
          <span>BID</span>
          <strong>{hasQuote && quote ? quote.bid : '—'}</strong>
        </div>
        <div>
          <span>ASK</span>
          <strong>{hasQuote && quote ? quote.ask : '—'}</strong>
        </div>
        <div>
          <span>MID</span>
          <strong>{hasQuote && quote ? quote.mid : '—'}</strong>
        </div>
      </div>

      <div className="biquote-panel__trace" aria-label="Indicative mid quote trace">
        <span>MID TRACE · RECEIVED QUOTE TICKS</span>
        <svg viewBox="0 0 600 60" preserveAspectRatio="none" role="img" aria-label="Session indicative mid-price trace">
          {midHistory.length > 1
            ? <polyline points={tracePoints} fill="none" stroke="#67d7a6" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            : <text x="8" y="34" fill="#8191a5" fontSize="12">Menunggu sampel quote aktual</text>}
        </svg>
      </div>

      <div className="biquote-panel__footer">
        <span>
          {quote
            ? `${quote.deliveryMode === 'snapshot' ? 'Last cached quote' : 'Provider time'}: ${new Date(quote.providerTimestampSeconds * 1000).toLocaleTimeString()}`
            : user ? 'Menunggu quote dari upstream BIQUOTE.' : 'Login diperlukan untuk quote terautentikasi.'}
        </span>
        <span>Volume transaksi: tidak tersedia</span>
      </div>
      {error && <p className="biquote-panel__error" role="alert">{error}</p>}
      {!apiBaseUrl.trim() && (
        <p className="biquote-panel__error" role="status">VITE_MARKET_DATA_API_BASE_URL belum dikonfigurasi.</p>
      )}
    </section>
  );
};

export default BiquoteQuotePanel;
