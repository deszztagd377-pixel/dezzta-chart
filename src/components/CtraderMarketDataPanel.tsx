import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { connectCtraderWebSocket, type CtraderMarketEvent, type CtraderWebSocketConnection, type CtraderStreamStatus } from "../services/ctraderWebSocketClient";
import { requestCtraderWebSocketTicket } from "../services/ctraderWebSocketTicket";
import "./CtraderMarketDataPanel.css";
interface Props { apiBaseUrl: string; isActive: boolean; }
const CtraderMarketDataPanel: React.FC<Props> = ({ apiBaseUrl, isActive }) => {
  const { user, status: authStatus, getIdToken } = useAuth();
  const [symbol, setSymbol] = useState("EURUSD");
  const [status, setStatus] = useState<CtraderStreamStatus>("closed");
  const [activeSymbol, setActiveSymbol] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [eventCount, setEventCount] = useState(0);
  const [lastEvent, setLastEvent] = useState<CtraderMarketEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const connectionRef = useRef<CtraderWebSocketConnection | null>(null);
  const normalizedSymbol = symbol.trim().toUpperCase();
  const disconnect = async () => {
    const current = connectionRef.current;
    if (!current) { setStatus("closed"); return true; }
    const confirmed = await current.closeAndWait(1_500);
    if (confirmed && connectionRef.current === current) {
      connectionRef.current = null;
      setActiveSymbol(null);
      setStatus("closed");
    } else if (!confirmed) {
      setError("Penutupan stream belum terkonfirmasi; pair baru diblokir.");
    }
    return confirmed;
  };
  const connect = async () => {
    if (!isActive || !user || busy || (status === "subscribed" && normalizedSymbol === activeSymbol)) return;
    if (!/^[A-Z0-9._-]{2,32}$/.test(normalizedSymbol)) { setError("Format symbol cTrader tidak valid."); return; }
    setBusy(true); setError(null);
    try {
      // Keep the old client socket open until the DO confirms upstream stop and
      // activates the requested pair. Closing first would latch global OFF.
      const token = await getIdToken();
      const ticket = await requestCtraderWebSocketTicket(apiBaseUrl, token, normalizedSymbol);
      const connection = connectCtraderWebSocket({
        baseUrl: apiBaseUrl, symbol: normalizedSymbol, ticket,
        onStatus: next => { if (connectionRef.current === connection || connectionRef.current === null) setStatus(next); },
        onError: reason => { if (connectionRef.current === connection || connectionRef.current === null) setError(reason.message); },
        onEvent: event => { if (connectionRef.current === connection || connectionRef.current === null) { setEventCount(value => value + 1); setLastEvent(event); } },
        onClose: () => { if (connectionRef.current === connection) { connectionRef.current = null; setActiveSymbol(null); } },
      });
      connectionRef.current = connection;
      setActiveSymbol(normalizedSymbol);
      setStatus("connecting");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Koneksi cTrader gagal.");
      if (!connectionRef.current) setStatus("closed");
    } finally { setBusy(false); }
  };
  useEffect(() => {
    if (isActive) return;
    const current = connectionRef.current;
    if (!current) return;
    void current.closeAndWait(1_500).then(confirmed => {
      if (confirmed && connectionRef.current === current) {
        connectionRef.current = null; setActiveSymbol(null); setStatus("closed");
      } else if (!confirmed) setError("OFF belum terkonfirmasi; koneksi baru tetap diblokir.");
    });
  }, [isActive]);
  useEffect(() => () => {
    const current = connectionRef.current;
    if (current) void current.closeAndWait(1_500);
  }, []);
  return <section className="ctrader-market-data-panel" aria-labelledby="ctrader-market-data-title">
    <div className="ctrader-market-data-panel__heading"><div><p>LIVE BROKER FEED</p><h3 id="ctrader-market-data-title">cTrader Spot + Market Depth</h3></div>
      <strong data-status={status}>{status.toUpperCase()}</strong></div>
    <p>Feed live Open API. Satu pair aktif; pergantian pair menunggu konfirmasi penutupan stream sebelumnya. Depth tidak memiliki sequence number dari provider.</p>
    {authStatus !== "signed-in" || !user ? <p role="status">Login dengan akun pemilik yang diotorisasi untuk membuka stream cTrader.</p> : <>
      <label>Symbol cTrader
        <input value={symbol} onChange={event => setSymbol(event.target.value.toUpperCase())} maxLength={32} autoCapitalize="characters" />
      </label>
      <div className="ctrader-market-data-panel__actions">
        <button type="button" disabled={busy || !isActive || status === "connecting" || (status === "subscribed" && normalizedSymbol === activeSymbol)} onClick={() => void connect()}>Connect live</button>
        <button type="button" disabled={busy || !connectionRef.current} onClick={() => void disconnect()}>Disconnect / OFF</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <p>Pair aktif: {activeSymbol ?? "tidak ada"}</p>
      <p>Event diterima: {eventCount}</p>
      {lastEvent && <pre>{JSON.stringify({ type: lastEvent.type, symbol: lastEvent.symbol, receivedAtMs: lastEvent.receivedAtMs, sequenceAvailable: false }, null, 2)}</pre>}
    </>}
  </section>;
};
export default CtraderMarketDataPanel;
