import React from 'react';
import { Activity, ArrowUpRight, Droplets, Gauge, Layers, RadioTower, ShieldCheck, Waves } from 'lucide-react';
import './MarketDetailPanel.css';
interface Props { pairLabel:string|null; onOpenWatchlist:()=>void; }
const modules=[
 {title:'Market Depth',detail:'Bid/ask ladder and depth distribution',icon:Layers},
 {title:'Liquidity DNA',detail:'Liquidity thickness, stability and spread profile',icon:Droplets},
 {title:'Absorption Observatory',detail:'Aggressive flow versus observed price response',icon:Waves},
 {title:'Market Pressure',detail:'Order-book imbalance and trade-flow context',icon:Gauge},
 {title:'Microstructure Pulse',detail:'Trades/sec, volume/sec and update cadence',icon:Activity},
 {title:'Feed Integrity',detail:'Latency, sequence continuity and freshness',icon:ShieldCheck},
];
const MarketDetailPanel:React.FC<Props>=({pairLabel,onOpenWatchlist})=>(
 <section className="pair-detail" aria-label="Market Detail in This Pair">
  <header className="pair-detail__header"><div>
   <p className="pair-detail__eyebrow">DEZZTA · PAIR INTELLIGENCE</p><h2>Market Detail in This Pair</h2>
   <p className="pair-detail__pair">{pairLabel??'No active pair selected'}</p>
  </div><span className="pair-detail__state"><i/> Awaiting verified snapshot</span></header>
  {!pairLabel&&<div className="pair-detail__empty">
   <div className="pair-detail__empty-mark"><RadioTower size={24}/></div>
   <strong>Select a pair to inspect its market structure</strong>
   <p>Choose an instrument in Watchlist or open a Spot pair from Markets. No prices or liquidity values are fabricated.</p>
   <button type="button" onClick={onOpenWatchlist}>Open Watchlist <ArrowUpRight size={14}/></button>
  </div>}
  <div className="pair-detail__grid">{modules.map(({title,detail,icon:Icon})=>(
   <article className="pair-detail__card" key={title}><div className="pair-detail__card-icon"><Icon size={18}/></div>
    <div className="pair-detail__card-copy"><strong>{title}</strong><span>{detail}</span>
     <small>{pairLabel?'No verified snapshot available':'Waiting for pair selection'}</small>
    </div>
   </article>
  ))}</div>
  <p className="pair-detail__footnote">Metrics remain unavailable until the selected pair has a verified provider snapshot. Navigation does not activate any market feed.</p>
 </section>
);
export default MarketDetailPanel;
