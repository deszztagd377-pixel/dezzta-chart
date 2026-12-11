import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import {
  connectBiquoteQuoteStream,
  fetchBiquoteInstruments,
  requestBiquoteQuoteTicket,
  type BiquoteInstrument,
  type BiquoteQuoteEvent,
  type BiquoteQuoteIdentity,
  type BiquoteQuoteStatus,
} from '../services/biquoteQuoteClient';

interface BiquoteQuotePanelProps {
  apiBaseUrl: string;
  isActive: boolean;
}

const STATUS_LABELS: Record<BiquoteQuoteStatus | 'loading' | 'unavailable', string> = {
  connecting: 'MENGHUBUNGKAN',
  connected: 'TERAUTENTIKASI',
  live: 'LIVE QUOTE',
  closed: 'TERPUTUS',
  error: 'GANGGUAN',
  loading: 'MEMUAT INSTRUMEN',
  unavailable: 'TIDAK TERSEDIA',
};

const BiquoteQuotePanel: React.FC<BiquoteQuotePanelProps> = ({ apiBaseUrl, isActive }) => {
  const { user, getIdToken } = useAuth();
  const [instruments, setInstruments] = useState<BiquoteInstrument[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [pairEnabled, setPairEnabled] = useState(false);
  const [quote, setQuote] = useState<BiquoteQuoteEvent | null>(null);
  const [status, setStatus] = useState<BiquoteQuoteStatus | 'loading' | 'unavailable'>('unavailable');
  const [error, setError] = useState<string | null>(null);

  const selectedInstrument = useMemo(
    () => instruments.find((item) => item.canonicalInstrumentId === selectedId) ?? null,
    [instruments, selectedId],
  );

  useEffect(() => {
    if (!isActive || !user || !apiBaseUrl.trim()) {
      setInstruments([]);
      setSelectedId('');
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
    if (!pairEnabled || !isActive || !user || !identity || !apiBaseUrl.trim()) {
      setQuote(null);
      if (!pairEnabled) setStatus(instruments.length ? 'closed' : 'unavailable');
      else if (!isActive || !user || !identity) setStatus('unavailable');
      return;
    }
    let active = true;
    let connection: ReturnType<typeof connectBiquoteQuoteStream> | null = null;
    setQuote(null);
    setError(null);
    setStatus('connecting');

    const getFreshTicket = async (): Promise<string> => {
      const token = await user.getIdToken(true);
      return requestBiquoteQuoteTicket(
        { baseUrl: apiBaseUrl, idToken: token },
        identity,
      );
    };

    void (async () => {
      try {
        const token = await getIdToken();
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
            if (active) setQuote(event);
          },
          onStatus: (nextStatus) => {
            if (active) setStatus(nextStatus);
          },
          onError: (reason) => {
            if (active) setError(reason.message);
          },
        });
      } catch (reason) {
        if (!active) return;
        setStatus('error');
        setError(reason instanceof Error ? reason.message : 'Koneksi quote BIQUOTE gagal.');
      }
    })();

    return () => {
      active = false;
      connection?.close();
    };
  }, [apiBaseUrl, getIdToken, identity, instruments.length, isActive, pairEnabled, user]);

  const handleInstrumentChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    setPairEnabled(false);
    setQuote(null);
    setError(null);
    setSelectedId(event.target.value);
  };

  const statusKey = status;
  const isLive = status === 'live' && quote !== null;

  return (
    <section className="biquote-panel" aria-label="BIQUOTE indicative FX quotes">
      <div className="biquote-panel__header">
        <div className="biquote-panel__title">
          <span>BIQUOTE FX</span>
          <span className={\`biquote-panel__status biquote-panel__status--\${status}\`}>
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
          <strong>{isLive && quote ? quote.bid : '—'}</strong>
        </div>
        <div>
          <span>ASK</span>
          <strong>{isLive && quote ? quote.ask : '—'}</strong>
        </div>
        <div>
          <span>MID</span>
          <strong>{isLive && quote ? quote.mid : '—'}</strong>
        </div>
      </div>

      <div className="biquote-panel__footer">
        <span>
          {quote
            ? \`Provider time: \${new Date(quote.providerTimestampSeconds * 1000).toLocaleTimeString()}\`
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
