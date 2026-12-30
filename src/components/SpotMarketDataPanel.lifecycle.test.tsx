// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  user: { getIdToken: vi.fn(async () => "owner-token") },
  getIdToken: vi.fn(async () => "owner-token"),
}));
const services = vi.hoisted(() => ({
  fetchInstruments: vi.fn(),
  selectPreferred: vi.fn(),
  syncCatalog: vi.fn(),
  fetchPublicCatalog: vi.fn(),
  fetchGlobal: vi.fn(),
  disableGlobal: vi.fn(),
  enableGlobal: vi.fn(),
  requestTicket: vi.fn(),
  connect: vi.fn(),
  waitForShutdown: vi.fn(),
  observeBackground: vi.fn(() => () => {}),
  markStale: vi.fn(),
  publishSnapshot: vi.fn(),
  publishUpdate: vi.fn(),
  canStream: vi.fn(() => true),
  blockReason: vi.fn(() => "Ready"),
}));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("../services/spotMarketDataClient", () => ({
  fetchSpotInstruments: services.fetchInstruments,
  selectPreferredSpotInstrument: services.selectPreferred,
  syncSpotCatalog: services.syncCatalog,
}));
vi.mock("../services/binanceSpotBookTicker", () => ({
  fetchBinanceSpotPublicCatalog: services.fetchPublicCatalog,
}));
vi.mock("../services/spotMarketDataSeriesStore", () => ({
  spotMarketDataSeriesStore: {
    markStale: services.markStale,
    publishSnapshot: services.publishSnapshot,
    publishUpdate: services.publishUpdate,
  },
}));
vi.mock("../services/scannerPairDepthStore", () => ({
  scannerDepthSnapshotStore: { publish: vi.fn(() => true) },
}));
vi.mock("../services/spotStreamLifecycle", () => ({
  observeSpotStreamBackground: services.observeBackground,
  waitForPreviousSpotStreamShutdown: services.waitForShutdown,
  shouldRetrySpotStreamAfterControlCheck: vi.fn(() => false),
}));
vi.mock("../services/marketStreamEligibility", () => ({
  canSpotStream: services.canStream,
}));
vi.mock("../services/spotStreamPresentation", () => ({
  getSpotStreamBlockReason: services.blockReason,
}));
vi.mock("../services/spotUpstreamControl", () => ({
  disableSpotGlobalUpstream: services.disableGlobal,
  enableSpotGlobalUpstream: services.enableGlobal,
  fetchSpotGlobalControl: services.fetchGlobal,
}));
vi.mock("../services/spotWebSocketTicket", () => ({
  requestSpotWebSocketTicket: services.requestTicket,
}));
vi.mock("../services/spotWebSocketClient", () => ({
  connectSpotWebSocket: services.connect,
}));

import SpotMarketDataPanel from "./SpotMarketDataPanel";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(item => item.textContent?.trim() === label);
  if (!found) throw new Error("Missing button: " + label);
  return found;
}
const instrument = {
  canonicalInstrumentId: "123e4567-e89b-42d3-a456-426614174000",
  symbol: "BTC/USDT",
  rawSymbol: "BTCUSDT",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  venue: "binance",
};
const secondInstrument = {
  canonicalInstrumentId: "223e4567-e89b-42d3-a456-426614174001",
  symbol: "ETH/USDT",
  rawSymbol: "ETHUSDT",
  baseAsset: "ETH",
  quoteAsset: "USDT",
  venue: "binance",
};
const control = (enabled: boolean) => ({
  enabled,
  canEnable: true,
  revision: enabled ? 1 : 2,
  updatedAtMs: 1_800_000_000_000,
  knownShardCount: 0,
});

