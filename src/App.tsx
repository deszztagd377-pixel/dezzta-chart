import React, { useEffect, useState } from 'react';
import { useAuth } from './auth/AuthProvider';
import { installMarketFeedLifecycleShutdown } from './services/marketFeedLifecycle';
import Header from './components/Header';
import BottomNav, { type NavItem } from './components/BottomNav';
import CandlestickChart from './components/CandlestickChart';
import BiquoteQuotePanel from './components/BiquoteQuotePanel';
import SpotMarketDataPanel from './components/SpotMarketDataPanel';
import CtraderMarketDataPanel from './components/CtraderMarketDataPanel';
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
import { fetchBinanceSpotPublicCatalog } from './services/binanceSpotBookTicker';
import { getSpotCatalogBootstrapNotice } from './services/spotCatalogBootstrapNotice';
import {
  assertSpotCatalogReadback,
  fetchSpotInstruments,
  selectPreferredSpotInstrument,
  syncSpotCatalog,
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
const PUBLIC_HTTP_API_BASE_URL = 'https://dezzta-chart-http-ingress.deszztagd377.workers.dev';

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

  const [marketFeedShutdownWarning, setMarketFeedShutdownWarning] = useState<string | null>(null);
  const [catalogBootstrapWarning, setCatalogBootstrapWarning] = useState<string | null>(null);

  const httpApiBaseUrl = import.meta.env.VITE_HTTP_API_BASE_URL?.trim() || PUBLIC_HTTP_API_BASE_URL;
  const marketDataApiBaseUrl = import.meta.env.VITE_MARKET_DATA_API_BASE_URL?.trim() || PUBLIC_WSS_API_BASE_URL;
  const biquoteApiBaseUrl = import.meta.env.VITE_BIQUOTE_API_BASE_URL?.trim() || PUBLIC_WSS_API_BASE_URL;

  // The Chart destination opens on the verified Spot instrument when the
  // authenticated catalogue is available. Selecting metadata never enables
  // a stream; the user must still turn the feed on explicitly from Markets.
  useEffect(() => {
    setCatalogBootstrapWarning(null);
    if (!user || !httpApiBaseUrl.trim()) return;
    const controller = new AbortController();
    let active = true;
    void getIdToken()
      .then(async (idToken) => {
        let instruments = await fetchSpotInstruments({
          baseUrl: httpApiBaseUrl,
          idToken,
          signal: controller.signal,
        });
        // Bootstrap the real public Binance catalogue on authenticated app
        // startup, not only after the user navigates to Markets. This is
        // metadata sync only: it never changes the persisted feed-OFF state.
        if (!instruments.length) {
          const catalogSnapshot = await fetchBinanceSpotPublicCatalog({
            signal: controller.signal,
          });
          const syncResult = await syncSpotCatalog({
            baseUrl: httpApiBaseUrl,
            idToken,
            catalogSnapshot,
            signal: controller.signal,
          });
          instruments = await fetchSpotInstruments({
            baseUrl: httpApiBaseUrl,
            idToken,
            signal: controller.signal,
          });
          assertSpotCatalogReadback(syncResult, instruments);
        }
        return instruments;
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
  }, [getIdToken, httpApiBaseUrl, user]);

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
          failed.length ? `Global OFF belum terkonfirmasi: ${failed.join(', ')}.` : null,
        );
      },
      onShutdownError: () => {
        setMarketFeedShutdownWarning('Permintaan global OFF gagal dikonfirmasi. Periksa status server sebelum mengaktifkan feed kembali.');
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
              <BiquoteQuotePanel
                apiBaseUrl={biquoteApiBaseUrl}
                isActive={isMarketsActive && canBiquoteStream(true, Boolean(selectedSpotChart), selectedContractEnabled)}
              />
              <SpotMarketDataPanel
                httpApiBaseUrl={httpApiBaseUrl}
                marketDataApiBaseUrl={marketDataApiBaseUrl}
                isActive={isMarketsActive}
                chartInstrumentId={selectedSpotChart?.canonicalInstrumentId ?? null}
                onOpenChart={(instrument) => {
                  setSelectedSpotChart(instrument);
                  setActiveItem('chart');
                }}
              />
              <CtraderMarketDataPanel
                apiBaseUrl={httpApiBaseUrl}
                marketDataApiBaseUrl={marketDataApiBaseUrl}
                isActive={isMarketsActive}
              />
            </div>
          </section>
        )}

        {isPairDetailActive && (
          <section className="content-panel is-active" aria-label="Market Detail in This Pair">
            <MarketDetailPanel
              pairLabel={selectedSpotChart?.rawSymbol ?? selectedContract?.raw_symbol ?? null}
              spotInstrument={selectedSpotChart}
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
