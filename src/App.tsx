import React, { useEffect, useState } from 'react';
import Header from './components/Header';
import BottomNav, { type NavItem } from './components/BottomNav';
import CandlestickChart from './components/CandlestickChart';
import BiquoteQuotePanel from './components/BiquoteQuotePanel';
import SpotMarketDataPanel from './components/SpotMarketDataPanel';
import { canBiquoteStream } from './services/marketStreamEligibility';
import SpotCandlestickChart from './components/SpotCandlestickChart';
import InstrumentCatalogPanel from './components/InstrumentCatalogPanel';
import SettingsPanel from './components/SettingsPanel';
import TimeframeSelector from './components/TimeframeSelector';
import type { Timeframe } from './types';
import type { FuturesContractDto } from './types/instrumentCatalogApi';
import type { SpotInstrument } from './services/spotMarketDataClient';
import {
  readBooleanPreference,
  writeBooleanPreference,
  SHOW_GRID_STORAGE_KEY,
  SECOND_TIMEFRAMES_ENABLED_STORAGE_KEY,
} from './utils/preferences';
import './App.css';

const PUBLIC_WSS_API_BASE_URL = 'https://dezzta-chart-public-wss.deszztagd377.workers.dev';

const App: React.FC = () => {
  const [timeframe, setTimeframe] = useState<Timeframe>('1d');
  const [activeItem, setActiveItem] = useState<NavItem>('chart');
  const [showGrid, setShowGrid] = useState<boolean>(() =>
    readBooleanPreference(() => window.localStorage, SHOW_GRID_STORAGE_KEY, true),
  );
  // Opt-in only; no second interval is selectable until its live source is verified.
  const [secondTimeframesEnabled, setSecondTimeframesEnabled] = useState<boolean>(() =>
    readBooleanPreference(() => window.localStorage, SECOND_TIMEFRAMES_ENABLED_STORAGE_KEY, false),
  );
  const [selectedContract, setSelectedContract] = useState<FuturesContractDto | null>(null);
  // Selecting a pair never starts market-data traffic; explicit pair ON is required.
  const [selectedContractEnabled, setSelectedContractEnabled] = useState(false);
  const [selectedSpotChart, setSelectedSpotChart] = useState<SpotInstrument | null>(null);

  // Both protocols are exposed by the same audited public ingress, while their
  // API contracts remain independently configurable for future endpoint changes.
  // Build-time values override the stable workers.dev fallback when supplied.
  const marketDataApiBaseUrl =
    import.meta.env.VITE_MARKET_DATA_API_BASE_URL?.trim() || PUBLIC_WSS_API_BASE_URL;
  const biquoteApiBaseUrl =
    import.meta.env.VITE_BIQUOTE_API_BASE_URL?.trim() || PUBLIC_WSS_API_BASE_URL;

  useEffect(() => {
    writeBooleanPreference(() => window.localStorage, SHOW_GRID_STORAGE_KEY, showGrid);
  }, [showGrid]);

  useEffect(() => {
    writeBooleanPreference(
      () => window.localStorage,
      SECOND_TIMEFRAMES_ENABLED_STORAGE_KEY,
      secondTimeframesEnabled,
    );
  }, [secondTimeframesEnabled]);

  const isChartActive = activeItem === 'chart';

  return (
    <div className="app-container">
      <Header />

      <div
        className={`timeframe-selector-slot ${isChartActive && !selectedSpotChart ? '' : 'is-hidden'}`}
        aria-hidden={!isChartActive || Boolean(selectedSpotChart)}
      >
        <TimeframeSelector
          selected={timeframe}
          onSelect={setTimeframe}
          allowSecondTimeframes={secondTimeframesEnabled}
        />
      </div>

      <main className="main-content">
        <section
          className={`content-panel ${isChartActive ? 'is-active' : 'is-inactive'}`}
          aria-hidden={!isChartActive}
        >
          <div className="chart-workspace">
            {selectedSpotChart ? (
              <SpotCandlestickChart
                instrument={selectedSpotChart}
                onBackToFutures={() => setSelectedSpotChart(null)}
              />
            ) : (
              <CandlestickChart
                isActive={isChartActive}
                timeframe={timeframe}
                showGrid={showGrid}
                selectedContract={selectedContract}
                pairEnabled={selectedContractEnabled}
                secondTimeframesEnabled={secondTimeframesEnabled}
                marketDataApiBaseUrl={marketDataApiBaseUrl}
              />
            )}
            <BiquoteQuotePanel
              apiBaseUrl={biquoteApiBaseUrl}
              isActive={canBiquoteStream(isChartActive, Boolean(selectedSpotChart), selectedContractEnabled)}
            />
            <SpotMarketDataPanel
              apiBaseUrl={marketDataApiBaseUrl}
              isActive={isChartActive}
              chartInstrumentId={selectedSpotChart?.canonicalInstrumentId ?? null}
              onOpenChart={setSelectedSpotChart}
            />
          </div>
        </section>

        {activeItem === 'watchlist' && (
          <section className="content-panel is-active">
            <InstrumentCatalogPanel
              apiBaseUrl={marketDataApiBaseUrl}
              selectedContract={selectedContract}
              marketDataEnabled={selectedContractEnabled}
              onMarketDataEnabledChange={setSelectedContractEnabled}
              onSelectContract={(contract) => {
                setSelectedContract(contract);
                setSelectedContractEnabled(false);
              }}
              onClearSelection={() => {
                setSelectedContract(null);
                setSelectedContractEnabled(false);
              }}
            />
          </section>
        )}

        {activeItem === 'settings' && (
          <section className="content-panel is-active">
            <SettingsPanel
              showGrid={showGrid}
              onShowGridChange={setShowGrid}
              secondTimeframesEnabled={secondTimeframesEnabled}
              onSecondTimeframesEnabledChange={(enabled) => {
                setSecondTimeframesEnabled(enabled);
                if (!enabled && timeframe.endsWith('s')) setTimeframe('1d');
              }}
              onReset={() => {
                setShowGrid(true);
                setSecondTimeframesEnabled(false);
                setTimeframe('1d');
              }}
              apiBaseUrl={marketDataApiBaseUrl}
            />
          </section>
        )}
      </main>

      <BottomNav activeItem={activeItem} onSelect={setActiveItem} />
    </div>
  );
};

export default App;
