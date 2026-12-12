import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import {
  getOhlcvServerState,
  setOhlcvServerEnabled,
  OhlcvServerControlError,
  type OhlcvServerState,
} from '../services/ohlcvServerControl';
import './OhlcvServerControl.css';

interface OhlcvServerControlProps { apiBaseUrl: string; }

function messageFor(error: unknown): string {
  return error instanceof OhlcvServerControlError
    ? error.message
    : 'Kontrol OHLCV belum dapat dimuat.';
}

const OhlcvServerControl: React.FC<OhlcvServerControlProps> = ({ apiBaseUrl }) => {
  const { user, status: authStatus, getIdToken } = useAuth();
  const [state, setState] = useState<OhlcvServerState | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user) { setState(null); setError(null); return; }
    if (!apiBaseUrl.trim()) { setState(null); setError('VITE_MARKET_DATA_API_BASE_URL belum dikonfigurasi.'); return; }
    setLoading(true); setError(null);
    try {
      const token = await getIdToken();
      setState(await getOhlcvServerState(apiBaseUrl, token));
    } catch (reason) { setState(null); setError(messageFor(reason)); }
    finally { setLoading(false); }
  }, [apiBaseUrl, getIdToken, user]);

  useEffect(() => {
    let active = true;
    if (!user || !apiBaseUrl.trim()) {
      setState(null);
      setError(user ? 'VITE_MARKET_DATA_API_BASE_URL belum dikonfigurasi.' : null);
      return () => { active = false; };
    }
    setLoading(true); setError(null);
    void (async () => {
      try {
        const token = await getIdToken();
        const next = await getOhlcvServerState(apiBaseUrl, token);
        if (active) setState(next);
      } catch (reason) {
        if (active) { setState(null); setError(messageFor(reason)); }
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [apiBaseUrl, getIdToken, user]);

  const changeEnabled = async (enabled: boolean) => {
    if (!user || pending || !state || state.enabled === enabled) return;
    setPending(true); setError(null);
    try {
      const token = await getIdToken();
      setState(await setOhlcvServerEnabled(apiBaseUrl, token, enabled));
    } catch (reason) {
      setError(messageFor(reason));
      try {
        const token = await getIdToken();
        setState(await getOhlcvServerState(apiBaseUrl, token));
      } catch { /* Preserve the mutation error and current state. */ }
    } finally { setPending(false); }
  };

  const busy = loading || pending;
  return (
    <section className="ohlcv-server-control" aria-labelledby="ohlcv-server-control-title">
      <div className="ohlcv-server-control__heading">
        <div>
          <p className="ohlcv-server-control__eyebrow">OWNER CONTROL · CLOUDFLARE D1</p>
          <h3 id="ohlcv-server-control-title">OHLCV Market Data Server</h3>
        </div>
        <span>MARKET DATA</span>
      </div>
      <p className="ohlcv-server-control__description">
        Kontrol ini khusus aliran candle OHLCV melalui /ws/market-data. Terpisah dari BIQUOTE Quote Server Master.
      </p>
      {!user || authStatus !== 'signed-in' ? (
        <p className="ohlcv-server-control__message" role="status">Masuk menggunakan akun owner yang dikonfigurasi di Cloudflare.</p>
      ) : (
        <>
          <div className="ohlcv-server-control__state" aria-live="polite">
            <span>Status backend</span>
            <strong>{loading ? 'Memuat…' : state ? (state.enabled ? 'ON' : 'OFF') : 'BELUM TERHUBUNG'}</strong>
            {state && <small>Desired state · revision {state.revision} · Cloudflare D1</small>}
          </div>
          {error && <p className="ohlcv-server-control__error" role="alert">{error}</p>}
          <div className="ohlcv-server-control__actions">
            <button type="button" onClick={() => void changeEnabled(true)} disabled={busy || !state || state.enabled}>ON</button>
            <button type="button" onClick={() => void changeEnabled(false)} disabled={busy || !state || !state.enabled}>OFF</button>
            <button type="button" onClick={() => void refresh()} disabled={busy}>Refresh</button>
          </div>
        </>
      )}
      <p className="ohlcv-server-control__footnote">
        ON hanya diterima jika source approval, verifikasi hak akses/redistribusi/persistensi data, ingest secret, Firebase owner, D1, dan Durable Object siap. OFF memblokir koneksi baru dan harus mengonfirmasi drain semua socket. Tombol tidak membuat data pasar dan tidak melewati gerbang provider.
      </p>
    </section>
  );
};

export default OhlcvServerControl;
