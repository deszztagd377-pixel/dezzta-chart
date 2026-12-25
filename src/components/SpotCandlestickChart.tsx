import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickSeries, HistogramSeries, LineSeries, createChart } from 'lightweight-charts';
import type { IChartApi, IPriceLine, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import type { SpotInstrument } from '../services/spotMarketDataClient';
import './SpotCandlestickChart.css';
import { decideSpotCandleRender, type SpotCandlePoint } from '../services/spotCandleRender';
import { useSpotMarketDataSeriesSnapshot } from '../services/spotMarketDataSeriesStore';
import { calculateEma, calculateSma } from '../services/spotBasicIndicators';

type IndicatorTab = 'basic' | 'order-flow';
type DrawingTool = 'cursor' | 'horizontal';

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
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const smaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const emaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const hasFitContentRef = useRef(false);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const [drawingTool, setDrawingTool] = useState<DrawingTool>('cursor');
  const lastRenderedCandlesRef = useRef<readonly SpotCandlePoint[] | null>(null);
  const [indicatorTab, setIndicatorTab] = useState<IndicatorTab>('basic');
  const [intervalCategory, setIntervalCategory] = useState<'seconds' | 'minutes' | 'hours' | 'days'>('minutes');
  const [smaEnabled, setSmaEnabled] = useState(false);
  const [emaEnabled, setEmaEnabled] = useState(false);
  const [volumeEnabled, setVolumeEnabled] = useState(true);
  const [gridEnabled, setGridEnabled] = useState(true);
  const [crosshairEnabled, setCrosshairEnabled] = useState(true);
  const identityKey = instrument.canonicalInstrumentId + ':' + instrument.rawSymbol;
  const latestCandle = snapshot.candles[snapshot.candles.length - 1] ?? null;
  const latestClose = latestCandle ? Number(latestCandle.close).toLocaleString(undefined, { maximumFractionDigits: 8 }) : '—';
  const latestCandleTime = latestCandle
    ? new Date(latestCandle.openTimeMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';
  const latestHigh = latestCandle ? Number(latestCandle.high).toLocaleString(undefined, { maximumFractionDigits: 8 }) : '—';
  const latestLow = latestCandle ? Number(latestCandle.low).toLocaleString(undefined, { maximumFractionDigits: 8 }) : '—';
  const latestVolume = latestCandle ? Number(latestCandle.baseVolume).toLocaleString(undefined, { maximumFractionDigits: 6 }) : '—';

  useEffect(() => {
    hasFitContentRef.current = false;
    lastRenderedCandlesRef.current = null;
    setSmaEnabled(false);
    setEmaEnabled(false);
  }, [identityKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      width: Math.max(container.clientWidth, 1),
      height: Math.max(container.clientHeight, 220),
      layout: { background: { color: '#030817' }, textColor: '#9bb2d5', fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif', fontSize: 10 },
      grid: { vertLines: { color: 'rgba(48, 91, 151, 0.18)' }, horzLines: { color: 'rgba(48, 91, 151, 0.18)' } },
      rightPriceScale: { borderColor: 'rgba(45, 105, 185, 0.38)', textColor: '#8ea9ce' },
      timeScale: { borderColor: 'rgba(45, 105, 185, 0.3)', timeVisible: true, secondsVisible: false, rightOffset: 5 },
      crosshair: { mode: 1, vertLine: { color: 'rgba(62, 190, 255, 0.62)', width: 1, style: 2, labelBackgroundColor: '#07518d' }, horzLine: { color: 'rgba(62, 190, 255, 0.5)', width: 1, style: 2, labelBackgroundColor: '#07518d' } },
    });
    chartRef.current = chart;
    candleSeriesRef.current = chart.addSeries(CandlestickSeries, {
      upColor: '#00d3a6', downColor: '#ff416f',
      borderUpColor: '#00d3a6', borderDownColor: '#ff416f',
      wickUpColor: '#00d3a6', wickDownColor: '#ff416f',
    });
    smaSeriesRef.current = chart.addSeries(LineSeries, {
      color: '#f5c451', lineWidth: 2, priceLineVisible: false, lastValueVisible: true, title: 'SMA 20',
    });
    emaSeriesRef.current = chart.addSeries(LineSeries, {
      color: '#58b8ff', lineWidth: 2, priceLineVisible: false, lastValueVisible: true, title: 'EMA 20',
    });
    volumeSeriesRef.current = chart.addSeries(HistogramSeries, { priceScaleId: 'volume', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 }, visible: false });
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
      candleSeriesRef.current = null;
      smaSeriesRef.current = null;
      emaSeriesRef.current = null;
      volumeSeriesRef.current = null;
      lastRenderedCandlesRef.current = null;
      priceLinesRef.current = [];
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    const candles = candleSeriesRef.current;
    const sma = smaSeriesRef.current;
    const ema = emaSeriesRef.current;
    const volume = volumeSeriesRef.current;
    if (!chart || !candles || !sma || !ema || !volume) return;
    const data = snapshot.candles.map((candle) => ({
      time: Math.floor(candle.openTimeMs / 1000) as UTCTimestamp,
      open: Number(candle.open), high: Number(candle.high),
      low: Number(candle.low), close: Number(candle.close),
    }));
    const decision = decideSpotCandleRender(lastRenderedCandlesRef.current, data);
    if (decision.kind === 'set') candles.setData(data);
    else if (decision.kind === 'update') candles.update(decision.candle);
    if (decision.kind !== 'none') lastRenderedCandlesRef.current = data;

    const closes = data.map(({ time, close }) => ({ time, close }));
    sma.setData(smaEnabled ? calculateSma(closes, 20) : []);
    ema.setData(emaEnabled ? calculateEma(closes, 20) : []);
    volume.setData(volumeEnabled ? snapshot.candles.map(candle => ({
      time: Math.floor(candle.openTimeMs / 1000) as UTCTimestamp,
      value: Number(candle.baseVolume),
      color: Number(candle.close) >= Number(candle.open) ? 'rgba(0,211,166,.72)' : 'rgba(255,67,105,.72)',
    })).filter(point => Number.isFinite(point.value) && point.value >= 0) : []);
    if (data.length && !hasFitContentRef.current) {
      chart.timeScale().fitContent();
      hasFitContentRef.current = true;
    }
  }, [snapshot.candles, snapshot.revision, smaEnabled, emaEnabled, volumeEnabled]);

  useEffect(() => {
    chartRef.current?.applyOptions({
      grid: { vertLines: { visible: gridEnabled }, horzLines: { visible: gridEnabled } },
      crosshair: { mode: crosshairEnabled ? 1 : 0 },
    });
  }, [gridEnabled, crosshairEnabled]);

  useEffect(() => {
    const chart = chartRef.current;
    const series = candleSeriesRef.current;
    if (!chart || !series) return;
    const onChartClick = (param: import('lightweight-charts').MouseEventParams<UTCTimestamp>) => {
      if (drawingTool !== 'horizontal' || !param.point) return;
      const price = series.coordinateToPrice(param.point.y);
      if (price === null || !Number.isFinite(price)) return;
      const line = series.createPriceLine({ price, color: '#36c9ff', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: 'DEZZTA LEVEL' });
      priceLinesRef.current.push(line);
      setDrawingTool('cursor');
    };
    chart.subscribeClick(onChartClick);
    return () => chart.unsubscribeClick(onChartClick);
  }, [drawingTool]);

  return (
    <section className="spot-main-chart" aria-label={`Binance Spot chart for ${instrument.rawSymbol}`}>
      <header className="spot-main-chart__header">
        <div>
          <strong>{instrument.rawSymbol} · BINANCE SPOT · 1m</strong>
          <span>{snapshot.status === 'ready' ? 'BINANCE SPOT · REAL PROVIDER DATA' : snapshot.status === 'stale' ? 'LAST VERIFIED DATA · STREAM OFF' : 'WAITING FOR VERIFIED DATA'}</span>
          <span className="spot-main-chart__last-price" aria-live="polite">LAST CLOSE {latestClose} · {latestCandleTime}</span>
        </div>
        <span className="spot-chart-provider">BINANCE · 1M</span>
      </header>
      <div className="spot-chart-market-stats" aria-label="Latest verified candle statistics">
        <div><span>LAST</span><strong>{latestClose}</strong></div>
        <div><span>HIGH</span><strong>{latestHigh}</strong></div>
        <div><span>LOW</span><strong>{latestLow}</strong></div>
        <div><span>BASE VOL</span><strong>{latestVolume}</strong></div>
      </div>
      <div className="spot-chart-timeframe" aria-label="Timeframe selection">
        <div className="spot-chart-timeframe__categories" role="group" aria-label="Timeframe category">
          <button type="button" className={intervalCategory === 'seconds' ? 'is-active' : ''} aria-pressed={intervalCategory === 'seconds'} onClick={() => setIntervalCategory('seconds')}>Seconds</button>
          <button type="button" className={intervalCategory === 'minutes' ? 'is-active' : ''} aria-pressed={intervalCategory === 'minutes'} onClick={() => setIntervalCategory('minutes')}>Minutes</button>
          <button type="button" className={intervalCategory === 'hours' ? 'is-active' : ''} aria-pressed={intervalCategory === 'hours'} onClick={() => setIntervalCategory('hours')}>Hours</button>
          <button type="button" className={intervalCategory === 'days' ? 'is-active' : ''} aria-pressed={intervalCategory === 'days'} onClick={() => setIntervalCategory('days')}>Days</button>
        </div>
        <div className="spot-chart-intervals" role="group" aria-label={`${intervalCategory} chart intervals`}>
          {(intervalCategory === 'seconds' ? ['1s','2s','3s','5s','10s','15s','30s','45s'] :
            intervalCategory === 'minutes' ? ['1m','3m','5m','15m'] :
              intervalCategory === 'hours' ? ['1h','4h','12h'] : ['1D','1W']).map(interval => (
            <button key={interval} type="button" disabled={interval !== '1m'} className={interval === '1m' ? 'is-active' : ''} aria-pressed={interval === '1m'} title={interval === '1m' ? 'Verified Binance Spot kline interval' : 'Interval source not verified by the active provider contract'}>{interval}</button>
          ))}
        </div>
      </div>
      <div className="spot-indicator-workspace">
        <div className="spot-indicator-tabs" role="tablist" aria-label="Indicator categories">
          <button type="button" role="tab" aria-selected={indicatorTab === 'basic'} className={indicatorTab === 'basic' ? 'active' : ''} onClick={() => setIndicatorTab('basic')}>BASIC INDICATOR</button>
          <button type="button" role="tab" aria-selected={indicatorTab === 'order-flow'} className={indicatorTab === 'order-flow' ? 'active' : ''} onClick={() => setIndicatorTab('order-flow')}>ORDER FLOW PROFESSIONAL INDICATOR</button>
        </div>
        {indicatorTab === 'basic' ? (
          <div className="spot-indicator-controls" role="group" aria-label="Basic indicators">
            <label><input type="checkbox" checked={smaEnabled} onChange={event => setSmaEnabled(event.target.checked)} /> SMA 20</label>
            <label><input type="checkbox" checked={emaEnabled} onChange={event => setEmaEnabled(event.target.checked)} /> EMA 20</label>
            <span>Calculated from verified Binance Spot candle closes.</span>
          </div>
        ) : (
          <div className="spot-order-flow-unavailable">
            <strong>FOOTPRINT PRO · NOT CONNECTED</strong>
            <span>Trade-level bid/ask events are not available in this chart feed. Layout preview only; no executed volume, delta or price-level values are simulated.</span>
            <div className="spot-footprint-preview" aria-label="Footprint layout preview, no market data">
              <div className="spot-footprint-preview__head"><span>BID VOL</span><span>PRICE</span><span>ASK VOL</span></div>
              {Array.from({ length: 5 }, (_, index) => (
                <div className="spot-footprint-preview__row" key={index}>
                  <i aria-hidden="true"/><span>—</span><i aria-hidden="true"/><small>NO EVENT DATA</small>
                </div>
              ))}
              <div className="spot-footprint-preview__state">VISUAL LAYOUT PREVIEW · WAITING FOR VERIFIED TRADE EVENTS</div>
            </div>
          </div>
        )}
      </div>
      <div className="spot-chart-toolbar" role="toolbar" aria-label="Chart controls">
        <button type="button" aria-pressed={crosshairEnabled} onClick={() => setCrosshairEnabled(value => !value)}>Crosshair</button>
        <button type="button" aria-pressed={gridEnabled} onClick={() => setGridEnabled(value => !value)}>Grid</button>
        <button type="button" aria-pressed={volumeEnabled} onClick={() => setVolumeEnabled(value => !value)}>Volume</button>
        <button type="button" onClick={() => chartRef.current?.timeScale().fitContent()}>Fit chart</button>
        <button type="button" onClick={onBackToFutures}>Back</button>
      </div>
      <div className="spot-chart-stage">
        <div className="spot-chart-drawing-tools" role="toolbar" aria-label="Vertical drawing tools">
          <span>TOOLS</span>
          <button type="button" aria-label="Cursor" title="Cursor" aria-pressed={drawingTool === 'cursor'} onClick={() => setDrawingTool('cursor')}>↖</button>
          <button type="button" aria-label="Horizontal price level" title="Horizontal price level" aria-pressed={drawingTool === 'horizontal'} onClick={() => setDrawingTool('horizontal')}>—</button>
          <button type="button" aria-label="Clear price levels" title="Clear price levels" onClick={() => { const series = candleSeriesRef.current; if (series) priceLinesRef.current.forEach(line => series.removePriceLine(line)); priceLinesRef.current = []; }}>⌫</button>
        </div>
        <div className={`spot-main-chart__canvas ${drawingTool === 'horizontal' ? 'is-drawing-level' : ''}`} ref={containerRef}>
          {snapshot.candles.length === 0 && <p>Belum ada candle asli yang diterima. Aktifkan Spot Stream untuk memuat data Binance.</p>}
        </div>
      </div>
      <footer aria-live="polite">{snapshot.candles.length} candle asli · {latestCandle ? `Candle terakhir ${new Date(latestCandle.openTimeMs).toLocaleString()}` : 'menunggu snapshot'} · {drawingTool === 'horizontal' ? 'Pilih posisi pada chart untuk menambah level harga.' : 'Pilih alat garis horizontal untuk menandai level harga.'} · {snapshot.status === 'stale' ? 'STREAM OFF · data terakhir dipertahankan' : snapshot.status === 'ready' ? 'menunggu update kline Binance berikutnya' : 'belum ada data'} · Tidak ada data buatan.</footer>
    </section>
  );
};

export default SpotCandlestickChart;
