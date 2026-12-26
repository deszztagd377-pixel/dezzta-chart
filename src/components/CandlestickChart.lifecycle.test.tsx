// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Timeframe } from '../types';
import type { FuturesContractDto } from '../types/instrumentCatalogApi';
import type { MarketSeriesIdentity } from '../services/marketDataStore';

const mocks = vi.hoisted(() => ({
  createChart: vi.fn(),
  acquireSupervisor: vi.fn(),
  getIdToken: vi.fn(async () => 'fresh-firebase-token'),
  user: { uid: 'lifecycle-test-user' },
}));

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ user: mocks.user, getIdToken: mocks.getIdToken }),
}));

vi.mock('lightweight-charts', () => ({
  createChart: mocks.createChart,
  CandlestickSeries: {},
}));

vi.mock('../services/ohlcvSeriesSupervisorRegistry', () => ({
  ohlcvSeriesSupervisorRegistry: { acquire: mocks.acquireSupervisor },
}));

// Keep the lifecycle test isolated from the Capacitor/jeep-sqlite custom element.
// Persistence is not under test here; the repository returns no cached series.
vi.mock('../services/sqliteOhlcvRepository', () => ({
  sqliteOhlcvRepository: { loadSeries: vi.fn(async () => null) },
}));

import CandlestickChart from './CandlestickChart';
import { marketDataSeriesStore } from '../services/marketDataSeriesStore';
import { getBucketIdentityForTimeframe } from '../utils/ohlcvBucketPolicy';

const selectedContract: FuturesContractDto = {
  root: 'ES',
  product_name: 'E-mini S&P 500',
  dataset: 'GLBX.MDP3',
  raw_symbol: 'ESH7',
  instrument_id: 12345,
  publisher_id: 1,
  instrument_class: 'F',
  expiration: '2027-03-19',
  currency: 'USD',
  min_price_increment: '0.25',
  definition_ts_event_ns: '1790000000000000000',
  provider: 'databento',
  series_type: 'contract',
  canonical_instrument_id: '11111111-1111-4111-8111-111111111111',
};
const marketDataIdentity = {
  dataset: selectedContract.dataset,
  publisherId: selectedContract.publisher_id,
  instrumentId: selectedContract.instrument_id,
  rawSymbol: selectedContract.raw_symbol,
  timeframe: '1m' as const,
  ...getBucketIdentityForTimeframe('1m'),
};


let container: HTMLDivElement;
let root: Root | null;
let stopHandles: ReturnType<typeof vi.fn>[];
let candleSeriesApi: {
  setData: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
};
let chartApi: {
  addSeries: ReturnType<typeof vi.fn>;
  timeScale: ReturnType<typeof vi.fn>;
  applyOptions: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
};

function setBrowserLifecycle(online: boolean, visibility: DocumentVisibilityState) {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: online,
  });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: visibility,
  });
}

function renderChart(
  contract: FuturesContractDto | null = selectedContract,
  timeframe: Timeframe = '1m',
  isActive = true,
  pairEnabled = true,
  secondTimeframesEnabled = true,
) {
  if (!root) throw new Error('React root is not initialized.');
  act(() => {
    root?.render(
      <CandlestickChart
        isActive={isActive}
        timeframe={timeframe}
        showGrid
        selectedContract={contract}
        pairEnabled={pairEnabled}
        secondTimeframesEnabled={secondTimeframesEnabled}
        marketDataApiBaseUrl="https://market-data.example.test"
      />,
    );
  });
}

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT = true;
  vi.resetAllMocks();
  vi.stubEnv('VITE_ENABLE_DEMO_MARKET_DATA', 'false');
  vi.stubGlobal('ResizeObserver', undefined as unknown as typeof ResizeObserver);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 800,
    height: 420,
    top: 0,
    left: 0,
    right: 800,
    bottom: 420,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
  setBrowserLifecycle(true, 'visible');
  stopHandles = [];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);

  candleSeriesApi = {
    setData: vi.fn(),
    update: vi.fn(),
  };
  chartApi = {
    addSeries: vi.fn(() => candleSeriesApi),
    timeScale: vi.fn(() => ({
      fitContent: vi.fn(),
      applyOptions: vi.fn(),
    })),
    applyOptions: vi.fn(),
    resize: vi.fn(),
    remove: vi.fn(),
  };
  mocks.createChart.mockReturnValue(chartApi);
  mocks.acquireSupervisor.mockImplementation((options: { identity: MarketSeriesIdentity }) => {
    const release = vi.fn();
    stopHandles.push(release);
    const snapshot = marketDataSeriesStore.peekSnapshot(options.identity);
    if (snapshot.source !== 'backend' || snapshot.bars.length === 0) {
      marketDataSeriesStore.reset(options.identity, 'loading', 'Connecting in lifecycle test.');
    }
    return { release, key: 'lifecycle-test', ownerId: 'panel-test', generation: stopHandles.length };
  });

});

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
    root = null;
  }
  container.remove();
  marketDataSeriesStore.reset(marketDataIdentity, 'unavailable', 'test cleanup');
  setBrowserLifecycle(true, 'visible');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
    .IS_REACT_ACT_ENVIRONMENT = false;
});

