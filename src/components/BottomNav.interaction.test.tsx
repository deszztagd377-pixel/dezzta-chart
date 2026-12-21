// @vitest-environment jsdom
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { describe, expect, it, vi } from 'vitest';
import BottomNav, { type NavItem } from './BottomNav';

const destinations: Array<[NavItem, string]> = [
  ['watchlist', 'Watchlist'],
  ['chart', 'Chart'],
  ['scanner', 'Scanner'],
  ['settings', 'Settings'],
];

describe('BottomNav mobile interaction', () => {
  it.each(destinations)('dispatches a real click for %s', async (destination, label) => {
    const onSelect = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<BottomNav activeItem="chart" onSelect={onSelect} />);
      });

      const button = container.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`,
      );
      expect(button).not.toBeNull();
      expect(button?.disabled).toBe(false);

      await act(async () => {
        button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith(destination);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
