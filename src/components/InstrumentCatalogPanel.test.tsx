// @vitest-environment jsdom

import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FuturesContractDto } from '../types/instrumentCatalogApi';

const mocks = vi.hoisted(() => ({
  fetchInstrumentCatalog: vi.fn(),
}));

vi.mock('../services/instrumentCatalogClient', () => ({
  fetchInstrumentCatalog: mocks.fetchInstrumentCatalog,
  InstrumentCatalogError: class InstrumentCatalogError extends Error {
    code = 'network';
  },
}));

import InstrumentCatalogPanel from './InstrumentCatalogPanel';

const verifiedContract: FuturesContractDto = {
  root: 'ES',
  product_name: 'E-mini S&P 500',
  dataset: 'GLBX.MDP3',
  raw_symbol: 'ESH7',
  instrument_id: 12345,
  publisher_id: 1,
  instrument_class: 'F',
  expiration: '2027-03-19',
  currency: 'USD',
  min_price_increment: '0.25',
  definition_ts_event_ns: '1790000000000000000',
  provider: 'databento',
  series_type: 'contract',
  canonical_instrument_id: '11111111-1111-4111-8111-111111111111',
};

describe('InstrumentCatalogPanel initial selection', () => {
  let container: HTMLDivElement;
  let root: Root | null;
  const onSelectContract = vi.fn();
  const onClearSelection = vi.fn();
  const onMarketDataEnabledChange = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.fetchInstrumentCatalog.mockResolvedValue({
      dataset: 'GLBX.MDP3',
      state: 'ready',
      supported_products: [{ root: 'ES', product_name: 'E-mini S&P 500' }],
      contract_count: 1,
      contracts: [verifiedContract],
      selection_policy: 'verified-provider-definition',
      requested_root: 'ES',
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    container.remove();
  });

  it('selects a verified first contract on initial load without enabling market data', async () => {
    await act(async () => {
      const Harness = () => {
        const [selectedContract, setSelectedContract] = useState<FuturesContractDto | null>(null);
        return (
          <InstrumentCatalogPanel
            apiBaseUrl="https://market-data.example.test"
            selectedContract={selectedContract}
            marketDataEnabled={false}
            onMarketDataEnabledChange={onMarketDataEnabledChange}
            onSelectContract={(contract) => {
              onSelectContract(contract);
              setSelectedContract(contract);
            }}
            onClearSelection={onClearSelection}
          />
        );
      };
      root?.render(<Harness />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onSelectContract).toHaveBeenCalledTimes(1);
    expect(onSelectContract).toHaveBeenCalledWith(verifiedContract);
    expect(container.textContent).toContain('ESH7');
    const toggle = container.querySelector('button.instrument-catalog__market-toggle');
    expect(toggle?.textContent).toContain('OFF');
    expect(toggle?.getAttribute('aria-pressed')).toBe('false');
    expect(onMarketDataEnabledChange).not.toHaveBeenCalled();
  });
});
