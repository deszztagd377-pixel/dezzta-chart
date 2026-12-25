import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import BottomNav, { type NavItem } from './BottomNav';

const labels: Record<NavItem, string> = {
  watchlist: 'Watchlist',
  chart: 'Chart',
  markets: 'Markets',
  scanner: 'Scanner',
  settings: 'Settings',
};

describe('BottomNav', () => {
  it('renders the five supported navigation destinations', () => {
    const markup = renderToStaticMarkup(
      <BottomNav activeItem="chart" onSelect={vi.fn()} />,
    );
    expect(markup).toContain('aria-label="Main navigation"');
    for (const label of Object.values(labels)) expect(markup).toContain(label);
    expect((markup.match(/<button\b/g) ?? [])).toHaveLength(5);
  });

  it.each<NavItem>(['watchlist', 'chart', 'markets', 'scanner', 'settings'])(
    'marks only the active %s destination as the current page',
    (activeItem) => {
      const markup = renderToStaticMarkup(
        <BottomNav activeItem={activeItem} onSelect={vi.fn()} />,
      );
      expect((markup.match(/aria-current="page"/g) ?? [])).toHaveLength(1);
      expect(markup).toContain('aria-label="' + labels[activeItem] + '" aria-current="page"');
    },
  );
});
