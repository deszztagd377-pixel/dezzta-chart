import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import {
  getWebSocketServerState,
  isWebSocketOffActionDisabled,
  isWebSocketOnActionDisabled,
  setWebSocketServerEnabled,
  WebSocketServerControlError,
  type WebSocketServerState,
} from '../services/websocketServerControl';
import './WebSocketServerControl.css';

interface WebSocketServerControlProps {
  apiBaseUrl: string;
}

function messageFor(error: unknown): string {
  if (error instanceof WebSocketServerControlError) return error.message;
  return 'Kontrol WebSocket belum dapat dimuat. Coba perbarui status.';
}

const WebSocketServerControl: React.FC<WebSocketServerControlProps> = ({ apiBaseUrl }) => {
  const { user, status: authStatus, getIdToken } = useAuth();
  const [state, setState] = useState<WebSocketServerState | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user) {
      setState(null);
      setError(null);
      return;
    }
    if (!apiBaseUrl.trim()) {
      setState(null);
      setError('Alamat backend belum dikonfigurasi.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const token = await getIdToken();
      const next = await getWebSocketServerState(apiBaseUrl, token);
      setState(next);
    } catch (reason) {
      setState(null);
      setError(messageFor(reason));
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, getIdToken, user]);

  useEffect(() => {
    let active = true;
    if (!user) {
      setState(null);
      setError(null);
      return () => { active = false; };
    }
    if (!apiBaseUrl.trim()) {
      setState(null);
      setError('Alamat backend belum dikonfigurasi.');
      return () => { active = false; };
    }
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const token = await getIdToken();
        const next = await getWebSocketServerState(apiBaseUrl, token);
        if (active) setState(next);
      } catch (reason) {
        if (active) {
          setState(null);
          setError(messageFor(reason));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [apiBaseUrl, getIdToken, user]);

  const changeEnabled = async (enabled: boolean) => {
    if (!user || pending || (enabled && state?.enabled === true)) return;
    setPending(true);
    setError(null);
    try {
      const token = await getIdToken();
      const next = await setWebSocketServerEnabled(apiBaseUrl, token, enabled);
      setState(next);
    } catch (reason) {
      setError(messageFor(reason));
      // Re-read authoritative state without erasing the primary mutation error.
      try {
        const token = await getIdToken();
        const latest = await getWebSocketServerState(apiBaseUrl, token);
        setState(latest);
      } catch {
        // Preserve the mutation error; the next explicit refresh can retry.
      }
    } finally {
      setPending(false);
    }
  };

  const busy = loading || pending;
  return (
    <section className="websocket-server-control" aria-labelledby="websocket-server-control-title">
      <div className="websocket-server-control__heading">
        <div>
          <p className="websocket-server-control__eyebrow">OWNER CONTROL</p>
          <h3 id="websocket-server-control-title">WebSocket Server Master</h3>
        </div>
        <span className="websocket-server-control__scope">GLOBAL GATEWAY</span>
      </div>
      <p className="websocket-server-control__description">
        Sakelar ini mengatur gateway WebSocket secara global. Status bersama tersimpan di Cloudflare D1 dan terpisah dari koneksi per akun serta izin timeframe detik.
      </p>
      {authStatus !== 'signed-in' || !user ? (
        <p className="websocket-server-control__message" role="status">
          Masuk dengan akun pemilik yang telah diotorisasi untuk melihat kontrol server.
        </p>
      ) : (
        <>
          <div className="websocket-server-control__state" aria-live="polite">
            <span>Perintah tersimpan</span>
            <strong>{loading ? 'Memuat…' : state ? (state.enabled ? 'ON diminta' : 'OFF diminta') : 'Tidak tersedia'}</strong>
            {state && <small>Desired state · revisi {state.revision} · {state.storage === 'd1' ? 'Cloudflare D1' : state.scope === 'shared' ? 'Shared Redis' : 'Process-local (non-production)'}</small>}
          </div>
          {state?.effectiveState && (
            <div className="websocket-server-control__effective" aria-live="polite">
              <span>Status efektif lintas-replica</span>
              <strong>
                {state.effectiveState === 'enabled'
                  ? 'Gateway ON'
                  : state.effectiveState === 'provider_stopped_confirmed'
                    ? 'OFF terkonfirmasi'
                    : 'OFF masih menunggu konfirmasi'}
              </strong>
              <small>
                {state.acknowledgedInstances ?? 0}/{state.registeredInstanceCount ?? 0} replica mengakui revision ini
              </small>
              {!!state.pendingInstances?.length && (
                <small>Belum mengakui: {state.pendingInstances.join(', ')}</small>
              )}
            </div>
          )}
          {error && <p className="websocket-server-control__error" role="alert">{error}</p>}
          <div className="websocket-server-control__actions">
            <button type="button" onClick={() => void changeEnabled(true)} disabled={busy || isWebSocketOnActionDisabled(state)}>
              Nyalakan server
            </button>
            <button type="button" onClick={() => void changeEnabled(false)} disabled={busy || isWebSocketOffActionDisabled(state)}>
              Matikan server
            </button>
            <button type="button" onClick={() => void refresh()} disabled={busy}>
              Perbarui status
            </button>
          </div>
        </>
      )}
      <p className="websocket-server-control__footnote">
        ON/OFF di atas adalah desired state yang tersimpan di Cloudflare D1. GET membaca status tersimpan; API saat ini belum menyediakan health-check upstream independen. OFF meminta Durable Object menutup socket klien dan menghentikan koneksi provider; respons sukses mengonfirmasi handler stop selesai, bukan bukti terpisah bahwa peer provider sudah menutup koneksi jaringan atau bahwa seluruh pemakaian Cloudflare berhenti. Sakelar ini tidak menonaktifkan deployment Worker maupun biaya dasar akun.
      </p>
    </section>
  );
};

export default WebSocketServerControl;
