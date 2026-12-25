import React, { useEffect, useMemo, useRef } from 'react';
import { CandlestickSeries, createChart } from 'lightweight-charts';
import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { SpotInstrument } from '../services/spotMarketDataClient';
import './SpotCandlestickChart.css';
import { decideSpotCandleRender, type SpotCandlePoint } from '../services/spotCandleRender';
import { useSpotMarketDataSeriesSnapshot } from '../services/spotMarketDataSeriesStore';

interface Props {
  instrument: SpotInstrument;
  onBackToFutures: () => void;
}

const SpotCandlestickChart: React.FC<Props> = ({ instrument, onBackToFutures }) => {
  const identity = useMemo(() => ({
    canonicalInstrumentId: instrument.canonicalInstrumentId,
    rawSymbol: instrument.rawSymbol,
  }), [instrument.canonicalInstrumentId, instrument.rawSymbol]);
  const snapshot = useSpotMarketDataSeriesSnapshot(identity);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const hasFitContentRef = useRef(false);
  const lastRenderedCandlesRef = useRef<readonly SpotCandlePoint[] | null>(null);
  const identityKey = instrument.canonicalInstrumentId + ':' + instrument.rawSymbol;
  const latestCandle = snapshot.candles[snapshot.candles.length - 1] ?? null;
  const latestClose = latestCandle ? Number(latestCandle.close).toLocaleString(undefined, { maximumFractionDigits: 8 }) : '—';
  const latestCandleTime = latestCandle
    ? new Date(latestCandle.openTimeMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';

  useEffect(() => {
    hasFitContentRef.current = false;
    lastRenderedCandlesRef.current = null;
  }, [identityKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      width: Math.max(container.clientWidth, 1),
      height: Math.max(container.clientHeight, 220),
      layout: { background: { color: '#0d1117' }, textColor: '#c9d1d9' },\n      attributionLogo: false,
      grid: { vertLines: { color: '#202a36' }, horzLines: { color: '#202a36' } },
      rightPriceScale: { borderColor: '#303b49' },
      timeScale: { borderColor: '#303b49', timeVisible: true, secondsVisible: false },
      crosshair: { mode: 1 },
    });
    chartRef.current = chart;
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#26a69a',
      downColor: '#ef5350',
      borderUpColor: '#26a69a',
      borderDownColor: '#ef5350',
      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',
    });
    seriesRef.current = series;
    const resize = () => chart.applyOptions({
      width: Math.max(container.clientWidth, 1),
      height: Math.max(container.clientHeight, 220),
    });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(container);
    window.addEventListener('resize', resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      lastRenderedCandlesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;
    const data = snapshot.candles.map((candle) => ({
      time: Math.floor(candle.openTimeMs / 1000) as UTCTimestamp,
      open: Number(candle.open),
      high: Number(candle.high),
      low: Number(candle.low),
      close: Number(candle.close),
    }));
    const decision = decideSpotCandleRender(lastRenderedCandlesRef.current, data);
    if (decision.kind === "set") series.setData(data);
    else if (decision.kind === "update") series.update(decision.candle);
    if (decision.kind !== "none") lastRenderedCandlesRef.current = data;
    if (data.length && !hasFitContentRef.current) {
      chart.timeScale().fitContent();
      hasFitContentRef.current = true;
    }
  }, [snapshot.candles, snapshot.revision]);

  return (
    <section className="spot-main-chart" aria-label={`Binance Spot chart for ${instrument.rawSymbol}`}>
      <header className="spot-main-chart__header">
        <div>
          <strong>{instrument.rawSymbol} · BINANCE SPOT · 1m</strong>
          <span>{snapshot.status === 'ready' ? 'BINANCE SPOT · REAL PROVIDER DATA' : snapshot.status === 'stale' ? 'LAST VERIFIED DATA · STREAM OFF' : 'WAITING FOR VERIFIED DATA'}</span>
          <span className="spot-main-chart__last-price" aria-live="polite">LAST CLOSE {latestClose} · {latestCandleTime}</span>
        </div>
        <button type="button" onClick={onBackToFutures}>FUTURES CHART</button>
      </header>
      <div className="spot-main-chart__canvas" ref={containerRef}>
        {snapshot.candles.length === 0 && <p>Belum ada candle asli yang diterima. Aktifkan Spot Stream untuk memuat data Binance.</p>}
      </div>
      <footer aria-live="polite">{snapshot.candles.length} candle asli · {latestCandle ? `Candle terakhir ${new Date(latestCandle.openTimeMs).toLocaleString()}` : 'menunggu snapshot'} · {snapshot.status === 'stale' ? 'STREAM OFF · data terakhir dipertahankan' : snapshot.status === 'ready' ? 'menunggu update kline Binance berikutnya' : 'belum ada data'} · Tidak ada data buatan.</footer>
    </section>
  );
};

export default SpotCandlestickChart;
