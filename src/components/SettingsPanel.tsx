import React from 'react';
import AuthPanel from './AuthPanel';
import './SettingsPanel.css';

interface SettingsPanelProps {
  showGrid: boolean;
  onShowGridChange: (enabled: boolean) => void;
  webSocketServerEnabled: boolean;
  onWebSocketServerEnabledChange: (enabled: boolean) => void;
  secondsTimeframeEnabled: boolean;
  onSecondsTimeframeEnabledChange: (enabled: boolean) => void;
  onReset: () => void;
}

const SettingsPanel: React.FC<SettingsPanelProps> = ({
  showGrid,
  onShowGridChange,
  webSocketServerEnabled,
  onWebSocketServerEnabledChange,
  secondsTimeframeEnabled,
  onSecondsTimeframeEnabledChange,
  onReset,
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
    </section>

    <section className="settings-panel__section" aria-labelledby="transport-title">
      <div className="settings-panel__section-heading">
        <h3 id="transport-title">Market-data transport</h3>
        <span>NETWORK</span>
      </div>
      <label className="settings-panel__toggle">
        <span className="settings-panel__toggle-copy">
          <strong>WebSocket Server</strong>
          <small>Allow authenticated market-data connections. OFF releases chart stream leases; default is OFF.</small>
        </span>
        <input
          type="checkbox"
          checked={webSocketServerEnabled}
          onChange={(event) => onWebSocketServerEnabledChange(event.target.checked)}
          aria-label="Enable WebSocket Server"
        />
      </label>
      <label className="settings-panel__toggle">
        <span className="settings-panel__toggle-copy">
          <strong>Seconds timeframes</strong>
          <small>Allow second-based intervals when verified data is available. This is independent of the WebSocket Server switch and defaults OFF.</small>
        </span>
        <input
          type="checkbox"
          checked={secondsTimeframeEnabled}
          onChange={(event) => onSecondsTimeframeEnabledChange(event.target.checked)}
          aria-label="Enable seconds timeframes"
        />
      </label>
      <p className="settings-panel__note">These preferences do not activate a server, create a deployment, or guarantee live market data. Availability still depends on an approved production endpoint and authenticated access.</p>
    </section>

    <AuthPanel />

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
