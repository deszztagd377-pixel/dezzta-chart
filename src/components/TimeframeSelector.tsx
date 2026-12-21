import React from 'react';
import type { Timeframe } from '../types';
import './TimeframeSelector.css';

interface TimeframeSelectorProps { selected: Timeframe; onSelect: (timeframe: Timeframe) => void; }
const timeframes: Timeframe[] = ['1m','3m','5m','15m','30m','1h','2h','4h','1d','1w','1M'];
const TimeframeSelector: React.FC<TimeframeSelectorProps> = ({ selected, onSelect }) => (
  <div className="timeframe-selector" role="group" aria-label="Chart timeframe">
    {timeframes.map(timeframe => <button key={timeframe} type="button" className={`timeframe-button ${selected === timeframe ? 'active' : ''}`} onClick={() => onSelect(timeframe)} aria-pressed={selected === timeframe}>{timeframe}</button>)}
  </div>
);
export default TimeframeSelector;
