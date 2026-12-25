import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import BottomNav, { type NavItem } from './BottomNav';

const destinations: Array<[NavItem, string]> = [
  ['watchlist', 'Watchlist'],
  ['chart', 'Chart'],
  ['markets', 'Markets'],
  ['scanner', 'Scanner'],
  ['settings', 'Settings'],
];

describe('BottomNav', () => {
  it('renders the five destinations shown in the DEZZTA mobile reference', () => {
    const markup = renderToStaticMarkup(<BottomNav activeItem="chart" onSelect={vi.fn()} />);
    expect(markup).toContain('aria-label="Main navigation"');
    for (const [, label] of destinations) expect(markup).toContain(label);
    expect((markup.match(/<button\b/g) ?? [])).toHaveLength(5);
    expect(markup).not.toContain('Pair Detail');
  });

  it('keeps Chart highlighted when the analysis dashboard is open', () => {
    const markup = renderToStaticMarkup(<BottomNav activeItem="pair-detail" onSelect={vi.fn()} />);
    expect(markup).toContain('aria-label="Chart" aria-current="page"');
  });

  it.each<NavItem>(['watchlist', 'chart', 'markets', 'scanner', 'settings'])(
    'marks only active %s as current',
    (activeItem) => {
      const markup = renderToStaticMarkup(<BottomNav activeItem={activeItem} onSelect={vi.fn()} />);
      expect((markup.match(/aria-current="page"/g) ?? [])).toHaveLength(1);
    },
  );
});
