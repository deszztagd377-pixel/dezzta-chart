import React, { useState } from 'react';
import { Activity, ArrowLeft, ArrowUpRight, BarChart3, BookOpen, ChevronDown, ChevronRight, CircleHelp, Droplets, Gauge, Layers, PlayCircle, RadioTower, ShieldCheck, Waves, Wrench } from 'lucide-react';
import type { SpotInstrument } from '../services/spotMarketDataClient';
import { useSpotMarketDataSeriesSnapshot } from '../services/spotMarketDataSeriesStore';
import './MarketDetailPanel.css';

interface Props { pairLabel: string | null; spotInstrument: SpotInstrument | null; onOpenWatchlist: () => void; onBackToChart?: () => void; }
type AnalysisTab = 'analysis' | 'tools' | 'studies' | 'more';

const modules = [
  { title: 'Scanner Pair', detail: 'Verified multi-pair spread and order-book ranking', icon: RadioTower, group: 'analysis' },
  { title: 'Liquidity DNA', detail: 'Liquidity thickness, stability and spread profile', icon: Droplets, group: 'analysis' },
  { title: 'Absorption Observatory', detail: 'Aggressive flow versus observed price response', icon: Waves, group: 'analysis' },
  { title: 'Liquidity Migration', detail: 'Track verified changes in resting liquidity', icon: Activity, group: 'analysis' },
  { title: 'Market Pressure', detail: 'Order-book imbalance and trade-flow context', icon: Gauge, group: 'analysis' },
  { title: 'Microstructure Pulse', detail: 'Trades/sec, volume/sec and update cadence', icon: Activity, group: 'analysis' },
  { title: 'Whale Tracker', detail: 'Large observed executions and resting orders', icon: Activity, group: 'analysis' },
  { title: 'Footprint Pro', detail: 'Bid/ask executed volume by price level', icon: BarChart3, group: 'tools' },
  { title: 'Liquidity Heatmap', detail: 'Historical resting-liquidity distribution', icon: Droplets, group: 'tools' },
  { title: 'Volume Profile', detail: 'Volume distribution across traded prices', icon: BarChart3, group: 'tools' },
  { title: 'Market Replay', detail: 'Replay verified market events in sequence', icon: PlayCircle, group: 'tools' },
  { title: 'Feed Integrity', detail: 'Latency, sequence continuity and freshness', icon: ShieldCheck, group: 'studies' },
  { title: 'Market Depth', detail: 'Bid/ask ladder and depth distribution', icon: Layers, group: 'studies' },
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
      <small>Source: Binance Spot kline snapshot · Candle data only, not order-book depth or trade-level order flow.</small>
    </article>
  );
};

