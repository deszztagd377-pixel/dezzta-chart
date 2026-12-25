import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import MarketDetailPanel from './MarketDetailPanel';

describe('MarketDetailPanel', () => {
  it('does not present depth or trade metrics as available without verified streams', () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel pairLabel="BTCUSDT" spotInstrument={null} onOpenWatchlist={vi.fn()} />,
    );
    expect(html).toContain('Depth and trade snapshot pending');
    expect(html).toContain('Requires verified order-book or trade-level source');
    expect(html).not.toContain('LIVE SNAPSHOT');
  });

  it('provides an explicit route to pair selection when no pair is active', () => {
    const html = renderToStaticMarkup(
      <MarketDetailPanel pairLabel={null} spotInstrument={null} onOpenWatchlist={vi.fn()} />,
    );
    expect(html).toContain('Select a pair to inspect its market structure');
    expect(html).toContain('Open Watchlist');
  });
});
