import { describe, expect, it } from "vitest";
import {
  buildMarketPricingStrategy,
  sanitizeCompetitorQuotes,
} from "./_core/aiMarketPriceRadar";

describe("Phase 1 — Live Egypt Market Price Radar", () => {
  it("computes min, max, average, median and 3 ascending profitable tiers", () => {
    const res = buildMarketPricingStrategy({
      prices: [820, 900, 950, 1100],
      costPriceEgp: 620,
      currentPriceEgp: 850,
    });

    expect(res.minPriceEgp).toBe(820);
    expect(res.maxPriceEgp).toBe(1100);
    expect(res.avgPriceEgp).toBe(945); // rounded to nearest 5 EGP
    expect(res.recommendations).toHaveLength(3);

    const [comp, bal, lux] = res.recommendations;
    expect(comp.tier).toBe("competitive");
    expect(bal.tier).toBe("balanced");
    expect(lux.tier).toBe("luxury_anchor");

    // Must never recommend below cost floor and must stay ordered ascending
    expect(comp.priceEgp).toBeGreaterThan(620);
    expect(bal.priceEgp).toBeGreaterThan(comp.priceEgp);
    expect(lux.priceEgp).toBeGreaterThan(bal.priceEgp);
    expect(lux.compareAtPriceEgp).toBeGreaterThan(lux.priceEgp);

    // Profit & margin metrics accurately calculated
    expect(bal.netProfitEgp).toBe(bal.priceEgp - 620);
    expect(bal.marginPct).toBeGreaterThan(15);
    expect(res.positionVerdictAr).toContain("تنافسي");
  });

  it("enforces wholesale cost floor even when competitors undercut cost", () => {
    const res = buildMarketPricingStrategy({
      prices: [500, 550, 600],
      costPriceEgp: 700,
      currentPriceEgp: 1200,
    });

    for (const tier of res.recommendations) {
      expect(tier.priceEgp).toBeGreaterThanOrEqual(795); // >= 1.14x cost
      expect(tier.netProfitEgp!).toBeGreaterThan(0);
    }
    expect(res.positionVerdictAr).toContain("أغلى من أعلى منافس");
  });

  it("flags underpriced store items when current price is below cheapest competitor", () => {
    const res = buildMarketPricingStrategy({
      prices: [1200, 1350, 1500],
      costPriceEgp: 800,
      currentPriceEgp: 990,
    });

    expect(res.positionVerdictAr).toContain("أقل من أرخص منافس");
  });

  it("sanitizes, deduplicates, sorts competitor quotes and attaches matching grounded URLs", () => {
    const quotes = sanitizeCompetitorQuotes(
      [
        { storeName: "IFIT Egypt", priceEgp: 1150, productTitle: "Crea Power 60" },
        { storeName: "Max Muscle", priceEgp: 980, productTitle: "Crea Power 60s", url: "https://maxmuscle.eg/p/1" },
        { storeName: "Max Muscle", priceEgp: 980, productTitle: "Duplicate" },
        { storeName: "Bad Store", priceEgp: 5, productTitle: "Invalid outlier" },
        { storeName: "Bad Script", priceEgp: 1000, url: "javascript:alert(1)" },
      ],
      [
        { title: "IFIT Egypt Store - Creatine", url: "https://ifitegypt.com/crea-power" },
      ]
    );

    expect(quotes).toHaveLength(3);
    expect(quotes[0].storeName).toBe("Max Muscle");
    expect(quotes[0].priceEgp).toBe(980);
    expect(quotes[1].storeName).toBe("Bad Script");
    expect(quotes[1].url).toBeNull(); // unsafe javascript: stripped
    expect(quotes[2].storeName).toBe("IFIT Egypt");
    expect(quotes[2].url).toBe("https://ifitegypt.com/crea-power"); // matched from grounded sources!
  });
});
