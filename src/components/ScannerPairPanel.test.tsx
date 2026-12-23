import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  user: null as { uid: string } | null,
  getIdToken: vi.fn(async () => "owner-token"),
}));

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => authState,
}));

import ScannerPairPanel from "./ScannerPairPanel";

describe("ScannerPairPanel", () => {
  beforeEach(() => {
    authState.user = null;
    authState.getIdToken.mockClear();
  });

  it("renders a cache-only scanner and does not expose a feed activation control", () => {
    const markup = renderToStaticMarkup(
      <ScannerPairPanel apiBaseUrl="https://example.invalid" marketDataApiBaseUrl="https://wss.example.invalid" isActive />,
    );

    expect(markup).toContain("Scanner Pair");
    expect(markup).toContain("FEED INTEGRITY");
    expect(markup).toContain("WAITING");
    expect(markup).toContain("READ-ONLY");
    expect(markup).toContain("Refresh cache");
    expect(markup).toContain('aria-label="Base pair selector"');
    expect(markup).toContain('aria-label="Refresh cached pair data"');
    expect(markup).toContain('aria-label="Scan up to 3000 USDT pairs"');
    expect(markup).toContain('aria-label="Auto-refresh Binance scanner every 15 seconds"');
    expect(markup).toContain('aria-label="Scanner ranking mode"');
    expect(markup).toContain("Spread terlebar");
    expect(markup).toContain("Imbalance absolut");
    expect(markup).toContain("Auto refresh 15 detik");
    expect(markup).toContain("Connect selected pair");
    expect(markup).toContain("Stop pair stream");
    expect(markup).toContain("Selected pair WSS");
    expect(markup).toContain('role="status"');
    expect(markup).toContain("tidak mengaktifkan WebSocket atau upstream");
    expect(markup).not.toContain("STREAM ON");
    expect(markup).not.toContain("GLOBAL ON");
  });

  it("offers an explicit owner catalog bootstrap without enabling any feed", () => {
    authState.user = { uid: "owner" };
    const markup = renderToStaticMarkup(
      <ScannerPairPanel apiBaseUrl="https://example.invalid" isActive />,
    );

    expect(markup).toContain('aria-label="Sync Binance Spot catalogue"');
    expect(markup).toContain("metadata instrumen");
    expect(markup).toContain("Feed dan WebSocket tetap OFF");
    expect(markup).not.toContain("STREAM ON");
    expect(authState.getIdToken).not.toHaveBeenCalled();
  });
});
