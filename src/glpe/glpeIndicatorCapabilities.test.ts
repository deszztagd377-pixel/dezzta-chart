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

  it("limits currently mapped FX, metals and index CFD source capability to BiQuote L1 context", () => {
    for (const assetClass of ["fx", "precious_metal", "index_cfd"] as const) {
      const mapped = getGlpeIndicatorCapabilitiesForAssetClass(assetClass);
      expect(mapped.map(item => item.id)).toEqual([25]);
      expect(mapped[0].nativeProviders[assetClass]).toEqual(["biquote"]);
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
