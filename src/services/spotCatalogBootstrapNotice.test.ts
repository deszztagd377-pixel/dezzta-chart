import { describe, expect, it } from "vitest";
import { getSpotCatalogBootstrapNotice } from "./spotCatalogBootstrapNotice";

describe("Binance Spot catalogue bootstrap notice", () => {
  it("shows a bounded actionable error when the authenticated catalogue sync fails", () => {
    expect(getSpotCatalogBootstrapNotice(new Error("HTTP 503: catalogue sync unavailable")))
      .toBe("Katalog Binance belum tersinkron: HTTP 503: catalogue sync unavailable");
  });

  it("shows a safe fallback for non-Error failures", () => {
    expect(getSpotCatalogBootstrapNotice({ token: "must-not-be-rendered" }))
      .toBe("Katalog Binance belum tersinkron: Permintaan sinkronisasi katalog gagal.");
  });

  it("redacts bearer and named secret values before displaying the failure", () => {
    const notice = getSpotCatalogBootstrapNotice(new Error("Bearer abc.def token=private-value"));
    expect(notice).not.toContain("abc.def");
    expect(notice).not.toContain("private-value");
    expect(notice).toContain("[REDACTED]");
  });

  it("bounds long provider error details before they reach the UI", () => {
    const notice = getSpotCatalogBootstrapNotice(new Error("x".repeat(500)));
    expect(notice.length).toBeLessThanOrEqual(240);
    expect(notice.startsWith("Katalog Binance belum tersinkron: ")).toBe(true);
  });
});
