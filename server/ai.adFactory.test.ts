import { describe, expect, it, vi } from "vitest";
import {
  AD_PLATFORM_CONFIG,
  AD_STYLE_CONFIG,
  buildAdCreativePrompt,
  buildLocalFallbackAdCopy,
} from "./_core/aiAdCreativeFactory";
import { resolveProductImageAsBase64 } from "./_core/aiImageDesigner";

describe("Phase 2 — A2Z Ad Creative Factory & Cloud Product Resolution", () => {
  it("builds A2Z-branded ad creative prompts embedding real products, offer headline, price badge, and coupon", () => {
    const prompt = buildAdCreativePrompt({
      products: [
        { name: "Crea Power 60 Servings", brand: "Crea Power", price: 850, colorway: "60 سكوب" },
        { name: "Evolve Pre-Goat 365g", brand: "Evolve", price: 1300 },
      ],
      platformPreset: "ig_fb_feed_4_5",
      visualStyle: "cyber_blue_lightning",
      offerHeadline: "باقة القوة والطاقة",
      priceBadgeText: "1990 ج.م فقط",
      couponCode: "a2z10",
    });

    expect(prompt).toContain("A2Z NUTRITION");
    expect(prompt).toContain("4:5");
    expect(prompt).toContain("Crea Power 60 Servings");
    expect(prompt).toContain("Evolve Pre-Goat 365g");
    expect(prompt).toContain("باقة القوة والطاقة");
    expect(prompt).toContain("1990 ج.م فقط");
    expect(prompt).toContain("CODE: A2Z10");
    expect(prompt).toContain("cobalt-blue lightning");
  });

  it("supports all 4 social platform aspect ratios and 4 A2Z visual styles", () => {
    expect(AD_PLATFORM_CONFIG.ig_post_1_1.aspectRatio).toBe("1:1");
    expect(AD_PLATFORM_CONFIG.ig_fb_feed_4_5.aspectRatio).toBe("4:5");
    expect(AD_PLATFORM_CONFIG.story_reel_9_16.aspectRatio).toBe("9:16");
    expect(AD_PLATFORM_CONFIG.hero_banner_16_9.aspectRatio).toBe("16:9");
    expect(Object.keys(AD_STYLE_CONFIG)).toHaveLength(4);
  });

  it("generates complete Egyptian Arabic fallback ad copy pack with reel script and Egypt targeting", () => {
    const copy = buildLocalFallbackAdCopy({
      products: [{ name: "Crea Power 60", brand: "Crea Power", price: 850 }],
      offerHeadline: "أقوى كرياتين في مصر",
      couponCode: "CREA10",
    });

    expect(copy.shortCaptionAr).toContain("A2Z");
    expect(copy.shortCaptionAr).toContain("CREA10");
    expect(copy.longSalesCaptionAr).toContain("أقوى كرياتين في مصر");
    expect(copy.reelScript15sAr).toContain("Hook");
    expect(copy.targetAudienceEgyptAr).toContain("مصر");
    expect(copy.hashtags.length).toBeGreaterThanOrEqual(4);
  });

  it("resolves data URLs and blocks unsafe local/SSRF remote URLs safely", async () => {
    const dataRes = await resolveProductImageAsBase64(
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      null
    );
    expect(dataRes).not.toBeNull();
    expect(dataRes?.mimeType).toBe("image/png");

    // Must block localhost/private-network SSRF targets
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const blocked = await resolveProductImageAsBase64("https://127.0.0.1/secret.png", null);
    expect(blocked).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
