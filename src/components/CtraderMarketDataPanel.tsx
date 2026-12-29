import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { connectCtraderWebSocket, type CtraderMarketEvent, type CtraderWebSocketConnection, type CtraderStreamStatus } from "../services/ctraderWebSocketClient";
import { requestCtraderWebSocketTicket } from "../services/ctraderWebSocketTicket";
import { assessCtraderObservationFreshness, explainCtraderMarketEvidence, readCtraderMarketView, type CtraderDepthLevelView } from "../services/ctraderMarketView";
import { observeCtraderStreamBackground } from "../services/spotStreamLifecycle";
import { getCtraderOperationalState, getCtraderServerState, setCtraderServerEnabled, type CtraderServerState } from "../services/ctraderServerControl";
import "./CtraderMarketDataPanel.css";

interface Props { apiBaseUrl: string; marketDataApiBaseUrl: string; isActive: boolean; }

const CtraderMarketDataPanel: React.FC<Props> = ({ apiBaseUrl, marketDataApiBaseUrl, isActive }) => {
  const { user, status: authStatus, getIdToken } = useAuth();
  const [symbol, setSymbol] = useState("EURUSD");
  const [status, setStatus] = useState<CtraderStreamStatus>("closed");
  const [activeSymbol, setActiveSymbol] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [eventCount, setEventCount] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastEvent, setLastEvent] = useState<CtraderMarketEvent | null>(null);
  const [lastQuoteEvent, setLastQuoteEvent] = useState<CtraderMarketEvent | null>(null);
  const [lastDepthEvent, setLastDepthEvent] = useState<CtraderMarketEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverState, setServerState] = useState<CtraderServerState | null>(null);
  const [serverBusy, setServerBusy] = useState(false);
  const connectionRef = useRef<CtraderWebSocketConnection | null>(null);
  const connectAttemptRef = useRef(0);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const normalizedSymbol = symbol.trim().toUpperCase();
  const quoteView = readCtraderMarketView(lastQuoteEvent);
  const depthView = readCtraderMarketView(lastDepthEvent);
  const observationFreshness = assessCtraderObservationFreshness(lastDepthEvent ?? lastQuoteEvent, nowMs);
  const formatObservedAge = (milliseconds: number) => milliseconds < 1_000
    ? `${milliseconds} ms` : `${(milliseconds / 1_000).toFixed(1)} s`;

  const refreshServerState = useCallback(async () => {
    if (!user) return;
    try {
      const token = await getIdToken();
      const state = await getCtraderServerState(apiBaseUrl, token);
      setServerState(state);
    } catch (reason) {
      setServerState(null);
      setError(reason instanceof Error ? reason.message : "Status server cTrader tidak tersedia.");
    }
  }, [apiBaseUrl, getIdToken, user]);

  useEffect(() => {
    if (!isActive || (!lastDepthEvent && !lastQuoteEvent)) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [isActive, lastDepthEvent, lastQuoteEvent]);

  useEffect(() => {
    if (isActive && authStatus === "signed-in" && user) void refreshServerState();
  }, [isActive, authStatus, user, refreshServerState]);

  const handleServerToggle = async (enabled: boolean) => {
    if (!user || serverBusy) return;
    if (!enabled) {
      // Invalidate any token/ticket request already in flight before OFF is
      // requested. Its continuation checks this generation before opening a socket.
      connectAttemptRef.current += 1;
    }
    setServerBusy(true);
    setError(null);
    try {
      // Close the local socket before waiting for the remote OFF response. The
      // server request still performs the authoritative upstream shutdown.
      if (!enabled) await disconnect();
      const token = await getIdToken();
      const next = await setCtraderServerEnabled(apiBaseUrl, token, enabled);
      setServerState(next);
    } catch (reason) {
      if (!enabled) setServerState(null);
      setError(reason instanceof Error ? reason.message : "Kontrol global cTrader gagal.");
      if (enabled) await refreshServerState();
    } finally {
      setServerBusy(false);
    }
  };

  const disconnect = async () => {
    const current = connectionRef.current;
    if (!current) {
      setStatus("closed");
      setLastEvent(null);
      setLastQuoteEvent(null);
      setLastDepthEvent(null);
      return true;
    }
    const confirmed = await current.closeAndWait(1_500);
    if (confirmed && connectionRef.current === current) {
      connectionRef.current = null;
      setActiveSymbol(null);
      setStatus("closed");
      setLastEvent(null);
      setLastQuoteEvent(null);
      setLastDepthEvent(null);
    } else if (!confirmed) {
      setError("Penutupan stream belum terkonfirmasi; pair baru diblokir.");
    }
    return confirmed;
  };

  const connect = async () => {
    if (!isActive || !user || !serverState?.enabled || busy || (status === "subscribed" && normalizedSymbol === activeSymbol)) return;
    if (!/^[A-Z0-9._-]{2,32}$/.test(normalizedSymbol)) { setError("Format symbol cTrader tidak valid."); return; }
    const requestedSymbol = normalizedSymbol;
    const attempt = ++connectAttemptRef.current;
    setBusy(true);
    setStatus("connecting");
    setError(null);
    try {
      // A pair switch is serialized: the old provider socket must close before
      // requesting a ticket or opening the next subscription.
      const previous = connectionRef.current;
      if (previous) {
        const stopped = await previous.closeAndWait(1_500);
        if (!stopped) {
          setError("Stream pair sebelumnya belum terkonfirmasi berhenti; pair baru diblokir.");
          return;
        }
        if (connectionRef.current === previous) connectionRef.current = null;
        setActiveSymbol(null);
        setStatus("closed");
        setLastEvent(null);
        setLastQuoteEvent(null);
        setLastDepthEvent(null);
      }
      const token = await getIdToken();
      if (!isActiveRef.current || attempt !== connectAttemptRef.current) return;
      const ticket = await requestCtraderWebSocketTicket(apiBaseUrl, token, requestedSymbol);
      if (!isActiveRef.current || attempt !== connectAttemptRef.current) return;
      const connection = connectCtraderWebSocket({
        baseUrl: marketDataApiBaseUrl,
        symbol: requestedSymbol,
        ticket,
        onStatus: next => {
          if (connectionRef.current === connection) setStatus(next);
        },
        onError: reason => {
          if (connectionRef.current === connection) setError(reason.message);
        },
        onEvent: event => {
          if (connectionRef.current === connection) {
            setEventCount(value => value + 1);
            setLastEvent(event);
            if (event.type === "spot_quote") setLastQuoteEvent(event);
            if (event.type === "depth_delta") setLastDepthEvent(event);
          }
        },
        onClose: () => {
          if (connectionRef.current === connection) {
            connectionRef.current = null;
            setActiveSymbol(null);
            setLastEvent(null);
            setLastQuoteEvent(null);
            setLastDepthEvent(null);
          }
        },
      });
      connectionRef.current = connection;
      setActiveSymbol(requestedSymbol);
      setStatus("connecting");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Koneksi cTrader gagal.");
      if (!connectionRef.current) setStatus("closed");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!isActive) return;
    const stopForBackground = () => {
      connectAttemptRef.current += 1;
      // App.tsx owns the single batched keepalive shutdown for every provider.
      // This observer only closes the local cTrader socket, avoiding a duplicate
      // provider-specific OFF request during the same background transition.
      const current = connectionRef.current;
      if (!current) {
        setStatus("closed");
        return;
      }
      void current.closeAndWait(1_500).then(confirmed => {
        if (confirmed && connectionRef.current === current) {
          connectionRef.current = null;
          setActiveSymbol(null);
          setStatus("closed");
        } else if (!confirmed) {
          setError("OFF belum terkonfirmasi; koneksi baru tetap diblokir.");
        }
      });
    };
    return observeCtraderStreamBackground(stopForBackground);
  }, [apiBaseUrl, getIdToken, isActive]);

  useEffect(() => {
    if (isActive) return;
    connectAttemptRef.current += 1;
    const current = connectionRef.current;
    if (!current) return;
    void current.closeAndWait(1_500).then(confirmed => {
      if (confirmed && connectionRef.current === current) {
        connectionRef.current = null;
        setActiveSymbol(null);
        setStatus("closed");
      } else if (!confirmed) {
        setError("OFF belum terkonfirmasi; koneksi baru tetap diblokir.");
      }
    });
  }, [isActive]);

  useEffect(() => () => {
    connectAttemptRef.current += 1;
    const current = connectionRef.current;
    if (current) void current.closeAndWait(1_500);
  }, []);

  const renderLevels = (side: "BID" | "ASK", levels: CtraderDepthLevelView[]) => (
    <section className="ctrader-depth__side" aria-label={side + " market depth"}>
      <h4>{side}</h4>
      <div className="ctrader-depth__header"><span>Price</span><span>Size</span></div>
      {levels.length === 0
        ? <p className="ctrader-depth__empty">Belum ada level {side.toLowerCase()} dari provider.</p>
        : levels.map((level, index) => (
          <div className="ctrader-depth__row" key={level.quoteId ?? side + level.price + index}>
            <span>{level.price}</span><span>{level.size}</span>
          </div>
        ))}
    </section>
  );

  return (
    <section className="ctrader-market-data-panel" aria-labelledby="ctrader-market-data-title">
      <div className="ctrader-market-data-panel__heading">
        <div><p>LIVE BROKER FEED</p><h3 id="ctrader-market-data-title">cTrader Spot + Market Depth</h3></div>
        <strong data-status={getCtraderOperationalState(serverState) === "off_healthy" ? "off_healthy" : status}>{getCtraderOperationalState(serverState) === "off_healthy" ? "OFF" : status.toUpperCase()}</strong>
      </div>
      <p>Open API live. Hanya satu pair aktif; pair sebelumnya harus terkonfirmasi berhenti sebelum pair baru dibuka.</p>
      {authStatus !== "signed-in" || !user
        ? <p role="status">Login dengan akun pemilik yang diotorisasi untuk membuka stream cTrader.</p>
        : <>
          <div className="ctrader-market-data-panel__actions">
            <button type="button" disabled={serverBusy} onClick={() => void handleServerToggle(false)}>
              {serverBusy ? "UPDATING…" : "GLOBAL OFF"}
            </button>
            <button type="button" disabled={serverBusy || !serverState?.readiness.ready || serverState.enabled} onClick={() => void handleServerToggle(true)}>
              GLOBAL ON
            </button>
            <button type="button" disabled={serverBusy} onClick={() => void refreshServerState()}>Refresh server</button>
          </div>
          <p>Server global: {serverState ? (serverState.enabled ? "ON" : "OFF") : "UNAVAILABLE"}</p>
          <p>Readiness: {serverState?.readiness.ready ? "READY" : "NOT READY"}</p>
          {serverState && !serverState.readiness.ready && serverState.readiness.missingConfiguration.length > 0 && (
            <section className="ctrader-readiness-blockers" aria-label="cTrader readiness blockers" role="status">
              <h4>Konfigurasi cTrader belum lengkap</h4>
              <p>Feed tetap OFF sampai seluruh gate provider diverifikasi oleh administrator yang berwenang.</p>
              <ul>
                {serverState.readiness.missingConfiguration.map((key) => (
                  <li key={key}><code>{key}</code></li>
                ))}
              </ul>
              <p>Jangan menaruh client secret atau refresh token di chat, log, maupun APK.</p>
            </section>
          )}
          <label>Symbol cTrader
            <input value={symbol} onChange={event => setSymbol(event.target.value.toUpperCase())} maxLength={32} autoCapitalize="characters" />
          </label>
          <div className="ctrader-market-data-panel__actions">
            <button type="button" disabled={busy || serverBusy || !isActive || !serverState?.enabled || status === "connecting" || (status === "subscribed" && normalizedSymbol === activeSymbol)} onClick={() => void connect()}>Connect live</button>
            <button type="button" disabled={busy || !connectionRef.current} onClick={() => void disconnect()}>Disconnect / OFF</button>
          </div>
          {error && <p role="alert">{error}</p>}
          <p>Pair aktif: {activeSymbol ?? "tidak ada"}</p>
          <p>Event diterima: {eventCount}</p>
          <p role="status">Observasi: <strong>{observationFreshness.status.toUpperCase()}</strong>{observationFreshness.status === "fresh" || observationFreshness.status === "stale" ? ` · umur receive-time ${observationFreshness.ageMs} ms` : ""} · bukan estimasi one-way latency.</p>
          {quoteView.kind === "quote" && (
            <div className="ctrader-quote" aria-label="Live cTrader bid and ask">
              <div><span>Bid</span><strong>{quoteView.bid ?? "—"}</strong></div>
              <div><span>Ask</span><strong>{quoteView.ask ?? "—"}</strong></div>
            </div>
          )}
          {(lastDepthEvent || lastQuoteEvent) && <p className="ctrader-depth__integrity" aria-live="polite">{explainCtraderMarketEvidence(lastDepthEvent ?? lastQuoteEvent)}</p>}
          {depthView.kind === "depth" && (
            <div className="ctrader-depth" aria-label="Live cTrader market depth">
              <div className="ctrader-depth__heading">
                <strong>Accumulated depth · partial</strong>
                <span>10 level teratas per sisi</span>
              </div>
              <p className="ctrader-depth__integrity">Snapshot lengkap belum diverifikasi. Ini hanya level yang terakumulasi dari delta provider; sequence provider tidak tersedia.</p>
              <div className="ctrader-depth__grid">
                {renderLevels("ASK", depthView.asks)}
                {renderLevels("BID", depthView.bids)}
              </div>
              <section className="ctrader-depth__residence" aria-label="Observed quote residence">
                <div className="ctrader-depth__heading">
                  <strong>Quote residence · observed since subscription</strong>
                  <span>+{depthView.depthChanges.addedCount} / ↻{depthView.depthChanges.updatedCount} / −{depthView.depthChanges.deleted.length}</span>
                </div>
                <p className="ctrader-depth__integrity">Umur di bawah hanya dihitung sejak adapter mulai mengamati quote; bukan umur order sebelum koneksi. Ini bukan klasifikasi spoofing atau iceberg.</p>
                {depthView.quoteObservations.length === 0
                  ? <p className="ctrader-depth__empty">Belum ada quote ID yang dapat diamati.</p>
                  : depthView.quoteObservations.slice(0, 10).map(quote => (
                    <div className="ctrader-depth__observation" key={quote.quoteId}>
                      <span>{quote.side.toUpperCase()} · {quote.price} × {quote.size}</span>
                      <strong>{formatObservedAge(quote.observedAgeMs)} · {quote.updateCount} update</strong>
                    </div>
                  ))}
                {depthView.depthChanges.deleted.map(quote => (
                  <div className="ctrader-depth__observation" key={quote.quoteId}>
                    <span>REMOVED {quote.side.toUpperCase()} · {quote.price} × {quote.size}</span>
                    <strong>Observed {formatObservedAge(quote.observedDurationMs)}</strong>
                  </div>
                ))}
              </section>
            </div>
          )}
          {lastEvent && quoteView.kind === "unavailable" && depthView.kind === "unavailable" && (
            <p role="status">Event diterima, tetapi tidak berisi quote/depth yang valid untuk ditampilkan.</p>
          )}
        </>}
    </section>
  );
};

export default CtraderMarketDataPanel;
