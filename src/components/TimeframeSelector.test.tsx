import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import TimeframeSelector from './TimeframeSelector';

describe('TimeframeSelector', () => {
  it('exposes only the daily demo interval as selectable', () => {
    const markup = renderToStaticMarkup(
      <TimeframeSelector selected="1d" onSelect={vi.fn()} secondsEnabled={false} />,
    );
    const buttons = markup.match(/<button\b[^>]*>/g) ?? [];
    const disabledButtons = buttons.filter((button) =>
      /\sdisabled(?:="")?/.test(button),
    );

    expect(buttons).toHaveLength(18);
    expect(disabledButtons).toHaveLength(17);
    expect((markup.match(/aria-pressed="true"/g) ?? [])).toHaveLength(1);
    expect(markup).toContain('>1D</button>');
    expect(markup).toContain('SAMPLE DATA: DAILY ONLY');
    expect(markup).toContain('Seconds intervals also require the separate opt-in setting');
  });

  it('keeps seconds intervals disabled when the independent preference is OFF', () => {
    const markup = renderToStaticMarkup(
      <TimeframeSelector selected="1d" onSelect={vi.fn()} secondsEnabled={false} />,
    );
    const oneSecondButton = (markup.match(/<button[^>]*>1s<\/button>/) ?? [])[0];

    expect(oneSecondButton).toBeDefined();
    expect(oneSecondButton).toContain('disabled');
    expect(oneSecondButton).toContain('aria-pressed="false"');
  });

  it('does not enable second intervals merely because the preference is ON when no verified data exists', () => {
    const markup = renderToStaticMarkup(
      <TimeframeSelector selected="1d" onSelect={vi.fn()} secondsEnabled />,
    );
    const oneSecondButton = (markup.match(/<button[^>]*>1s<\/button>/) ?? [])[0];
    expect(oneSecondButton).toBeDefined();
    expect(oneSecondButton).toContain('disabled');
  });
});
