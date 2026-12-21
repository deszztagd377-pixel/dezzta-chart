import React, { useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { disableAllMarketFeeds, type MarketFeedShutdownResult } from '../services/marketFeedShutdown';
import AuthPanel from './AuthPanel';
import WebSocketServerControl from './WebSocketServerControl';
import OhlcvServerControl from './OhlcvServerControl';
import CtraderServerControl from './CtraderServerControl';
import { sqliteOhlcvRepository } from '../services/sqliteOhlcvRepository';
import './SettingsPanel.css';

interface SettingsPanelProps {
  showGrid: boolean;
  onShowGridChange: (enabled: boolean) => void;
  secondTimeframesEnabled: boolean;
  onSecondTimeframesEnabledChange: (enabled: boolean) => void;
  onReset: () => void;
  apiBaseUrl?: string;
}

const PROVIDER_LABELS: Array<[keyof MarketFeedShutdownResult, string]> = [
  ['websocketOffConfirmed', 'WebSocket'],
  ['ohlcvOffConfirmed', 'OHLCV'],
  ['spotOffConfirmed', 'Binance Spot'],
  ['ctraderOffConfirmed', 'cTrader'],
];

const SettingsPanel: React.FC<SettingsPanelProps> = ({
  showGrid,
  onShowGridChange,
  secondTimeframesEnabled,
  onSecondTimeframesEnabledChange,
  onReset,
  apiBaseUrl = '',
}) => {
  const { user, getIdToken } = useAuth();
  const [globalOffBusy, setGlobalOffBusy] = useState(false);
  const [globalOffResult, setGlobalOffResult] = useState<MarketFeedShutdownResult | null>(null);
  const [globalOffError, setGlobalOffError] = useState<string | null>(null);
  const [cacheClearConfirm, setCacheClearConfirm] = useState(false);
  const [cacheClearBusy, setCacheClearBusy] = useState(false);
  const [cacheClearResult, setCacheClearResult] = useState<string | null>(null);
  const [cacheClearError, setCacheClearError] = useState<string | null>(null);

  const handleClearLocalCache = async () => {
    if (cacheClearBusy) return;
    setCacheClearBusy(true);
    setCacheClearError(null);
    setCacheClearResult(null);
    try {
      const result = await sqliteOhlcvRepository.clearAllCachedData();
      setCacheClearResult(
        `Cache OHLCV lokal dibersihkan: ${result.seriesDeleted} seri dan ${result.barsDeleted} candle. Database dan data akun tetap utuh.`,
      );
      setCacheClearConfirm(false);
    } catch (reason) {
      setCacheClearError(reason instanceof Error ? reason.message : 'Cache lokal gagal dibersihkan.');
    } finally {
      setCacheClearBusy(false);
    }
  };

  const handleGlobalOff = async () => {
    if (!user || globalOffBusy || !apiBaseUrl.trim()) return;
    setGlobalOffBusy(true);
    setGlobalOffError(null);
    setGlobalOffResult(null);
    try {
      const result = await disableAllMarketFeeds(apiBaseUrl, await getIdToken());
      setGlobalOffResult(result);
      if (Object.values(result).some(confirmed => confirmed !== true)) {
        setGlobalOffError('Sebagian shutdown belum terkonfirmasi. Periksa status masing-masing provider sebelum mengaktifkan feed kembali.');
      }
    } catch (reason) {
      setGlobalOffError(reason instanceof Error
        ? reason.message
        : 'Permintaan Global OFF gagal dikonfirmasi. Periksa status server.');
    } finally {
      setGlobalOffBusy(false);
    }
  };

  return (
    <section className="settings-panel" aria-labelledby="settings-title">
      <div className="settings-panel__heading">
        <p className="settings-panel__eyebrow">PREFERENCES</p>
        <h2 id="settings-title">Chart settings</h2>
        <p className="settings-panel__intro">
          Adjust the chart display and manage your authenticated account. Login does not itself grant access to exchange market data.
        </p>
      </div>

      <section className="settings-panel__section" aria-labelledby="display-title">
        <div className="settings-panel__section-heading">
          <h3 id="display-title">Display</h3>
          <span>CHART</span>
        </div>
        <label className="settings-panel__toggle">
          <span className="settings-panel__toggle-copy">
            <strong>Grid lines</strong>
            <small>Show or hide the chart's horizontal and vertical guides</small>
          </span>
          <input
            type="checkbox"
            checked={showGrid}
            onChange={(event) => onShowGridChange(event.target.checked)}
            aria-label="Show chart grid lines"
          />
        </label>
        <label className="settings-panel__toggle">
          <span className="settings-panel__toggle-copy">
            <strong>Allow second-based intervals</strong>
            <small>
              {secondTimeframesEnabled
                ? 'Preference saved. Second-based intervals are selectable only when the backend allowlist and a verified live source also permit them.'
                : 'Off. Second-based intervals cannot be selected. The global WebSocket server and shared provider lifecycle are controlled separately.'}
            </small>
          </span>
          <input
            type="checkbox"
            checked={secondTimeframesEnabled}
            onChange={(event) => onSecondTimeframesEnabledChange(event.target.checked)}
            aria-label="Allow second-based intervals"
          />
        </label>
      </section>

      <section className="settings-panel__section settings-panel__global-feed-off" aria-labelledby="global-feed-off-title">
        <div className="settings-panel__section-heading">
          <h3 id="global-feed-off-title">Global market-feed shutdown</h3>
          <span>ALL 4 PROVIDERS</span>
        </div>
        <p className="settings-panel__note">
          Matikan WebSocket, OHLCV, Binance Spot, dan cTrader sekaligus. Perintah OFF tersimpan di server; membuka ulang aplikasi tidak menyalakan feed secara otomatis.
        </p>
        <button
          className="settings-panel__global-off"
          type="button"
          onClick={() => void handleGlobalOff()}
          disabled={!user || !apiBaseUrl.trim() || globalOffBusy}
        >
          {globalOffBusy ? 'MEMATIKAN SEMUA FEED…' : 'MATIKAN SEMUA FEED · GLOBAL OFF'}
        </button>
        {!user && <p className="settings-panel__note" role="status">Masuk dengan akun pemilik untuk menjalankan Global OFF.</p>}
        {globalOffResult && (
          <ul className="settings-panel__global-off-results" aria-label="Konfirmasi shutdown provider">
            {PROVIDER_LABELS.map(([key, label]) => (
              <li key={key} data-confirmed={globalOffResult[key] ? 'true' : 'false'}>
                <span>{label}</span>
                <strong>{globalOffResult[key] ? 'OFF CONFIRMED' : 'NOT CONFIRMED'}</strong>
              </li>
            ))}
          </ul>
        )}
        {globalOffError && <p className="settings-panel__global-off-error" role="alert">{globalOffError}</p>}
      </section>

      <AuthPanel />
      <WebSocketServerControl apiBaseUrl={apiBaseUrl} />
      <OhlcvServerControl apiBaseUrl={apiBaseUrl} />
      <CtraderServerControl apiBaseUrl={apiBaseUrl} />

      <section className="settings-panel__section" aria-labelledby="storage-title">
        <div className="settings-panel__section-heading">
          <h3 id="storage-title">Penyimpanan</h3>
          <span>LOCAL SQLITE</span>
        </div>
        <p className="settings-panel__note">
          Bersihkan cache OHLCV sementara yang tersimpan di SQLite lokal. Tabel, skema database, akun, pengaturan, dan database server tidak dihapus.
        </p>
        {!cacheClearConfirm ? (
          <button
            className="settings-panel__cache-clear"
            type="button"
            onClick={() => { setCacheClearResult(null); setCacheClearError(null); setCacheClearConfirm(true); }}
            disabled={cacheClearBusy}
          >
            BERSIHKAN CACHE MARKET DATA
          </button>
        ) : (
          <div className="settings-panel__cache-confirm" role="group" aria-label="Konfirmasi pembersihan cache">
            <p>Hapus seluruh candle cache lokal? Database dan data akun tetap dipertahankan.</p>
            <button
              className="settings-panel__cache-clear"
              type="button"
              onClick={() => void handleClearLocalCache()}
              disabled={cacheClearBusy}
            >
              {cacheClearBusy ? 'MEMBERSIHKAN CACHE…' : 'YA, BERSIHKAN CACHE'}
            </button>
            <button
              className="settings-panel__cache-cancel"
              type="button"
              onClick={() => setCacheClearConfirm(false)}
              disabled={cacheClearBusy}
            >
              BATAL
            </button>
          </div>
        )}
        {cacheClearResult && <p className="settings-panel__cache-result" role="status">{cacheClearResult}</p>}
        {cacheClearError && <p className="settings-panel__global-off-error" role="alert">{cacheClearError}</p>}
      </section>

      <section className="settings-panel__section" aria-labelledby="data-title">
        <div className="settings-panel__section-heading">
          <h3 id="data-title">Data status</h3>
          <span className="settings-panel__status">NOT CONNECTED</span>
        </div>
        <p className="settings-panel__note">
          No verified live market-data series is currently selected in this settings view. Production sample candles are disabled. Select a verified instrument and explicitly enable MARKET DATA before requesting a backend snapshot. Data is not labelled live until its source and OHLCV validation succeed.
        </p>
      </section>

      <button className="settings-panel__reset" type="button" onClick={onReset}>
        Restore display defaults
      </button>
    </section>
  );
};

export default SettingsPanel;
