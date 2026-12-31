import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPanel from './SettingsPanel';

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    user: null,
    status: 'unconfigured',
    getIdToken: vi.fn(async () => 'owner-token'),
    error: null,
    signInEmail: vi.fn(async () => undefined),
    registerEmail: vi.fn(async () => undefined),
    signInGoogle: vi.fn(async () => undefined),
    signOutUser: vi.fn(async () => undefined),
    clearError: vi.fn(),
    initializeAuth: vi.fn(),
  }),
}));

describe('SettingsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the display preference with its accessible label and checked state', () => {
    const markup = renderToStaticMarkup(
      <SettingsPanel showGrid onShowGridChange={vi.fn()} onReset={vi.fn()} />,
    );

    expect(markup).toContain('aria-label="Show chart grid lines"');
    expect(markup).toMatch(/type="checkbox"[^>]*checked=""/);
    expect(markup).toContain('Grid lines');
  });

  it('renders the unchecked display preference without marking it checked', () => {
    const markup = renderToStaticMarkup(
      <SettingsPanel showGrid={false} onShowGridChange={vi.fn()} onReset={vi.fn()} />,
    );
    const checkbox = markup.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0];

    expect(checkbox).toBeDefined();
    expect(checkbox).not.toContain('checked');
  });

  it('explains that second-timeframe preference is separate from the global server switch', () => {
    const offMarkup = renderToStaticMarkup(
      <SettingsPanel
        showGrid
        secondTimeframesEnabled={false}
        onSecondTimeframesEnabledChange={vi.fn()}
        onShowGridChange={vi.fn()}
        onReset={vi.fn()}
      />,
    );
    expect(offMarkup).toContain('Second-based intervals cannot be selected.');
    expect(offMarkup).toContain('global WebSocket server and shared provider lifecycle are controlled separately.');

    const enabledMarkup = renderToStaticMarkup(
      <SettingsPanel
        showGrid
        secondTimeframesEnabled
        onSecondTimeframesEnabledChange={vi.fn()}
        onShowGridChange={vi.fn()}
        onReset={vi.fn()}
      />,
    );
    expect(enabledMarkup).toContain('backend allowlist and a verified live source');
  });

  it('keeps a visible account-scoped OFF control in Settings after app relaunch', () => {
    const markup = renderToStaticMarkup(
      <SettingsPanel showGrid onShowGridChange={vi.fn()} onReset={vi.fn()} apiBaseUrl="https://http.example.test" />,
    );

    expect(markup).toContain('Account market-feed shutdown');
    expect(markup).toContain('MATIKAN FEED AKUN · ACCOUNT OFF');
    expect(markup).toContain('THIS ACCOUNT');
    expect(markup).toContain('disabled=""');
    expect(markup).toContain('Akun lain tetap berjalan');
    expect(markup).toContain('empat provider MPOFAE');
    expect(markup).toContain('Binance Spot');
    expect(markup).toContain('BiQuote');
    expect(markup).not.toContain('cTrader');
    const source = readFileSync(new URL('./SettingsPanel.tsx', import.meta.url), 'utf8');
    expect(source).toContain("['biquoteOffConfirmed', 'BiQuote']");
    expect(source).toContain("['mpoFaeOffConfirmed', 'MPOFAE · 4 providers']");
    expect(source).toContain('Legacy session cleanup');
    expect(source).not.toContain('CtraderServerControl');
  });

  it('renders a guarded local SQLite cache cleanup without implying database deletion', () => {
    const markup = renderToStaticMarkup(
      <SettingsPanel showGrid onShowGridChange={vi.fn()} onReset={vi.fn()} />,
    );
    expect(markup).toContain('Penyimpanan');
    expect(markup).toContain('BERSIHKAN CACHE MARKET DATA');
    expect(markup).toContain('database server tidak dihapus');
  });

  it('reports the absence of a verified live series without mislabelling it as demo data', () => {
    const markup = renderToStaticMarkup(
      <SettingsPanel showGrid onShowGridChange={vi.fn()} onReset={vi.fn()} />,
    );

    expect(markup).toContain('Data status');
    expect(markup).toContain('NOT CONNECTED');
    expect(markup).toContain('No verified live market-data series');
    expect(markup).toContain('Production sample candles are disabled.');
    expect(markup).toContain('Restore display defaults');
    expect(markup).toContain('Google account');
    expect(markup).toContain('ACCOUNT SECURITY');
    expect(markup).toContain('WebSocket Server Master');
    expect(markup).toContain('GLOBAL GATEWAY');
    expect(markup).toContain('Masuk dengan akun pemilik yang telah diotorisasi');
    expect(markup).not.toContain('Nyalakan server');
  });
});
