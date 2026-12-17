import React from 'react';
import AuthPanel from './AuthPanel';
import WebSocketServerControl from './WebSocketServerControl';
import OhlcvServerControl from './OhlcvServerControl';
import CtraderServerControl from './CtraderServerControl';
import './SettingsPanel.css';

interface SettingsPanelProps {
  showGrid: boolean;
  onShowGridChange: (enabled: boolean) => void;
  secondTimeframesEnabled: boolean;
  onSecondTimeframesEnabledChange: (enabled: boolean) => void;
  onReset: () => void;
  apiBaseUrl?: string;
}

const SettingsPanel: React.FC<SettingsPanelProps> = ({
  showGrid,
  onShowGridChange,
  secondTimeframesEnabled,
  onSecondTimeframesEnabledChange,
  onReset,
  apiBaseUrl = '',
}) => (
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

    <AuthPanel />
    <WebSocketServerControl apiBaseUrl={apiBaseUrl} />
    <OhlcvServerControl apiBaseUrl={apiBaseUrl} />
    <CtraderServerControl apiBaseUrl={apiBaseUrl} />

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

export default SettingsPanel;
