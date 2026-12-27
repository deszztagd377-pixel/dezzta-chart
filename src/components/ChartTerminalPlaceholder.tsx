import React from 'react';
import { Activity } from 'lucide-react';
import './ChartTerminalPlaceholder.css';

interface Props {
  onOpenMarkets: () => void;
}

const ChartTerminalPlaceholder: React.FC<Props> = ({ onOpenMarkets }) => (
  <section className="chart-terminal" aria-label="DEZZTA Spot chart terminal">
    <div className="chart-terminal__market-strip">
      <div className="chart-terminal__coin">₿</div>
      <div className="chart-terminal__pair"><strong>SPOT CHART</strong><small>BINANCE SPOT · WAITING FOR VERIFIED INSTRUMENT</small><div className="chart-terminal__pair-values"><b>—</b><em>—</em></div></div>
      <div><small>24H VOL</small><strong>—</strong></div>
      <div><small>SPREAD</small><strong>—</strong></div>
      <div><small>HIGH</small><strong>—</strong></div>
      <div><small>LOW</small><strong>—</strong></div>
    </div>
    <div className="chart-terminal__plot">
      <div className="chart-terminal__plot-grid"/>
      <div className="chart-terminal__empty">
        <strong>NO VERIFIED MARKET DATA</strong>
        <span>Chart data appears after a validated instrument and provider history are available.</span>
        <small>No sample candles or fabricated prices are displayed.</small>
        <button type="button" onClick={onOpenMarkets}>OPEN MARKET CONTROLS</button>
      </div>
      <div className="chart-terminal__price-axis"><span>—</span><span>—</span><span>—</span><span>—</span><span>—</span></div>
      <div className="chart-terminal__volume"><span>VOLUME · NO VERIFIED EVENTS</span></div>
    </div>
    <div className="chart-terminal__insights">
      <article><span>◈</span><strong>Liquidity</strong><small>WAITING FOR DEPTH</small></article>
      <article><span>∿</span><strong>CVD</strong><small>WAITING FOR TRADES</small></article>
      <article><span>◇</span><strong>Absorption</strong><small>NO EVENTS</small></article>
      <article><span>♨</span><strong>Volatility</strong><small>NO EVENTS</small></article>
      <article><span><Activity size={14}/></span><strong>Feed Integrity</strong><small>FEED NOT ACTIVE</small></article>
    </div>
  </section>
);

export default ChartTerminalPlaceholder;