const MarketDetailPanel: React.FC<Props> = ({ pairLabel, spotInstrument, onOpenWatchlist, onBackToChart }) => {
  const [tab, setTab] = useState<AnalysisTab>('analysis');
  const [selectedModule, setSelectedModule] = useState<string | null>(null);
  const [insightExpanded, setInsightExpanded] = useState(false);
  const visibleModules = modules.filter(module => tab === 'analysis'
    ? module.group === 'analysis'
    : tab === 'tools' ? module.group === 'tools'
      : tab === 'studies' ? module.group === 'studies' : true);
  const shortcutTitles = ['Scanner Pair', 'Liquidity DNA', 'Footprint Pro', 'Liquidity Heatmap', 'Market Replay'];
  const displayedModules = tab === 'analysis'
    ? modules.filter(module => shortcutTitles.includes(module.title))
    : visibleModules;

  return (
    <section className="pair-detail" aria-label="Market Detail in This Pair">
      <header className="pair-detail__header">
        {onBackToChart && <button type="button" className="pair-detail__back" onClick={onBackToChart} aria-label="Back to chart"><ArrowLeft size={17}/></button>}
        <span className="pair-detail__brand-mark" aria-hidden="true">
          <svg viewBox="0 0 40 32" role="presentation"><path d="M3 5h18c9 0 16 5 16 11S30 27 21 27H3l9-7h9c4 0 7-2 7-4s-3-4-7-4h-9L3 5Z" fill="currentColor"/><path d="M2 13h11l-7 6H0l2-6Z" fill="#42d8ff"/><path d="M8 26h12l-5 4H3l5-4Z" fill="#247bff"/></svg>
        </span>
        <div className="pair-detail__brand">
          <p className="pair-detail__eyebrow">DEZZTA CHART</p>
          <h2>Premium Analysis Terminal</h2>
          <p className="pair-detail__pair">{pairLabel ?? 'No active pair selected'} · READ-ONLY ANALYSIS</p>
        </div>
        <span className="pair-detail__state"><i/> VERIFIED DATA GATES</span>
      </header>

      <nav className="pair-detail__tabs" aria-label="Analysis sections">
        <button type="button" className={tab === 'analysis' ? 'is-active' : ''} aria-pressed={tab === 'analysis'} onClick={() => { setTab('analysis'); setSelectedModule(null); }}><Activity size={14}/> Analytics</button>
        <button type="button" className={tab === 'tools' ? 'is-active' : ''} aria-pressed={tab === 'tools'} onClick={() => { setTab('tools'); setSelectedModule(null); }}><Wrench size={14}/> Tools</button>
        <button type="button" className={tab === 'studies' ? 'is-active' : ''} aria-pressed={tab === 'studies'} onClick={() => { setTab('studies'); setSelectedModule(null); }}><BookOpen size={14}/> Indicators</button>
        <button type="button" className={tab === 'more' ? 'is-active' : ''} aria-pressed={tab === 'more'} onClick={() => { setTab('more'); setSelectedModule(null); }}><Layers size={14}/> Layout</button>
      </nav>

      {!pairLabel && <div className="pair-detail__empty">
        <div className="pair-detail__empty-mark"><RadioTower size={24}/></div>
        <strong>Select a pair to inspect its market structure</strong>
        <p>Choose an instrument in Watchlist or open a Spot pair from Markets. No prices or liquidity values are fabricated.</p>
        <button type="button" onClick={onOpenWatchlist}>Open Watchlist <ArrowUpRight size={14}/></button>
      </div>}
      {spotInstrument && <SpotCandleSnapshot instrument={spotInstrument}/>}

      <div className="pair-detail__section-heading">
        <div><small>MARKET INTELLIGENCE MODULES</small><strong>{tab === 'analysis' ? 'Analytics' : tab === 'tools' ? 'Professional Tools' : tab === 'studies' ? 'Indicators' : 'All Modules'}</strong></div>
        <span>EVENT DATA REQUIRED</span>
      </div>
      <div className={`pair-detail__feature-grid ${tab === "analysis" ? "pair-detail__feature-grid--shortcuts" : ""}`}>
        {displayedModules.map(({ title, detail, icon: Icon }) => (
          <button type="button" className={`pair-detail__feature ${selectedModule === title ? 'is-selected' : ''}`} key={title}
            aria-expanded={selectedModule === title} onClick={() => setSelectedModule(current => current === title ? null : title)}>
            <span className="pair-detail__feature-icon"><Icon size={21}/></span>
            <strong>{title}</strong>
            <small>{detail}</small>
            <span className="pair-detail__feature-status">SOURCE PENDING <ChevronRight size={12}/></span>
          </button>
        ))}
      </div>
      {selectedModule && <article className="pair-detail__module-detail" aria-live="polite">
        <div><CircleHelp size={16}/><strong>{selectedModule}</strong></div>
        <p>{modules.find(module => module.title === selectedModule)?.detail}. This module remains unavailable until its required authenticated event source is connected and verified. No simulated readings are displayed.</p>
        <span>STATUS · WAITING FOR VERIFIED PROVIDER EVENTS</span>
      </article>}

      <div className="pair-detail__metric-grid">
        <article className="pair-detail__metric-card pair-detail__metric-card--scanner">
          <header><Activity size={15}/><strong>Scanner Pair</strong><span>WAITING</span></header>
          <div className="pair-detail__empty-flow"><span>Pair ranking and movers unavailable</span></div>
          <small>Verified multi-pair quote and trade feed required</small>
        </article>
        <article className="pair-detail__metric-card pair-detail__metric-card--depth">
          <header><Layers size={15}/><strong>Market Depth</strong><span>OFFLINE</span></header>
          <div className="pair-detail__empty-ladder"><span>Bid queue unavailable</span><span>Ask queue unavailable</span></div>
          <small>Authenticated depth stream required</small>
        </article>
        <article className="pair-detail__metric-card">
          <header><Gauge size={15}/><strong>Order Flow</strong><span>OFFLINE</span></header>
          <div className="pair-detail__empty-flow"><span>Executed bid/ask volume unavailable</span></div>
          <small>Trade-level event stream required</small>
        </article>
        <article className="pair-detail__metric-card">
          <header><Activity size={15}/><strong>CVD Analysis</strong><span>OFFLINE</span></header>
          <div className="pair-detail__empty-flow"><span>No verified aggressor-side trades</span></div>
          <small>Trade classification source required</small>
        </article>
        <article className="pair-detail__metric-card">
          <header><ShieldCheck size={15}/><strong>Feed Integrity</strong><span>WAITING</span></header>
          <div className="pair-detail__empty-flow"><span>Latency and sequence metrics unavailable</span></div>
          <small>Provider integrity telemetry required</small>
        </article>
        <article className="pair-detail__metric-card">
          <header><Droplets size={15}/><strong>Liquidity Profile</strong><span>OFFLINE</span></header>
          <div className="pair-detail__empty-flow"><span>Liquidity distribution unavailable</span></div>
          <small>Verified market-depth history required</small>
        </article>
        <article className="pair-detail__metric-card">
          <header><Waves size={15}/><strong>Spread Trend</strong><span>OFFLINE</span></header>
          <div className="pair-detail__empty-flow"><span>Spread history unavailable</span></div>
          <small>Timestamped bid/ask quote stream required</small>
        </article>
      </div>
      <article className="pair-detail__replay" aria-label="Market Replay">
        <header><div><PlayCircle size={16}/><strong>Market Replay</strong></div><span>WAITING FOR EVENTS</span></header>
        <p>Replay is locked until a verified, timestamped trade and depth event history is available.</p>
        <div className="pair-detail__replay-track" role="status">NO VERIFIED EVENT TIMELINE</div>
        <footer>
          <button type="button" disabled aria-label="Previous replay event">Previous</button>
          <button type="button" disabled aria-label="Play market replay">Play</button>
          <button type="button" disabled aria-label="Next replay event">Next</button>
          <small>NO EVENT LOG</small>
        </footer>
      </article>
      <article className="pair-detail__insight" aria-label="DEZZTA Insight">
        <header><span className="pair-detail__insight-mark"><Activity size={15}/></span><div><small>DEZZTA INTELLIGENCE</small><strong>DEZZTA Insight</strong></div><span className="pair-detail__insight-state">AWAITING EVENTS</span></header>
        <p>Market interpretation is intentionally withheld until verified trade and depth events are available for {pairLabel ?? 'the selected instrument'}.</p>
        {insightExpanded && <div className="pair-detail__insight-detail">
          <span><b>Available now:</b> provider-backed candle snapshot, when received.</span>
          <span><b>Not yet available:</b> aggressor-side flow, bid/ask depth, absorption and liquidity migration.</span>
          <span><b>Integrity rule:</b> no synthetic values are used to fill missing observations.</span>
        </div>}
        <button type="button" aria-expanded={insightExpanded} onClick={() => setInsightExpanded(value => !value)}>{insightExpanded ? 'Hide evidence details' : 'View evidence details'} <ChevronDown size={13}/></button>
      </article>
      <p className="pair-detail__footnote">Candle updates are reflected from the selected pair's provider-backed series. Depth, liquidity, absorption, CVD and trade-flow metrics remain unavailable until their own verified event streams are connected. Navigation does not activate a market feed.</p>
    </section>
  );
};

export default MarketDetailPanel;
