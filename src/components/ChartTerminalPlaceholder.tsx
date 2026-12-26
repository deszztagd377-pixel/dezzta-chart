import React, { useState } from 'react';
import { Activity, BarChart3, CalendarDays, ChevronDown, Clock3, Crosshair, Maximize2, MoveUpRight, Star, Waves, Zap } from 'lucide-react';
import './ChartTerminalPlaceholder.css';

type TimeframeGroup = 'seconds' | 'minutes' | 'hours' | 'days';

const intervals: Record<TimeframeGroup, string[]> = {
  seconds: ['1s', '2s', '3s', '5s', '10s', '15s', '30s', '45s'],
  minutes: ['1m', '3m', '5m', '15m', '30m'],
  hours: ['1h', '2h', '4h', '8h', '12h'],
  days: ['1D', '3D', '1W', '1M'],
};

const ChartTerminalPlaceholder: React.FC = () => {
  const [group, setGroup] = useState<TimeframeGroup>('seconds');
  const [interval, setInterval] = useState('5s');
  const [tool, setTool] = useState<'cursor' | 'measure' | 'levels' | 'layout'>('cursor');

  return (
    <section className="chart-terminal" aria-label="DEZZTA Spot chart terminal">
      <div className="chart-terminal__preset-row">
        <button type="button" className="chart-terminal__preset is-active"><Clock3 size={14}/> Timeframe</button>
        <button type="button" className="chart-terminal__preset"><Star size={14}/> Preset</button>
        <button type="button" className="chart-terminal__more">More <ChevronDown size={12}/></button>
      </div>
      <div className="chart-terminal__timeframe-groups" role="group" aria-label="Timeframe category">
        {(['seconds', 'minutes', 'hours', 'days'] as TimeframeGroup[]).map((item) => (
          <button key={item} type="button" className={group === item ? 'is-active' : ''} aria-pressed={group === item}
            onClick={() => { setGroup(item); setInterval(intervals[item][0]); }}>
            {item === 'seconds' ? <Zap size={17}/> : item === 'minutes' ? <BarChart3 size={17}/> : item === 'hours' ? <Clock3 size={17}/> : <CalendarDays size={17}/>}
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </div>
      <div className="chart-terminal__intervals" role="group" aria-label="Chart interval">
        {intervals[group].map((item) => <button type="button" key={item} className={interval === item ? 'is-active' : ''}
          aria-pressed={interval === item} onClick={() => setInterval(item)}>{item}</button>)}
      </div>
      <div className="chart-terminal__market-strip">
        <div className="chart-terminal__coin">₿</div>
        <div className="chart-terminal__pair"><strong>BTC/USDT</strong><small>BINANCE SPOT · REFERENCE ONLY</small><div className="chart-terminal__pair-values"><b>—</b><em>—</em></div></div>
        <div><small>24H VOL</small><strong>—</strong></div>
        <div><small>SPREAD</small><strong>—</strong></div>
        <div><small>HIGH</small><strong>—</strong></div>
        <div><small>LOW</small><strong>—</strong></div>
      </div>
      <div className="chart-terminal__toolbar" role="group" aria-label="Chart tools">
        <button type="button" aria-pressed={tool === 'cursor'} className={tool === 'cursor' ? 'is-active' : ''} onClick={() => setTool('cursor')} aria-label="Cursor"><Crosshair size={17}/></button>
        <button type="button" aria-pressed={tool === 'measure'} className={tool === 'measure' ? 'is-active' : ''} onClick={() => setTool('measure')} aria-label="Measure"><MoveUpRight size={17}/></button>
        <button type="button" aria-pressed={tool === 'levels'} className={tool === 'levels' ? 'is-active' : ''} onClick={() => setTool('levels')} aria-label="Price levels"><Waves size={17}/></button>
        <button type="button" aria-pressed={tool === 'layout'} className={tool === 'layout' ? 'is-active' : ''} onClick={() => setTool('layout')} aria-label="Chart layout"><Activity size={17}/></button>
        <span/>
        <button type="button" className="chart-terminal__depth" disabled><Activity size={15}/> Depth</button>
        <button type="button" aria-label="Expand chart"><Maximize2 size={17}/></button>
      </div>
      <div className="chart-terminal__plot">
        <div className="chart-terminal__plot-grid"/>
        <div className="chart-terminal__empty"><strong>NO VERIFIED MARKET DATA</strong><span>Authenticated Binance Spot feed is OFF.</span><small>Enable the feed from Markets after provider approval.</small></div>
        <div className="chart-terminal__price-axis"><span>—</span><span>—</span><span>—</span><span>—</span><span>—</span></div>
        <div className="chart-terminal__volume"><span>VOLUME · NO VERIFIED EVENTS</span></div>
      </div>
      <div className="chart-terminal__insights">
        <article><span>◈</span><strong>Liquidity DNA</strong><small>WAITING</small></article>
        <article><span>∿</span><strong>CVD</strong><small>WAITING</small></article>
        <article><span>◇</span><strong>Absorption</strong><small>NO EVENTS</small></article>
        <article><span>♨</span><strong>Volatility</strong><small>NO EVENTS</small></article>
        <article><span>✓</span><strong>Feed Integrity</strong><small>FEED OFF</small></article>
      </div>
    </section>
  );
};

export default ChartTerminalPlaceholder;
