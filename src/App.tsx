import React, { useCallback, useEffect, useState } from 'react';
import { getHttpApiBaseUrl } from './services/httpApiBaseUrl';
import { useAuth } from './auth/AuthProvider';
import { installMarketFeedLifecycleShutdown } from './services/marketFeedLifecycle';
import Header from './components/Header';
import BottomNav, { type NavItem } from './components/BottomNav';
import CandlestickChart from './components/CandlestickChart';
import BiquoteQuotePanel from './components/BiquoteQuotePanel';
import type { BiquoteInstrument, BiquoteQuoteEvent } from './services/biquoteQuoteClient';
import SpotMarketDataPanel from './components/SpotMarketDataPanel';
import { canBiquoteStream } from './services/marketStreamEligibility';
import SpotCandlestickChart from './components/SpotCandlestickChart';
import ChartTerminalPlaceholder from './components/ChartTerminalPlaceholder';
import InstrumentCatalogPanel from './components/InstrumentCatalogPanel';
import ScannerPairPanel from './components/ScannerPairPanel';
import SettingsPanel from './components/SettingsPanel';
import MarketDetailPanel from './components/MarketDetailPanel';
import TimeframeSelector from './components/TimeframeSelector';
import type { Timeframe } from './types';
import type { FuturesContractDto } from './types/instrumentCatalogApi';
import { getSpotCatalogBootstrapNotice } from './services/spotCatalogBootstrapNotice';
import {
  fetchSpotInstruments,
  selectPreferredSpotInstrument,
  type SpotInstrument,
} from './services/spotMarketDataClient';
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
  const { user, getIdToken } = useAuth();
  const [activeItem, setActiveItem] = useState<NavItem>('chart');
  const [showGrid, setShowGrid] = useState<boolean>(() =>
    readBooleanPreference(() => window.localStorage, SHOW_GRID_STORAGE_KEY, true),
  );
  const [secondTimeframesEnabled, setSecondTimeframesEnabled] = useState<boolean>(() =>
    readBooleanPreference(() => window.localStorage, SECOND_TIMEFRAMES_ENABLED_STORAGE_KEY, false),
  );
  const [selectedContract, setSelectedContract] = useState<FuturesContractDto | null>(null);
  const [selectedContractEnabled, setSelectedContractEnabled] = useState(false);
  const [selectedSpotChart, setSelectedSpotChart] = useState<SpotInstrument | null>(null);
  const [selectedBiquoteInstrument, setSelectedBiquoteInstrument] = useState<BiquoteInstrument | null>(null);
  const [selectedBiquoteQuote, setSelectedBiquoteQuote] = useState<BiquoteQuoteEvent | null>(null);
  const handleBiquoteInstrumentChange = useCallback((instrument: BiquoteInstrument | null) => {
    setSelectedBiquoteInstrument(instrument);
    setSelectedBiquoteQuote(null);
  }, []);
  const handleBiquoteQuoteChange = useCallback((quote: BiquoteQuoteEvent | null) => {
    setSelectedBiquoteQuote(quote);
  }, []);

  const [marketFeedShutdownWarning, setMarketFeedShutdownWarning] = useState<string | null>(null);
  const [biquoteOffWarning, setBiquoteOffWarning] = useState<string | null>(null);
  const [catalogBootstrapWarning, setCatalogBootstrapWarning] = useState<string | null>(null);

  const httpApiBaseUrl = getHttpApiBaseUrl();
  const marketDataApiBaseUrl = import.meta.env.VITE_MARKET_DATA_API_BASE_URL?.trim() || PUBLIC_WSS_API_BASE_URL;
  const biquoteApiBaseUrl = import.meta.env.VITE_BIQUOTE_API_BASE_URL?.trim() || PUBLIC_WSS_API_BASE_URL;

  // Public instrument metadata is read-only and must not require an end-user
  // Firebase session. Provider activation and owner controls remain server-side.
  useEffect(() => {
    setCatalogBootstrapWarning(null);
    if (!httpApiBaseUrl.trim()) return;
    const controller = new AbortController();
    let active = true;
    void fetchSpotInstruments({
      baseUrl: httpApiBaseUrl,
      signal: controller.signal,
    })
      .then((instruments) => {
        if (!active || controller.signal.aborted) return;
        const preferred = selectPreferredSpotInstrument(instruments);
        if (preferred) setSelectedSpotChart((current) => current ?? preferred);
      })
      .catch((reason: unknown) => {
        if (!active || controller.signal.aborted) return;
        setCatalogBootstrapWarning(getSpotCatalogBootstrapNotice(reason));
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [httpApiBaseUrl]);

  useEffect(() => {
    if (!user || !httpApiBaseUrl.trim()) return;
    return installMarketFeedLifecycleShutdown({
      apiBaseUrl: httpApiBaseUrl,
      getIdToken: () => user.getIdToken(),
      onShutdownResult: (result) => {
        const failed = Object.entries(result)
          .filter(([, confirmed]) => confirmed !== true)
          .map(([provider]) => provider.replace('OffConfirmed', ''));
        setMarketFeedShutdownWarning(
          failed.length ? `Account OFF belum terkonfirmasi: ${failed.join(', ')}.` : null,
        );
      },
      onShutdownError: () => {
        setMarketFeedShutdownWarning('Permintaan Account OFF gagal dikonfirmasi. Periksa status feed akun sebelum mengaktifkan kembali.');
      },
    });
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
  const isMarketsActive = activeItem === 'markets';
  const isPairDetailActive = activeItem === 'pair-detail';

  return (
    <div className="app-container">
      {activeItem !== 'pair-detail' && <Header onOpenAnalysis={() => setActiveItem('pair-detail')} />}
      {catalogBootstrapWarning && (
        <p role="alert" className="market-feed-shutdown-warning">
          {catalogBootstrapWarning}
        </p>
      )}
      {marketFeedShutdownWarning && (
        <p role="alert" className="market-feed-shutdown-warning">{marketFeedShutdownWarning}</p>
      )}
      {biquoteOffWarning && (
        <p role="alert" className="market-feed-shutdown-warning">BIQUOTE: {biquoteOffWarning}</p>
      )}

      <div
        className={`timeframe-selector-slot ${isChartActive && !selectedSpotChart && selectedContract ? '' : 'is-hidden'}`}
        aria-hidden={!isChartActive || Boolean(selectedSpotChart) || !selectedContract}
      >
        <TimeframeSelector
          selected={timeframe}
          onSelect={setTimeframe}
          allowSecondTimeframes={secondTimeframesEnabled}
        />
      </div>

      <div hidden={!isMarketsActive} aria-hidden={!isMarketsActive}>
        <BiquoteQuotePanel
          apiBaseUrl={biquoteApiBaseUrl}
          isActive={(isMarketsActive || isPairDetailActive) && canBiquoteStream(true, Boolean(selectedSpotChart), selectedContractEnabled)}
          onInstrumentChange={handleBiquoteInstrumentChange}
          onQuoteChange={handleBiquoteQuoteChange}
          onAccountOffStatusChange={setBiquoteOffWarning}
        />
      </div>

      <main className="main-content">
        <section
          className={`content-panel ${isChartActive ? 'is-active' : 'is-inactive'}`}
          aria-label="Chart workspace"
          aria-hidden={!isChartActive}
        >
          <div className="chart-workspace">
            {selectedSpotChart ? (
              <SpotCandlestickChart
                instrument={selectedSpotChart}
                onBackToFutures={() => setSelectedSpotChart(null)}
              />
            ) : selectedContract ? (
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
            ) : (
              <ChartTerminalPlaceholder onOpenMarkets={() => setActiveItem('markets')} />
            )}
          </div>
        </section>

        {activeItem === 'watchlist' && (
          <section className="content-panel is-active" aria-label="Watchlist">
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

        {activeItem === 'markets' && (
          <section className="content-panel is-active" aria-label="Market data providers">
            <div className="markets-workspace">
              <div className="markets-workspace__intro">
                <p className="markets-workspace__eyebrow">PROVIDER CONTROL CENTER</p>
                <h2>Market Feeds</h2>
                <p>Kontrol sumber data dan status koneksi. Feed tetap OFF sampai diaktifkan secara eksplisit.</p>
              </div>
              <SpotMarketDataPanel
                httpApiBaseUrl={httpApiBaseUrl}
                marketDataApiBaseUrl={marketDataApiBaseUrl}
                isActive={isMarketsActive}
                chartInstrumentId={selectedSpotChart?.canonicalInstrumentId ?? null}
                onOpenChart={(instrument) => {
                  setSelectedSpotChart(instrument);
                  setActiveItem('chart');
                }}
              /></div>
          </section>
        )}

        {isPairDetailActive && (
          <section className="content-panel is-active" aria-label="Market Detail in This Pair">
            <MarketDetailPanel
              pairLabel={selectedBiquoteInstrument?.symbol ?? selectedSpotChart?.rawSymbol ?? selectedContract?.raw_symbol ?? null}
              spotInstrument={selectedSpotChart}
              biquoteInstrument={selectedBiquoteInstrument}
              biquoteQuote={selectedBiquoteQuote}
              onOpenWatchlist={() => setActiveItem('watchlist')}
              onBackToChart={() => setActiveItem('chart')}
            />
          </section>
        )}

        {activeItem === 'scanner' && (
          <section className="content-panel is-active" aria-label="Scanner Pair">
            <ScannerPairPanel apiBaseUrl={httpApiBaseUrl} marketDataApiBaseUrl={marketDataApiBaseUrl} isActive={activeItem === 'scanner'} />
          </section>
        )}

        {activeItem === 'settings' && (
          <section className="content-panel is-active" aria-label="Settings">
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
