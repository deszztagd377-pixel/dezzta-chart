import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { fetchSpotInstruments, type SpotInstrument } from "../services/spotMarketDataClient";
import { spotMarketDataSeriesStore, useSpotMarketDataSeriesRevision } from "../services/spotMarketDataSeriesStore";
import { compareScannerPairs, type ScannerPairBar } from "../services/scannerPairMath";
import { analyzeOrderBookSnapshot, describeOrderBookSnapshot } from "../services/scannerPairOrderBook";
import { explainScannerPairEvidence } from "../services/scannerPairExplanation";
import { useScannerDepthSnapshotCache } from "../services/scannerPairDepthStore";
import "./ScannerPairPanel.css";

const MAX_BAR_AGE_MS = 180_000;
const MAX_LATEST_TIME_SKEW_MS = 60_000;
type LoadState = "idle" | "loading" | "ready" | "error";

function formatPercent(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(3)}%`;
}
function formatPoints(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(3)} pp`;
}
function formatDepth(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(value);
}

const ScannerPairPanel: React.FC<{ apiBaseUrl: string; isActive: boolean }> = ({ apiBaseUrl, isActive }) => {
  const { user, getIdToken } = useAuth();
  const [instruments, setInstruments] = useState<SpotInstrument[]>([]);
  const [baseId, setBaseId] = useState("");
  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const depthCache = useScannerDepthSnapshotCache();
  const providerSeriesRevision = useSpotMarketDataSeriesRevision();

  // Re-evaluate cached-bar freshness while the scanner is visible. This is a
  // local clock only: it does not poll the API, open a socket, or consume quota.
  useEffect(() => {
    if (!isActive) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, [isActive]);

  useEffect(() => {
    if (!isActive || !user || !apiBaseUrl.trim()) {
      setLoadState("idle");
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoadState("loading");
    setError("");
    void getIdToken()
      .then(idToken => fetchSpotInstruments({ baseUrl: apiBaseUrl, idToken, signal: controller.signal }))
      .then(items => {
        if (!active || controller.signal.aborted) return;
        setInstruments(items);
        setBaseId(current => items.some(item => item.canonicalInstrumentId === current)
          ? current : items[0]?.canonicalInstrumentId ?? "");
        setLoadState("ready");
      })
      .catch(reason => {
        if (!active || controller.signal.aborted) return;
        setInstruments([]);
        setLoadState("error");
        setError(reason instanceof Error ? reason.message : "Katalog instrumen tidak tersedia.");
      });
    return () => { active = false; controller.abort(); };
  }, [apiBaseUrl, getIdToken, isActive, user]);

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
  const result = useMemo(() => baseId
    ? compareScannerPairs(availableBars, baseId, nowMs, {
        maxBarAgeMs: MAX_BAR_AGE_MS,
        maxLatestTimeSkewMs: MAX_LATEST_TIME_SKEW_MS,
      })
    : null, [availableBars, baseId, nowMs]);

  useEffect(() => {
    if (availableBars.length && !availableBars.some(bar => bar.canonicalInstrumentId === baseId)) {
      setBaseId(availableBars[0].canonicalInstrumentId);
    }
  }, [availableBars, baseId]);

  const baseInstrument = instruments.find(item => item.canonicalInstrumentId === baseId);
  const excludedCount = result?.excluded.length ?? 0;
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
  const freshDepthByInstrument = useMemo(() => new Map(
    freshDepthRows.flatMap(row => row.analysis.ok
      ? [[row.analysis.canonicalInstrumentId, row.analysis] as const]
      : []),
  ), [freshDepthRows]);

  return (
    <section className="scanner-pair" aria-labelledby="scanner-pair-title">
      <header className="scanner-pair__header">
        <div>
          <p className="scanner-pair__eyebrow">READ-ONLY · CACHED MARKET DATA</p>
          <h2 id="scanner-pair-title">Scanner Pair</h2>
          <p>Perbandingan perubahan harga relatif dari candle Binance Spot yang sudah tersimpan.</p>
        </div>
        <span className={`scanner-pair__status scanner-pair__status--${loadState}`}>
          {loadState === "loading" ? "LOADING" : loadState === "ready" ? "CACHE ONLY" : loadState === "error" ? "UNAVAILABLE" : "IDLE"}
        </span>
      </header>

      {!user && <p className="scanner-pair__message">Login diperlukan untuk membaca katalog instrumen yang terverifikasi.</p>}
      {error && <p className="scanner-pair__message scanner-pair__message--error" role="alert">{error}</p>}

      <div className="scanner-pair__controls">
        <label>
          <span>Base pair</span>
          <select value={baseId} disabled={!availableBars.length} onChange={event => setBaseId(event.target.value)}>
            {!availableBars.length && <option value="">Belum ada cache candle yang segar</option>}
            {availableBars.map(bar => <option key={bar.canonicalInstrumentId} value={bar.canonicalInstrumentId}>{bar.symbol}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setRevision(value => value + 1)} disabled={!isActive}>
          Refresh cache
        </button>
      </div>

      <div className="scanner-pair__coverage" aria-live="polite">
        <span>Katalog: <strong>{instruments.length}</strong></span>
        <span>Cache 2+ candle: <strong>{cached.cachedSeriesCount}</strong></span>
        <span>Fresh: <strong>{availableBars.length}</strong></span>
        <span>Excluded: <strong>{excludedCount}</strong></span>
      </div>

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
        {freshDepthRows.length === 0 ? (
          <p className="scanner-pair__depth-empty">Belum ada snapshot depth segar. Scanner tidak membuka stream tambahan; buka pair secara manual untuk menerima feed.</p>
        ) : (
          <div className="scanner-pair__table-wrap">
            <table className="scanner-pair__table scanner-pair__depth-table">
              <thead><tr><th>Pair</th><th>Spread (bps)</th><th>Bid depth</th><th>Ask depth</th><th>Imbalance</th><th>Top concentration B/A</th><th>Imbalance by distance</th><th>Observed price-level presence</th><th>Interpretasi snapshot</th></tr></thead>
              <tbody>
                {freshDepthRows.map(({ snapshot, analysis }) => analysis.ok ? (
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
                      <span>Bid max: {analysis.maxBidLevelPresenceMs === null ? "—" : `${(analysis.maxBidLevelPresenceMs / 1000).toFixed(1)}s`}</span>
                      <span>Ask max: {analysis.maxAskLevelPresenceMs === null ? "—" : `${(analysis.maxAskLevelPresenceMs / 1000).toFixed(1)}s`}</span>
                    </td>
                    <td className="scanner-pair__interpretation">{describeOrderBookSnapshot(analysis)}</td>
                  </tr>
                ) : null)}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <footer className="scanner-pair__footnote">
        Halaman ini tidak mengaktifkan WebSocket atau upstream. Data berasal dari cache candle yang sudah diterima sebelumnya; pair tanpa data segar dikeluarkan. Analitik order book memakai snapshot depth Binance tervalidasi yang terakhir diterima; snapshot kedaluwarsa otomatis dikeluarkan. Band jarak dihitung relatif terhadap midpoint snapshot. Durasi observed price-level adalah keberadaan level harga agregat pada snapshot berurutan, bukan umur satu order individual dan bukan bukti iceberg atau spoofing.
      </footer>
    </section>
  );
};

export default ScannerPairPanel;
