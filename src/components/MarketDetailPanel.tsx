import React from 'react';
import { Activity, ArrowUpRight, Droplets, Gauge, Layers, RadioTower, ShieldCheck, Waves } from 'lucide-react';
import type { SpotInstrument } from '../services/spotMarketDataClient';
import { useSpotMarketDataSeriesSnapshot } from '../services/spotMarketDataSeriesStore';
import './MarketDetailPanel.css';

interface Props { pairLabel: string | null; spotInstrument: SpotInstrument | null; onOpenWatchlist: () => void; }

const modules = [
  { title: 'Market Depth', detail: 'Bid/ask ladder and depth distribution', icon: Layers },
  { title: 'Liquidity DNA', detail: 'Liquidity thickness, stability and spread profile', icon: Droplets },
  { title: 'Absorption Observatory', detail: 'Aggressive flow versus observed price response', icon: Waves },
  { title: 'Market Pressure', detail: 'Order-book imbalance and trade-flow context', icon: Gauge },
  { title: 'Microstructure Pulse', detail: 'Trades/sec, volume/sec and update cadence', icon: Activity },
  { title: 'Feed Integrity', detail: 'Latency, sequence continuity and freshness', icon: ShieldCheck },
];

const SpotCandleSnapshot: React.FC<{ instrument: SpotInstrument }> = ({ instrument }) => {
  const snapshot = useSpotMarketDataSeriesSnapshot({
    canonicalInstrumentId: instrument.canonicalInstrumentId,
    rawSymbol: instrument.rawSymbol,
  });
  const latest = snapshot.candles[snapshot.candles.length - 1];
  const number = (value: string) => Number(value).toLocaleString(undefined, { maximumFractionDigits: 8 });
  return (
    <article className="pair-detail__snapshot" aria-live="polite">
      <div className="pair-detail__snapshot-heading">
        <strong>VERIFIED PROVIDER CANDLE SNAPSHOT</strong>
        <span className={`pair-detail__snapshot-status is-${snapshot.status}`}>{snapshot.status === 'ready' ? 'LIVE SNAPSHOT' : snapshot.status === 'stale' ? 'STALE · STREAM OFF' : 'WAITING FOR DATA'}</span>
      </div>
      {latest ? (
        <div className="pair-detail__snapshot-values">
          <div><small>LAST CLOSE</small><strong>{number(latest.close)}</strong></div>
          <div><small>BASE VOLUME · 1M</small><strong>{number(latest.baseVolume)}</strong></div>
          <div><small>CANDLE TIME</small><strong>{new Date(latest.openTimeMs).toLocaleTimeString()}</strong></div>
        </div>
      ) : <p>No verified Binance Spot candle has been received for this pair.</p>}
      <small>Source: Binance Spot kline snapshot · This is candle data, not order-book depth or trade-level order flow.</small>
    </article>
  );
};

const MarketDetailPanel: React.FC<Props> = ({ pairLabel, spotInstrument, onOpenWatchlist }) => (
  <section className="pair-detail" aria-label="Market Detail in This Pair">
    <header className="pair-detail__header">
      <div>
        <p className="pair-detail__eyebrow">DEZZTA · PAIR INTELLIGENCE</p>
        <h2>Market Detail in This Pair</h2>
        <p className="pair-detail__pair">{pairLabel ?? 'No active pair selected'}</p>
      </div>
      <span className="pair-detail__state"><i/> Depth and trade snapshot pending</span>
    </header>
    {!pairLabel && <div className="pair-detail__empty">
      <div className="pair-detail__empty-mark"><RadioTower size={24}/></div>
      <strong>Select a pair to inspect its market structure</strong>
      <p>Choose an instrument in Watchlist or open a Spot pair from Markets. No prices or liquidity values are fabricated.</p>
      <button type="button" onClick={onOpenWatchlist}>Open Watchlist <ArrowUpRight size={14}/></button>
    </div>}
    {spotInstrument && <SpotCandleSnapshot instrument={spotInstrument}/>}
    <div className="pair-detail__grid">{modules.map(({ title, detail, icon: Icon }) => (
      <article className="pair-detail__card" key={title}>
        <div className="pair-detail__card-icon"><Icon size={18}/></div>
        <div className="pair-detail__card-copy">
          <strong>{title}</strong><span>{detail}</span>
          <small>Requires verified order-book or trade-level source</small>
        </div>
      </article>
    ))}</div>
    <p className="pair-detail__footnote">Candle updates are reflected from the selected pair's provider-backed series. Depth, liquidity, absorption and trade-flow metrics remain unavailable until their own verified event streams are connected. Navigation does not activate a market feed.</p>
  </section>
);

export default MarketDetailPanel;
