import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import MarketDetailPanel from './MarketDetailPanel';

describe('MarketDetailPanel', () => {
  it("routes the selected BIQUOTE FX canonical instrument into GLPE without fabricated flow", () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel
        pairLabel="EURUSD"
        spotInstrument={null}
        biquoteInstrument={{
          canonicalInstrumentId: "b1b3c0d2-6f5d-4f4e-a4b8-2e6f0c3b2a11",
          symbol: "EURUSD",
          name: "Euro / US Dollar",
          venue: "fx",
          baseCurrency: "EUR",
          quoteCurrency: "USD",
        }}
        biquoteQuote={null}
        onOpenWatchlist={vi.fn()}
      />,
    );
    expect(html).toContain("EURUSD · FX · BIQUOTE indicative");
    expect(html).toContain("Canonical identity valid");
    expect(html).toContain("pemetaan input native untuk FX");
    expect(html).toContain("BIQUOTE hanya memasok indicative bid/ask");
    expect(html).toContain("WAIT");
  });


  it('renders interactive analysis tabs without fabricating market metrics', () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel pairLabel="BTCUSDT" spotInstrument={null} onOpenWatchlist={vi.fn()} />,
    );
    expect(html).toContain('Analytics');
    expect(html).toContain('Tools');
    expect(html).toContain('Indicators');
    expect(html).toContain('Market Depth');
    expect(html).toContain('OFFLINE');
    expect(html).toContain('Authenticated depth stream required');
    expect(html).toContain('Liquidity DNA');
    expect(html).toContain('Market Pressure');
    expect(html).toContain('Microstructure Pulse');
    expect(html).toContain('Feed Integrity');
    expect(html).not.toContain('Liquidity Profile');
    expect(html).not.toContain('Spread Trend');
    expect(html).toContain('Market Replay');
    expect(html).toContain('NO VERIFIED EVENT TIMELINE');
    expect(html).toContain('Play market replay');
    expect(html).toContain('DEZZTA Insight');
    expect(html).toContain('AWAITING EVENTS');
    expect(html).toContain('View evidence details');
    expect(html).not.toContain('98.7%');
    expect(html).not.toContain('842.7');
  });




  it('renders the reference Analytics, Tools, Indicators and Layout navigation labels', () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel pairLabel="BTCUSDT" spotInstrument={null} onOpenWatchlist={vi.fn()} />,
    );
    expect(html).toContain('Analytics');
    expect(html).toContain('Tools');
    expect(html).toContain('Indicators');
    expect(html).toContain('Layout');
    expect(html).toContain('Scanner Pair');
    expect(html).toContain('Pair ranking and movers unavailable');
  });

  it('does not add a duplicate back/title bar above the reference tabs', () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel pairLabel="BTCUSDT" spotInstrument={null} onOpenWatchlist={vi.fn()} onBackToChart={vi.fn()} />,
    );
    expect(html).toContain('aria-label="Analysis sections"');
    expect(html).not.toContain('aria-label="Back to chart"');
    expect(html).not.toContain('Premium Analysis Terminal');
  });

  it('provides an explicit route to pair selection when no pair is active', () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel pairLabel={null} spotInstrument={null} onOpenWatchlist={vi.fn()} />,
    );
    expect(html).toContain('Select a pair to inspect its market structure');
    expect(html).toContain('Open Watchlist');
  });
});


describe('MarketDetailPanel visual interaction affordances', () => {
  it('keeps all four section controls accessible and exposes selected module state', () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel pairLabel="BTCUSDT" spotInstrument={null} onOpenWatchlist={vi.fn()} />,
    );
    expect(html).toContain('aria-label="Analysis sections"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('pair-detail__feature-grid');
    expect(html).toContain('pair-detail__feature-grid--shortcuts');
    expect(html).toContain('Footprint Pro');
    expect(html).toContain('Liquidity Heatmap');
    expect(html).toContain('pair-detail__metric-grid');
    expect(html).toContain('pair-detail__replay');
  });
});
