import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import TimeframeSelector from './TimeframeSelector';

describe('TimeframeSelector', () => {
  it('does not mark a production interval available without a verified provider source', () => {
    const markup = renderToStaticMarkup(
      <TimeframeSelector selected="1d" onSelect={vi.fn()} />,
    );
    const buttons = markup.match(/<button\b[^>]*>.*?<\/button>/g) ?? [];
    const disabledButtons = buttons.filter(button => /\sdisabled(?:="")?/.test(button));

    expect(buttons).toHaveLength(18);
    expect(disabledButtons).toHaveLength(18);
    expect(markup).toContain('NO VERIFIED LIVE INTERVALS');
    expect(markup).not.toContain('SAMPLE DATA: DAILY ONLY');
  });

  it('enables only intervals explicitly verified by a live provider', () => {
    const markup = renderToStaticMarkup(
      <TimeframeSelector selected="1d" onSelect={vi.fn()} verifiedTimeframes={['1d', '5m']} />,
    );
    const buttons = markup.match(/<button\b[^>]*>.*?<\/button>/g) ?? [];
    const enabledButtons = buttons.filter(button => !/\sdisabled(?:="")?/.test(button));

    expect(enabledButtons).toHaveLength(2);
    expect(enabledButtons[0]).toContain('>5m</button>');
    expect(enabledButtons[1]).toContain('>1D</button>');
    expect(markup).toContain('VERIFIED LIVE INTERVALS: 5m, 1D');
  });

  it('requires explicit opt-in as well as provider verification for second intervals', () => {
    const optedOut = renderToStaticMarkup(
      <TimeframeSelector selected="1d" onSelect={vi.fn()} verifiedTimeframes={['1s', '1d']} />,
    );
    const optedIn = renderToStaticMarkup(
      <TimeframeSelector selected="1d" onSelect={vi.fn()} allowSecondTimeframes verifiedTimeframes={['1s', '1d']} />,
    );
    const optedOutButton = (optedOut.match(/<button[^>]*>1s<\/button>/) ?? [])[0];
    const optedInButton = (optedIn.match(/<button[^>]*>1s<\/button>/) ?? [])[0];

    expect(optedOutButton).toContain('disabled');
    expect(optedOut).toContain('VERIFIED LIVE INTERVALS: 1D');
    expect(optedOut).not.toContain('VERIFIED LIVE INTERVALS: 1s');
    expect(optedInButton).not.toContain('disabled');
    expect(optedIn).toContain('VERIFIED LIVE INTERVALS: 1s, 1D');
  });

  it('keeps all unverified intervals disabled even when another interval is selected', () => {
    const markup = renderToStaticMarkup(
      <TimeframeSelector selected="1d" onSelect={vi.fn()} verifiedTimeframes={['1d']} />,
    );
    const oneSecondButton = (markup.match(/<button[^>]*>1s<\/button>/) ?? [])[0];

    expect(oneSecondButton).toBeDefined();
    expect(oneSecondButton).toContain('disabled');
    expect(oneSecondButton).toContain('aria-pressed="false"');
  });
});
