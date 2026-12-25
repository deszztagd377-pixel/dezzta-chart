import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import MarketDetailPanel from './MarketDetailPanel';

describe('MarketDetailPanel', () => {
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
    expect(html).toContain('Liquidity Profile');
    expect(html).toContain('Spread Trend');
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

  it('renders the reference back control when chart navigation is provided', () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel pairLabel="BTCUSDT" spotInstrument={null} onOpenWatchlist={vi.fn()} onBackToChart={vi.fn()} />,
    );
    expect(html).toContain('aria-label="Back to chart"');
    expect(html).toContain('pair-detail__back');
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