describe('CandlestickChart WebSocket browser lifecycle integration', () => {
  it('uses a loaded CME calendar release only for daily-or-higher chart series', () => {
    const cmeContract: FuturesContractDto = {
      ...selectedContract,
      session_calendar_id: 'CME_EQUITY_INDEX',
      session_calendar_version: 'test-only-2024.01',
    };
    renderChart(cmeContract, '1d');

    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
    expect(mocks.acquireSupervisor.mock.calls[0][0].identity).toMatchObject({
      timeframe: '1d',
      bucketPolicy: 'CME_SESSION_V1',
      calendarId: 'CME_EQUITY_INDEX',
      calendarVersion: 'test-only-2024.01',
    });
  });

  it('does not enable CME session buckets until a calendar release version is loaded', () => {
    const pendingCalendarContract: FuturesContractDto = {
      ...selectedContract,
      session_calendar_id: 'CME_EQUITY_INDEX',
      session_calendar_version: null,
    };
    renderChart(pendingCalendarContract, '1d');

    expect(mocks.acquireSupervisor.mock.calls[0][0].identity).toMatchObject({
      timeframe: '1d',
      bucketPolicy: 'UTC_LEGACY',
      calendarId: '',
      calendarVersion: '',
    });
  });
  it('stops offline, recreates on return online, pauses hidden, and cleans up on unmount', () => {
    renderChart();
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
    expect(stopHandles).toHaveLength(1);

    setBrowserLifecycle(false, 'visible');
    act(() => window.dispatchEvent(new Event('offline')));
    expect(stopHandles[0]).toHaveBeenCalledOnce();
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).status).toBe('unavailable');
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).detail).toContain('offline');

    setBrowserLifecycle(true, 'visible');
    act(() => window.dispatchEvent(new Event('online')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(2);

    setBrowserLifecycle(true, 'hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(stopHandles[1]).toHaveBeenCalledOnce();
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).status).toBe('unavailable');
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).detail).toContain('background');

    setBrowserLifecycle(true, 'visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(3);

    act(() => {
      root?.unmount();
      root = null;
    });
    expect(stopHandles[2]).toHaveBeenCalledOnce();
  });

  it('retains the last verified backend candles while the browser lifecycle pauses the stream', () => {
    const verifiedBars = [
      { timestamp: 1_800_000_000, open: 100, high: 102, low: 99, close: 101, volume: 10 },
      { timestamp: 1_800_000_060, open: 101, high: 103, low: 100, close: 102, volume: 12 },
    ];
    renderChart();
    act(() => {
      marketDataSeriesStore.publishSnapshot({
        identity: marketDataIdentity,
        status: 'ready',
        bars: verifiedBars,
        detail: 'Two validated backend bars.',
      });
    });
    const setDataCallsBeforePause = candleSeriesApi.setData.mock.calls.length;
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).bars).toEqual(verifiedBars);

    setBrowserLifecycle(false, 'visible');
    act(() => window.dispatchEvent(new Event('offline')));

    expect(stopHandles[0]).toHaveBeenCalledOnce();
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).status).toBe('ready');
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).bars).toEqual(verifiedBars);
    expect(candleSeriesApi.setData).toHaveBeenCalledTimes(setDataCallsBeforePause);
    expect(container.textContent).toContain('DEGRADED');
    expect(container.textContent).toContain('Last verified candles are retained');

    setBrowserLifecycle(true, 'visible');
    act(() => window.dispatchEvent(new Event('online')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(2);
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).bars).toEqual(verifiedBars);
  });

  it('releases the live stream when the chart tab becomes inactive and reacquires it when active', () => {
    renderChart();
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
    expect(stopHandles[0]).not.toHaveBeenCalled();

    renderChart(selectedContract, '1m', false);
    expect(stopHandles[0]).toHaveBeenCalledOnce();
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Chart tab is inactive');

    renderChart(selectedContract, '1m', true);
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(2);
    expect(stopHandles[1]).not.toHaveBeenCalled();
  });

  it('stops a pair stream but retains its last verified candles as a static snapshot', () => {
    const verifiedBars = [
      { timestamp: 1_800_000_000, open: 100, high: 102, low: 99, close: 101, volume: 10 },
    ];
    renderChart();
    act(() => {
      marketDataSeriesStore.publishSnapshot({
        identity: marketDataIdentity,
        status: 'ready',
        bars: verifiedBars,
        detail: 'Verified test snapshot.',
      });
    });

    renderChart(selectedContract, '1m', true, false, true);

    expect(stopHandles[0]).toHaveBeenCalledOnce();
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).bars).toEqual(verifiedBars);
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).status).toBe('ready');
    expect(container.textContent).toContain('Last verified candles remain visible without live updates');
  });

  it('does not request a stream until the selected pair is explicitly ON', () => {
    renderChart(selectedContract, '1m', true, false, true);
    expect(mocks.acquireSupervisor).not.toHaveBeenCalled();

    renderChart(selectedContract, '1m', true, true, true);
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
  });

  it('releases a seconds stream when the global seconds switch is turned OFF', () => {
    renderChart(selectedContract, '1s', true, true, true);
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
    expect(stopHandles[0]).not.toHaveBeenCalled();

    renderChart(selectedContract, '1s', true, true, false);
    expect(stopHandles[0]).toHaveBeenCalledOnce();
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Second-based timeframe streaming is OFF');
  });

  it('does not create a supervisor when initially inactive', () => {
    renderChart(selectedContract, '1m', false);
    expect(mocks.acquireSupervisor).not.toHaveBeenCalled();

    renderChart(selectedContract, '1m', true);
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
  });

  it('does not create a supervisor when initially offline', () => {
    setBrowserLifecycle(false, 'visible');
    renderChart();
    expect(mocks.acquireSupervisor).not.toHaveBeenCalled();

    setBrowserLifecycle(true, 'visible');
    act(() => window.dispatchEvent(new Event('online')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
  });

  it('coalesces rapid offline, hidden and return events without overlapping supervisors', () => {
    renderChart();
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);

    setBrowserLifecycle(false, 'visible');
    act(() => window.dispatchEvent(new Event('offline')));
    expect(stopHandles[0]).toHaveBeenCalledOnce();

    setBrowserLifecycle(false, 'hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);

    setBrowserLifecycle(true, 'hidden');
    act(() => window.dispatchEvent(new Event('online')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);

    setBrowserLifecycle(true, 'visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(2);

    act(() => window.dispatchEvent(new Event('online')));
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(2);
    expect(stopHandles[1]).not.toHaveBeenCalled();

    act(() => {
      root?.unmount();
      root = null;
    });
    expect(stopHandles[1]).toHaveBeenCalledOnce();
  });

  it('pauses on pagehide and creates a fresh supervisor on pageshow', () => {
    renderChart();
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);

    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(stopHandles[0]).toHaveBeenCalledOnce();
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).status).toBe('unavailable');
    expect(marketDataSeriesStore.getSnapshot(marketDataIdentity).detail).toContain('background');

    setBrowserLifecycle(true, 'visible');
    act(() => window.dispatchEvent(new Event('pageshow')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(2);
    expect(stopHandles[1]).not.toHaveBeenCalled();

    act(() => {
      root?.unmount();
      root = null;
    });
    expect(stopHandles[1]).toHaveBeenCalledOnce();
  });

  it('does not create a supervisor when initially hidden', () => {
    setBrowserLifecycle(true, 'hidden');
    renderChart();
    expect(mocks.acquireSupervisor).not.toHaveBeenCalled();

    setBrowserLifecycle(true, 'visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(mocks.acquireSupervisor).toHaveBeenCalledTimes(1);
  });
  it('does not render synthetic OHLC candles unless development demo mode is explicitly enabled', () => {
    renderChart(null);

    expect(candleSeriesApi.setData).toHaveBeenLastCalledWith([]);
    expect(container.textContent).toContain('NO VERIFIED DATA');
    expect(container.textContent).not.toContain('DEMO DATA');
  });

  it('allows sample candles only when the development demo switch is explicitly enabled', () => {
    vi.stubEnv('VITE_ENABLE_DEMO_MARKET_DATA', 'true');
    renderChart(null);

    const lastSetDataCall = candleSeriesApi.setData.mock.calls[candleSeriesApi.setData.mock.calls.length - 1];
    expect(lastSetDataCall?.[0].length).toBeGreaterThan(0);
    expect(container.textContent).toContain('DEMO DATA');
  });
});
