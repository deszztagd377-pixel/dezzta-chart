import React from 'react';
import type { Timeframe } from '../types';
import './TimeframeSelector.css';

interface TimeframeSelectorProps {
  selected: Timeframe;
  onSelect: (timeframe: Timeframe) => void;
  allowSecondTimeframes?: boolean;
  verifiedTimeframes?: readonly Timeframe[];
}

const timeframes: Timeframe[] = [
  '1s', '5s', '15s', '30s', '45s',
  '1m', '3m', '5m', '15m', '30m', '45m',
  '1h', '2h', '4h',
  '1d', '1w', '1M', '3M',
];

const TimeframeSelector: React.FC<TimeframeSelectorProps> = ({
  selected,
  onSelect,
  allowSecondTimeframes = false,
  verifiedTimeframes = [],
}) => {
  const demoFallbackEnabled = import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEMO_MARKET_DATA === 'true';
  const verified = new Set<Timeframe>(verifiedTimeframes);
  const developmentSample = demoFallbackEnabled ? new Set<Timeframe>(['1d']) : new Set<Timeframe>();
  const getLabel = (timeframe: Timeframe) => {
    if (timeframe.endsWith('d')) return timeframe.replace('d', 'D');
    if (timeframe.endsWith('w')) return timeframe.replace('w', 'W');
    return timeframe;
  };
  const verifiedLabels = timeframes.filter(timeframe =>
    verified.has(timeframe) && (!timeframe.endsWith('s') || allowSecondTimeframes),
  );

  return (
    <div className="timeframe-selector-wrap">
      <div
        className="timeframe-selector"
        role="group"
        aria-label="Chart interval"
        aria-describedby="timeframe-data-note"
      >
        {timeframes.map((timeframe) => {
          const isSecondTimeframe = timeframe.endsWith('s');
          const isVerifiedLive = verified.has(timeframe) &&
            (!isSecondTimeframe || allowSecondTimeframes);
          const isDevelopmentSample = developmentSample.has(timeframe);
          const isAvailable = isVerifiedLive || isDevelopmentSample;
          const isSelected = selected === timeframe;

          return (
            <button
              key={timeframe}
              type="button"
              className={`timeframe-button ${isSelected ? 'active' : ''} ${!isAvailable ? 'unavailable' : ''}`}
              onClick={() => {
                if (isAvailable) onSelect(timeframe);
              }}
              disabled={!isAvailable}
              aria-pressed={isSelected}
              title={
                isVerifiedLive
                  ? 'Available from a verified live data provider'
                  : isDevelopmentSample
                    ? 'Development-only sample interval; never used as production market data'
                    : 'Unavailable: a verified provider source for this interval is not connected'
              }
            >
              {getLabel(timeframe)}
            </button>
          );
        })}
      </div>
      <p className="timeframe-data-note" id="timeframe-data-note">
        {verifiedLabels.length
          ? `VERIFIED LIVE INTERVALS: ${verifiedLabels.map(getLabel).join(', ')} · Other intervals remain disabled until their provider is verified.`
          : demoFallbackEnabled
            ? 'DEVELOPMENT SAMPLE: DAILY ONLY · Sample candles are not production market data.'
            : 'NO VERIFIED LIVE INTERVALS · All intervals remain disabled until a matching provider source is verified.'}
        {allowSecondTimeframes
          ? ' Second-based intervals still require an explicit verified live source.'
          : ' Second-based intervals are disabled by preference.'}
      </p>
    </div>
  );
};

export default TimeframeSelector;
