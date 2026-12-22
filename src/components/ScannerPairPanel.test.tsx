import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({ user: null, getIdToken: vi.fn() }),
}));

import ScannerPairPanel from "./ScannerPairPanel";

describe("ScannerPairPanel", () => {
  it("renders a cache-only scanner and does not expose a feed activation control", () => {
    const markup = renderToStaticMarkup(
      <ScannerPairPanel apiBaseUrl="https://example.invalid" isActive />,
    );

    expect(markup).toContain("Scanner Pair");
    expect(markup).toContain("READ-ONLY");
    expect(markup).toContain("Refresh cache");
    expect(markup).toContain('aria-label="Base pair selector"');
    expect(markup).toContain('aria-label="Refresh cached pair data"');
    expect(markup).toContain('aria-label="Scan live Binance top of book"');
    expect(markup).toContain('role="status"');
    expect(markup).toContain("tidak mengaktifkan WebSocket atau upstream");
    expect(markup).not.toContain("STREAM ON");
    expect(markup).not.toContain("GLOBAL ON");
  });
});
