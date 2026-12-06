import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPanel from './SettingsPanel';

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    user: null,
    status: 'unconfigured',
    error: null,
    signInEmail: vi.fn(async () => undefined),
    registerEmail: vi.fn(async () => undefined),
    signInGoogle: vi.fn(async () => undefined),
    signOutUser: vi.fn(async () => undefined),
    getIdToken: vi.fn(async () => 'test-token'),
    clearError: vi.fn(),
  }),
}));

describe('SettingsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the display preference with its accessible label and checked state', () => {
    const markup = renderToStaticMarkup(
      <SettingsPanel showGrid onShowGridChange={vi.fn()} secondTimeframesEnabled={false}
        onSecondTimeframesEnabledChange={vi.fn()} onReset={vi.fn()} />,
    );
    expect(markup).toContain('aria-label="Show chart grid lines"');
    expect(markup).toMatch(/type="checkbox"[^>]*checked=""/);
    expect(markup).toContain('Grid lines');
  });

  it('renders the unchecked display preference without marking it checked', () => {
    const markup = renderToStaticMarkup(
      <SettingsPanel showGrid={false} onShowGridChange={vi.fn()} secondTimeframesEnabled={false}
        onSecondTimeframesEnabledChange={vi.fn()} onReset={vi.fn()} />,
    );
    const checkbox = markup.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0];
    expect(checkbox).toBeDefined();
    expect(checkbox).not.toContain('checked');
  });

  it('keeps the sample-data disclosure, reset action and owner control visible', () => {
    const markup = renderToStaticMarkup(
      <SettingsPanel showGrid onShowGridChange={vi.fn()} secondTimeframesEnabled={false}
        onSecondTimeframesEnabledChange={vi.fn()} onReset={vi.fn()} apiBaseUrl="https://api.example.test" />,
    );
    expect(markup).toContain('Data status');
    expect(markup).toContain('DEMO');
    expect(markup).toContain('fixed sample dataset');
    expect(markup).toContain('Restore display defaults');
    expect(markup).toContain('Google account');
    expect(markup).toContain('ACCOUNT SECURITY');
    expect(markup).toContain('WebSocket Server Master');
    expect(markup).toContain('GLOBAL GATEWAY');
    expect(markup).toContain('Masuk dengan akun pemilik yang telah diotorisasi');
    expect(markup).not.toContain('Perintah tersimpan');
    expect(markup).toContain('desired state yang tersimpan di Redis');
  });
});
