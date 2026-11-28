import { describe, expect, it } from "vitest";
import {
  EGYPT_GOVERNORATES,
  getGovernorateEta,
  getShippingFeeForCity,
  resolveShippingZone,
} from "@shared/egyptShipping";

describe("Phase 2 Egypt Governorate Shipping Zones", () => {
  const fees = { cairoGiza: 50, deltaCanal: 65, upperRedSea: 85 };

  it("covers all 27 Egyptian governorates with valid zones and ETAs", () => {
    expect(EGYPT_GOVERNORATES.length).toBe(27);
    for (const gov of EGYPT_GOVERNORATES) {
      expect(["cairo_giza", "delta_canal", "upper_redsea"]).toContain(gov.zone);
      expect(gov.eta.length).toBeGreaterThan(3);
    }
  });

  it("calculates accurate zone fees for Cairo/Giza, Delta/Alex, and Upper Egypt/Sinai", () => {
    expect(getShippingFeeForCity("القاهرة", fees)).toBe(50);
    expect(getShippingFeeForCity("الجيزة - الشيخ زايد", fees)).toBe(50);
    expect(getShippingFeeForCity("الإسكندرية", fees)).toBe(65);
    expect(getShippingFeeForCity("الدقهلية", fees)).toBe(65);
    expect(getShippingFeeForCity("أسوان", fees)).toBe(85);
    expect(getShippingFeeForCity("جنوب سيناء", fees)).toBe(85);
  });

  it("resolves Arabic spelling variations and provides ETAs", () => {
    expect(resolveShippingZone("القاهره")).toBe("cairo_giza");
    expect(resolveShippingZone("اسيوط")).toBe("upper_redsea");
    expect(getGovernorateEta("القاهرة")).toBe("24 - 48 ساعة");
    expect(getGovernorateEta("الأقصر")).toBe("3 - 5 أيام");
  });
});
