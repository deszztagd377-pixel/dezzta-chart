import { describe, expect, it } from "vitest";
import {
  GLPE_INDICATOR_CAPABILITIES,
  getGlpeIndicatorCapability,
  getGlpeIndicatorCapabilitiesForAssetClass,
  hasNativeGlpeIndicatorInputs,
} from "./glpeIndicatorCapabilities";

describe("GLPE 25-indicator capability registry", () => {
  it("preserves exactly the 25 fixed indicator identities in order", () => {
    expect(GLPE_INDICATOR_CAPABILITIES.map(item => item.id)).toEqual(
      Array.from({ length: 25 }, (_, index) => index + 1),
    );
    expect(new Set(GLPE_INDICATOR_CAPABILITIES.map(item => item.name)).size).toBe(25);
  });

  it("keeps source input availability separate from calculation implementation status", () => {
    expect(hasNativeGlpeIndicatorInputs(11, "crypto")).toBe(true);
    expect(getGlpeIndicatorCapability(11)?.calculationStatus).toBe("UNVERIFIED");
    expect(getGlpeIndicatorCapability(3)?.calculationStatus).toBe("UNAVAILABLE");
    expect(getGlpeIndicatorCapability(25)?.calculationStatus).toBe("UNAVAILABLE");
  });

  it("does not claim BiQuote indicative quotes are executed trade inputs", () => {
    for (const id of [3, 4, 5, 6, 14, 18, 19, 20, 21, 24]) {
      const capability = getGlpeIndicatorCapability(id);
      expect(capability?.nativeProviders.crypto).not.toContain("biquote");
      expect(hasNativeGlpeIndicatorInputs(id, "fx")).toBe(false);
    }
  });

  it("preserves all 25 indicators for FX, metals and index CFD, marking unsupported inputs explicitly", () => {
    for (const assetClass of ["fx", "precious_metal", "index_cfd"] as const) {
      const mapped = getGlpeIndicatorCapabilitiesForAssetClass(assetClass);
      expect(mapped.map(item => item.id)).toEqual(
        Array.from({ length: 25 }, (_, index) => index + 1),
      );
      const multiProvider = mapped.find(item => item.id === 25);
      const expectedProviders = assetClass === "fx" ? ["biquote"] : [];
      expect(multiProvider?.nativeProviders[assetClass] ?? []).toEqual(expectedProviders);
      expect(multiProvider?.availableProviders).toEqual(expectedProviders);
      expect(multiProvider?.hasNativeInputs).toBe(assetClass === "fx");
      for (const id of Array.from({ length: 24 }, (_, index) => index + 1)) {
        expect(mapped.find(item => item.id === id)?.nativeProviders[assetClass] ?? []).toEqual([]);
        expect(mapped.find(item => item.id === id)?.availableProviders).toEqual([]);
        expect(mapped.find(item => item.id === id)?.hasNativeInputs).toBe(false);
      }
    }
  });

  it("does not claim BIQUOTE coverage for XAUUSD metals or index CFD", () => {
    expect(hasNativeGlpeIndicatorInputs(25, "fx")).toBe(true);
    expect(hasNativeGlpeIndicatorInputs(25, "precious_metal")).toBe(false);
    expect(hasNativeGlpeIndicatorInputs(25, "index_cfd")).toBe(false);
  });

  it("returns the complete 25-indicator registry for every supported asset class", () => {
    for (const assetClass of ["crypto", "fx", "precious_metal", "index_cfd"] as const) {
      expect(getGlpeIndicatorCapabilitiesForAssetClass(assetClass)).toHaveLength(25);
    }
  });

  it("keeps unsupported liquidation and MBO capabilities unavailable outside mapped crypto venues", () => {
    expect(hasNativeGlpeIndicatorInputs(10, "crypto")).toBe(true);
    expect(hasNativeGlpeIndicatorInputs(10, "fx")).toBe(false);
    expect(hasNativeGlpeIndicatorInputs(11, "precious_metal")).toBe(false);
    expect(getGlpeIndicatorCapability(12)?.nativeProviders).toEqual({});
  });

  it("returns null for unknown or invalid indicator identifiers", () => {
    expect(getGlpeIndicatorCapability(0)).toBeNull();
    expect(getGlpeIndicatorCapability(26)).toBeNull();
    expect(getGlpeIndicatorCapability(1.5)).toBeNull();
  });
});
