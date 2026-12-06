import React, { useEffect, useState } from 'react';
import Header from './components/Header';
import BottomNav, { type NavItem } from './components/BottomNav';
import CandlestickChart from './components/CandlestickChart';
import InstrumentCatalogPanel from './components/InstrumentCatalogPanel';
import SettingsPanel from './components/SettingsPanel';
import TimeframeSelector from './components/TimeframeSelector';
import type { Timeframe } from './types';
import type { FuturesContractDto } from './types/instrumentCatalogApi';
import {
  readBooleanPreference,
  writeBooleanPreference,
  SHOW_GRID_STORAGE_KEY,
  WEBSOCKET_SERVER_ENABLED_STORAGE_KEY,
  SECONDS_TIMEFRAME_ENABLED_STORAGE_KEY,
} from './utils/preferences';
import './App.css';

const App: React.FC = () => {
  const [timeframe, setTimeframe] = useState<Timeframe>('1d');
  const [activeItem, setActiveItem] = useState<NavItem>('chart');
  const [showGrid, setShowGrid] = useState<boolean>(() =>
    readBooleanPreference(() => window.localStorage, SHOW_GRID_STORAGE_KEY, true),
  );
  // Both network-expanding controls are opt-in and default OFF.
  const [webSocketServerEnabled, setWebSocketServerEnabled] = useState<boolean>(() =>
    readBooleanPreference(() => window.localStorage, WEBSOCKET_SERVER_ENABLED_STORAGE_KEY, false),
  );
  const [secondsTimeframeEnabled, setSecondsTimeframeEnabled] = useState<boolean>(() =>
    readBooleanPreference(() => window.localStorage, SECONDS_TIMEFRAME_ENABLED_STORAGE_KEY, false),
  );
  const [selectedContract, setSelectedContract] = useState<FuturesContractDto | null>(null);
  const marketDataApiBaseUrl = import.meta.env.VITE_MARKET_DATA_API_BASE_URL ?? '';

  useEffect(() => {
    writeBooleanPreference(() => window.localStorage, SHOW_GRID_STORAGE_KEY, showGrid);
  }, [showGrid]);

  useEffect(() => {
    writeBooleanPreference(
      () => window.localStorage,
      WEBSOCKET_SERVER_ENABLED_STORAGE_KEY,
      webSocketServerEnabled,
    );
  }, [webSocketServerEnabled]);

  useEffect(() => {
    writeBooleanPreference(
      () => window.localStorage,
      SECONDS_TIMEFRAME_ENABLED_STORAGE_KEY,
      secondsTimeframeEnabled,
    );
  }, [secondsTimeframeEnabled]);

  useEffect(() => {
    if (!secondsTimeframeEnabled && timeframe.endsWith('s')) setTimeframe('1d');
  }, [secondsTimeframeEnabled, timeframe]);

  const isChartActive = activeItem === 'chart';

  return (
    <div className="app-container">
      <Header />

      <div
        className={`timeframe-selector-slot ${isChartActive ? '' : 'is-hidden'}`}
        aria-hidden={!isChartActive}
      >
        <TimeframeSelector
          selected={timeframe}
          onSelect={setTimeframe}
          secondsEnabled={secondsTimeframeEnabled}
        />
      </div>

      <main className="main-content">
        <section
          className={`content-panel ${isChartActive ? 'is-active' : 'is-inactive'}`}
          aria-hidden={!isChartActive}
        >
          <CandlestickChart
            timeframe={timeframe}
            showGrid={showGrid}
            webSocketServerEnabled={webSocketServerEnabled}
            selectedContract={selectedContract}
            marketDataApiBaseUrl={marketDataApiBaseUrl}
          />
        </section>

        {activeItem === 'watchlist' && (
          <section className="content-panel is-active">
            <InstrumentCatalogPanel
              apiBaseUrl={marketDataApiBaseUrl}
              selectedContract={selectedContract}
              onSelectContract={setSelectedContract}
              onClearSelection={() => setSelectedContract(null)}
            />
          </section>
        )}

        {activeItem === 'settings' && (
          <section className="content-panel is-active">
            <SettingsPanel
              showGrid={showGrid}
              onShowGridChange={setShowGrid}
              webSocketServerEnabled={webSocketServerEnabled}
              onWebSocketServerEnabledChange={setWebSocketServerEnabled}
              secondsTimeframeEnabled={secondsTimeframeEnabled}
              onSecondsTimeframeEnabledChange={setSecondsTimeframeEnabled}
              onReset={() => {
                setShowGrid(true);
                setWebSocketServerEnabled(false);
                setSecondsTimeframeEnabled(false);
              }}
            />
          </section>
        )}
      </main>

      <BottomNav activeItem={activeItem} onSelect={setActiveItem} />
    </div>
  );
};

export default App;
