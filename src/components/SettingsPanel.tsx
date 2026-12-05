import React from 'react';
import AuthPanel from './AuthPanel';
import WebSocketServerControl from './WebSocketServerControl';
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
              ? 'Opt-in saved. Second intervals remain unavailable until a verified live data source is connected.'
              : 'Off by default to limit stream demand. Enable only when verified second-level data is available.'}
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

    <section className="settings-panel__section" aria-labelledby="data-title">
      <div className="settings-panel__section-heading">
        <h3 id="data-title">Data status</h3>
        <span className="settings-panel__status">DEMO</span>
      </div>
      <p className="settings-panel__note">
        The current chart uses a fixed sample dataset. It is not live, delayed, or exchange-sourced market data. This status remains visible to avoid confusion.
      </p>
    </section>

    <button className="settings-panel__reset" type="button" onClick={onReset}>
      Restore display defaults
    </button>
  </section>
);

export default SettingsPanel;
