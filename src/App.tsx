import React, { useEffect, useState } from 'react';
import Header from './components/Header';
import BottomNav, { type NavItem } from './components/BottomNav';
import CandlestickChart from './components/CandlestickChart';
import TimeframeSelector from './components/TimeframeSelector';
import type { Timeframe } from './types';
import type { CandlestickData, UTCTimestamp } from 'lightweight-charts';
import './App.css';

const SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT'];
const BINANCE_INTERVALS: Partial<Record<Timeframe, string>> = {
  '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m',
  '1h': '1h', '2h': '2h', '4h': '4h', '1d': '1d', '1w': '1w', '1M': '1M',
};

const App: React.FC = () => {
  const [page, setPage] = useState<NavItem>('chart');
  const [timeframe, setTimeframe] = useState<Timeframe>('1m');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [candles, setCandles] = useState<CandlestickData[]>([]);
  const [feedStatus, setFeedStatus] = useState<'connecting' | 'live' | 'offline'>('offline');
  const [feedError, setFeedError] = useState('');

  useEffect(() => {
    if (page !== 'chart') return;
    const interval = BINANCE_INTERVALS[timeframe];
    if (!interval) {
      setCandles([]);
      setFeedStatus('offline');
      setFeedError('Interval ini belum didukung oleh Binance Spot.');
      return;
    }

    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const load = async () => {
      setFeedStatus(candles.length ? 'live' : 'connecting');
      try {
        const url = new URL('https://api.binance.com/api/v3/klines');
        url.search = new URLSearchParams({ symbol, interval, limit: '300' }).toString();
        const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error(`Binance HTTP ${response.status}`);
        const rows: unknown[] = await response.json();
        const parsed = rows.map((row: any) => ({
          time: Math.floor(Number(row[0]) / 1000) as UTCTimestamp,
          open: Number(row[1]), high: Number(row[2]), low: Number(row[3]), close: Number(row[4]),
        })).filter(c => Number.isFinite(c.time) && [c.open,c.high,c.low,c.close].every(Number.isFinite));
        if (!active) return;
        if (!parsed.length) throw new Error('Binance tidak mengirim candle.');
        setCandles(parsed);
        setFeedStatus('live');
        setFeedError('');
      } catch (error) {
        if (!active || (error instanceof Error && error.name === 'AbortError')) return;
        setFeedStatus('offline');
        setFeedError(error instanceof Error ? error.message : 'Gagal mengambil data Binance.');
      } finally {
        if (active) timer = setTimeout(load, 15000);
      }
    };

    setCandles([]);
    setFeedStatus('connecting');
    setFeedError('');
    void load();
    return () => { active = false; controller.abort(); if (timer) clearTimeout(timer); };
  }, [page, symbol, timeframe]);

  return (
    <div className="app-container">
      <Header />
      {page === 'chart' && (
        <>
          <div className="chart-toolbar">
            <label htmlFor="market-symbol">PAIR</label>
            <select id="market-symbol" value={symbol} onChange={e => setSymbol(e.target.value)}>
              {SYMBOLS.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
            <span className={feedStatus === 'live' ? 'feed-live' : 'feed-status'}>{feedStatus === 'live' ? 'LIVE · BINANCE' : feedStatus === 'connecting' ? 'CONNECTING' : 'OFFLINE'}</span>
          </div>
          <TimeframeSelector selected={timeframe} onSelect={setTimeframe} />
          <main className="main-content">
            <CandlestickChart timeframe={timeframe} candles={candles} feedStatus={feedStatus} />
            {feedError && <div className="feed-error" role="status">{feedError}</div>}
          </main>
        </>
      )}
      {page === 'watchlist' && (
        <main className="simple-page">
          <h2>Watchlist</h2>
          <p>Pilih pair untuk membuka chart dengan data candle publik Binance Spot.</p>
          {SYMBOLS.map(item => <button className="list-row" key={item} onClick={() => { setSymbol(item); setPage('chart'); }}>{item}<span>Open chart →</span></button>)}
        </main>
      )}
      {page === 'scanner' && (
        <main className="simple-page"><h2>Scanner Pair</h2><p>Scanner belum diaktifkan pada build ini. Tidak ada ranking atau sinyal palsu yang ditampilkan.</p></main>
      )}
      {page === 'settings' && (
        <main className="simple-page"><h2>Settings</h2><p>Market data source: Binance Spot public REST.</p><p>Refresh candle: setiap 15 detik saat halaman Chart aktif.</p><p>Feed tidak berjalan saat berpindah dari halaman Chart.</p></main>
      )}
      <BottomNav activeItem={page} onSelect={setPage} />
    </div>
  );
};

export default App;