describe("SpotMarketDataPanel global OFF lifecycle", () => {
  let container: HTMLDivElement;
  let root: Root;
  let connection: { close: ReturnType<typeof vi.fn>; closeAndWait: ReturnType<typeof vi.fn>; state: "subscribed" };
  const connections: Array<typeof connection> = [];

  beforeEach(() => {
    connections.length = 0;
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    auth.user.getIdToken.mockReset().mockResolvedValue("owner-token");
    auth.getIdToken.mockReset().mockResolvedValue("owner-token");
    services.fetchInstruments.mockReset().mockResolvedValue([instrument]);
    services.selectPreferred.mockReset().mockReturnValue(instrument);
    services.syncCatalog.mockReset();
    services.fetchPublicCatalog.mockReset();
    services.fetchGlobal.mockReset().mockResolvedValue(control(true));
    services.disableGlobal.mockReset();
    services.enableGlobal.mockReset();
    services.requestTicket.mockReset().mockResolvedValue("a".repeat(64));
    services.connect.mockReset().mockImplementation((options: { onStatus?: (status: string) => void }) => {
      connection = {
        close: vi.fn(),
        closeAndWait: vi.fn(async () => true),
        state: "subscribed",
      };
      connections.push(connection);
      options.onStatus?.("subscribed");
      return connection;
    });
    services.waitForShutdown.mockReset().mockImplementation(async (previous: typeof connection) => {
      await previous.closeAndWait();
    });
    services.observeBackground.mockReset().mockReturnValue(() => {});
    services.markStale.mockReset();
    services.publishSnapshot.mockReset();
    services.publishUpdate.mockReset();
    services.canStream.mockReset().mockReturnValue(true);
    services.blockReason.mockReset().mockReturnValue("Ready");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("bootstraps an empty production catalogue from a fresh browser-fetched Binance snapshot", async () => {
    const catalogSnapshot = {
      source: "binance_public_exchange_info" as const,
      requestCount: 1 as const,
      receivedAtMs: Date.now(),
      scannedSymbols: 2,
      eligibleSymbols: 2,
      rejectedRows: 0,
      instruments: [
        { rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT" },
        { rawSymbol: "ETHUSDT", baseAsset: "ETH", quoteAsset: "USDT" },
      ],
    };
    services.fetchInstruments
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([instrument]);
    services.fetchPublicCatalog.mockResolvedValue(catalogSnapshot);
    services.syncCatalog.mockResolvedValue({
      provider: "binance_spot",
      symbolCount: 2,
    });

    await act(async () => {
      root.render(
        <SpotMarketDataPanel
          httpApiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(services.fetchPublicCatalog).toHaveBeenCalledOnce();
    expect(services.syncCatalog).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: "https://api.example.test",
      idToken: "owner-token",
      catalogSnapshot,
    }));
    expect(services.fetchInstruments).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("BTCUSDT · BINANCE");
    expect(button(container, "STREAM ON").disabled).toBe(false);
  });

  it("closes the local socket immediately while the authenticated global OFF request is still pending", async () => {
    const remoteOff = deferred<ReturnType<typeof control>>();
    services.disableGlobal.mockReturnValue(remoteOff.promise);

    await act(async () => {
      root.render(
        <SpotMarketDataPanel
          httpApiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    await act(async () => {
      button(container, "STREAM ON").click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.connect).toHaveBeenCalledOnce();

    await act(async () => {
      button(container, "ACCOUNT FEED OFF").click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.disableGlobal).toHaveBeenCalledOnce();
    expect(connection.closeAndWait).toHaveBeenCalledOnce();
    expect(button(container, "STREAM ON").textContent).toBe("STREAM ON");
    expect(button(container, "STREAM ON").disabled).toBe(true);

    await act(async () => {
      remoteOff.reject(new Error("network unavailable"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(button(container, "STREAM ON").disabled).toBe(true);
    expect(container.textContent).toContain("Account Spot feed OFF tidak terkonfirmasi");
  });

  it("keeps manual ACCOUNT FEED OFF available after reopening when the server already reports OFF", async () => {
    services.fetchGlobal.mockResolvedValue(control(false));
    services.disableGlobal.mockResolvedValue(control(false));

    await act(async () => {
      root.render(
        <SpotMarketDataPanel
          httpApiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    const off = button(container, "ACCOUNT FEED OFF");
    expect(off.disabled).toBe(false);
    await act(async () => {
      off.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(services.disableGlobal).toHaveBeenCalledOnce();
    expect(services.enableGlobal).not.toHaveBeenCalled();
    expect(button(container, "ACCOUNT FEED OFF").disabled).toBe(false);
  });

  it("closes the previous pair before requesting and opening the next pair", async () => {
    services.fetchInstruments.mockResolvedValue([instrument, secondInstrument]);

    await act(async () => {
      root.render(
        <SpotMarketDataPanel
          httpApiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    await act(async () => {
      button(container, "STREAM ON").click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.connect).toHaveBeenCalledTimes(1);
    expect(connections).toHaveLength(1);

    const selector = container.querySelector<HTMLSelectElement>('select[aria-label="Pilih instrumen Spot"]');
    if (!selector) throw new Error("Missing Spot instrument selector");
    await act(async () => {
      selector.value = secondInstrument.canonicalInstrumentId;
      selector.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(connections[0].closeAndWait).toHaveBeenCalledOnce();
    expect(services.requestTicket).toHaveBeenCalledTimes(1);
    expect(button(container, "STREAM ON").disabled).toBe(false);

    await act(async () => {
      button(container, "STREAM ON").click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.waitForShutdown).toHaveBeenCalledWith(connections[0]);
    expect(services.requestTicket).toHaveBeenCalledTimes(2);
    expect(services.requestTicket.mock.calls[1]).toContain("ETHUSDT");
    expect(services.connect).toHaveBeenCalledTimes(2);
    expect(connections).toHaveLength(2);
  });

  it("keeps manual ACCOUNT FEED OFF available when the global status read is unavailable", async () => {
    services.fetchGlobal.mockRejectedValue(new Error("status unavailable"));
    services.disableGlobal.mockResolvedValue(control(false));

    await act(async () => {
      root.render(
        <SpotMarketDataPanel
          httpApiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    const off = button(container, "ACCOUNT FEED OFF");
    expect(off.disabled).toBe(false);
    await act(async () => {
      off.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(services.disableGlobal).toHaveBeenCalledOnce();
    expect(services.enableGlobal).not.toHaveBeenCalled();
  });

  it("retries the owner Binance catalogue bootstrap after the Markets panel is reopened", async () => {
    const catalogSnapshot = {
      source: "binance_public_exchange_info" as const,
      requestCount: 1 as const,
      receivedAtMs: Date.now(),
      scannedSymbols: 1,
      eligibleSymbols: 1,
      rejectedRows: 0,
      instruments: [{ rawSymbol: "BTCUSDT", baseAsset: "BTC", quoteAsset: "USDT" }],
    };
    services.fetchInstruments
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([instrument]);
    services.fetchPublicCatalog
      .mockRejectedValueOnce(new Error("temporary browser network failure"))
      .mockResolvedValueOnce(catalogSnapshot);
    services.syncCatalog.mockResolvedValue({ syncedSymbols: ["BTCUSDT"], symbolCount: 1 });

    await act(async () => {
      root.render(
        <SpotMarketDataPanel
          httpApiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(services.fetchPublicCatalog).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("temporary browser network failure");

    await act(async () => {
      root.render(
        <SpotMarketDataPanel
          httpApiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive={false}
        />,
      );
      await Promise.resolve();
    });
    await act(async () => {
      root.render(
        <SpotMarketDataPanel
          httpApiBaseUrl="https://api.example.test"
          marketDataApiBaseUrl="https://market.example.test"
          isActive
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(services.fetchPublicCatalog).toHaveBeenCalledTimes(2);
    expect(services.syncCatalog).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("BTCUSDT · BINANCE");
  });

});
