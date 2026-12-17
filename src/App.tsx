import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from './auth/AuthProvider';
import { disableSpotGlobalUpstream } from './services/spotUpstreamControl';
import { setCtraderServerEnabled } from './services/ctraderServerControl';
import Header from './components/Header';
import BottomNav, { type NavItem } from './components/BottomNav';
import CandlestickChart from './components/CandlestickChart';
import BiquoteQuotePanel from './components/BiquoteQuotePanel';
import SpotMarketDataPanel from './components/SpotMarketDataPanel';
import CtraderMarketDataPanel from './components/CtraderMarketDataPanel';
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
const PUBLIC_HTTP_API_BASE_URL = 'https://dezzta-chart-http-ingress.deszztagd377.workers.dev';

const App: React.FC = () => {
  const [timeframe, setTimeframe] = useState<Timeframe>('1d');
  const { user } = useAuth();
  const offTokenRef = useRef<string | null>(null);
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

  // REST/control requests and WebSocket transport use separate audited ingress hosts.
  // Build-time values override the stable workers.dev fallbacks when supplied.
  const httpApiBaseUrl =
    import.meta.env.VITE_HTTP_API_BASE_URL?.trim() || PUBLIC_HTTP_API_BASE_URL;
  const marketDataApiBaseUrl =
    import.meta.env.VITE_MARKET_DATA_API_BASE_URL?.trim() || PUBLIC_WSS_API_BASE_URL;
  const biquoteApiBaseUrl =
    import.meta.env.VITE_BIQUOTE_API_BASE_URL?.trim() || PUBLIC_WSS_API_BASE_URL;

  // Cache a fresh owner token while the app is active. pagehide/visibilitychange
  // must start the keepalive OFF request synchronously; waiting for an OAuth
  // refresh during teardown can lose the request when Android suspends WebView.
  // Reopening the app never re-enables the server automatically.
  useEffect(() => {
    if (!user || !httpApiBaseUrl.trim()) {
      offTokenRef.current = null;
      return;
    }
    let disposed = false;
    let offRequestSent = false;
    const refreshOffToken = async () => {
      try {
        const token = await user.getIdToken();
        if (!disposed) offTokenRef.current = token;
      } catch {
        if (!disposed) offTokenRef.current = null;
      }
    };
    void refreshOffToken();
    const tokenRefreshTimer = window.setInterval(() => {
      void refreshOffToken();
    }, 45 * 60 * 1000);
    const sendGlobalOff = () => {
      if (offRequestSent) return;
      offRequestSent = true;
      const cachedToken = offTokenRef.current;
      if (cachedToken) {
        void Promise.allSettled([
          disableSpotGlobalUpstream(httpApiBaseUrl, cachedToken, { keepalive: true }),
          setCtraderServerEnabled(httpApiBaseUrl, cachedToken, false, { keepalive: true }),
        ]);
        return;
      }
      // Best-effort fallback only when no token has been cached yet.
      void user.getIdToken()
        .then((idToken) => Promise.allSettled([
          disableSpotGlobalUpstream(httpApiBaseUrl, idToken, { keepalive: true }),
          setCtraderServerEnabled(httpApiBaseUrl, idToken, false, { keepalive: true }),
        ]))
        .catch(() => undefined);
    };
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') sendGlobalOff();
      else {
        offRequestSent = false;
        void refreshOffToken();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', sendGlobalOff);
    return () => {
      disposed = true;
      window.clearInterval(tokenRefreshTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', sendGlobalOff);
      offTokenRef.current = null;
    };
  }, [httpApiBaseUrl, user]);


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
                httpApiBaseUrl={httpApiBaseUrl}
              />
            )}
            <BiquoteQuotePanel
              apiBaseUrl={biquoteApiBaseUrl}
              isActive={canBiquoteStream(isChartActive, Boolean(selectedSpotChart), selectedContractEnabled)}
            />
            <SpotMarketDataPanel
              httpApiBaseUrl={httpApiBaseUrl}
              marketDataApiBaseUrl={marketDataApiBaseUrl}
              isActive={isChartActive}
              chartInstrumentId={selectedSpotChart?.canonicalInstrumentId ?? null}
              onOpenChart={setSelectedSpotChart}
            />
            <CtraderMarketDataPanel apiBaseUrl={httpApiBaseUrl} isActive={isChartActive} />
          </div>
        </section>

        {activeItem === 'watchlist' && (
          <section className="content-panel is-active">
            <InstrumentCatalogPanel
              apiBaseUrl={httpApiBaseUrl}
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
              apiBaseUrl={httpApiBaseUrl}
            />
          </section>
        )}
      </main>

      <BottomNav activeItem={activeItem} onSelect={setActiveItem} />
    </div>
  );
};

export default App;
