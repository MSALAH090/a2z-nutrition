import { describe, expect, it } from "vitest";
import {
  compileAiProposal,
  signApprovalToken,
  verifyApprovalToken,
  type StoreSnapshotProduct,
} from "./_core/adminAiCommander";
import { parseHomeLayoutConfig } from "./db";
import {
  buildSeasonalCampaignPreset,
  computeActiveBundleDiscount,
  isCampaignCurrentlyActive,
  type AiCommanderAction,
} from "../shared/aiCommanderTypes";

function makeSampleProducts(): Map<number, StoreSnapshotProduct> {
  const list: StoreSnapshotProduct[] = [
    {
      id: 1,
      name: "Platinum Creatine 300g",
      brand: "Optimum Nutrition",
      category: "كرياتين",
      slug: "platinum-creatine",
      price: 1000,
      compareAtPrice: null,
      costPrice: 700,
      stock: 15,
      isBestSeller: 1,
      isNew: 0,
      unitProfit: 300,
      marginPct: 30,
      soldUnits: 20,
      soldRevenue: 20000,
    },
    {
      id: 2,
      name: "Gold Standard Whey 2kg",
      brand: "Optimum Nutrition",
      category: "بروتين",
      slug: "gold-standard-whey-2kg",
      price: 3800,
      compareAtPrice: null,
      costPrice: 2800,
      stock: 8,
      isBestSeller: 1,
      isNew: 0,
      unitProfit: 1000,
      marginPct: 26,
      soldUnits: 12,
      soldRevenue: 45600,
    },
    {
      id: 3,
      name: "BCAA Recovery Pro",
      brand: "SOLE",
      category: "أحماض أمينية واستشفاء",
      slug: "bcaa-recovery",
      price: 1200,
      compareAtPrice: null,
      costPrice: 800,
      stock: 10,
      isBestSeller: 0,
      isNew: 1,
      unitProfit: 400,
      marginPct: 33,
      soldUnits: 6,
      soldRevenue: 7200,
    },
  ];
  return new Map(list.map((p) => [p.id, p]));
}

describe("SOLE AI Commander — Approval Gate, Margin Guardrail & Campaigns", () => {
  it("verifies untampered HMAC approval tokens and rejects tampered or expired plans", () => {
    const actions: AiCommanderAction[] = [
      {
        type: "update_product_prices",
        reason: "رفع الكرياتين 10%",
        items: [{ productId: 1, newPrice: 1100, newCompareAtPrice: null }],
      },
    ];
    const issuedAt = Date.now();
    const token = signApprovalToken("prop_test123", actions, issuedAt);

    expect(verifyApprovalToken("prop_test123", actions, issuedAt, token, issuedAt + 1000).valid).toBe(
      true
    );

    // Tampered price MUST be rejected
    const tampered: AiCommanderAction[] = [
      {
        type: "update_product_prices",
        reason: "رفع الكرياتين 10%",
        items: [{ productId: 1, newPrice: 1, newCompareAtPrice: null }],
      },
    ];
    expect(verifyApprovalToken("prop_test123", tampered, issuedAt, token, issuedAt + 1000).valid).toBe(
      false
    );

    // Expired proposal (>30m) MUST be rejected
    expect(
      verifyApprovalToken("prop_test123", actions, issuedAt, token, issuedAt + 31 * 60 * 1000).valid
    ).toBe(false);

    // Forged token MUST be rejected
    expect(
      verifyApprovalToken("prop_test123", actions, issuedAt, "deadbeef".repeat(8), issuedAt + 1000).valid
    ).toBe(false);
  });

  it("triggers Margin Guardrail warnings whenever a discount drops price below costPrice", () => {
    const productsById = makeSampleProducts();
    const homeConfig = parseHomeLayoutConfig(null);

    const dangerousProposal = compileAiProposal({
      title: "خصم ضخم على الكرياتين",
      summary: "تخفيض سعر الكرياتين تحت التكلفة",
      rawActions: [
        {
          type: "update_product_prices",
          reason: "تصفية",
          items: [{ productId: 1, newPrice: 650, newCompareAtPrice: 1000 }],
        },
      ],
      productsById,
      coupons: [],
      homeConfig,
      settings: {},
    });

    expect(dangerousProposal).not.toBeNull();
    expect(dangerousProposal!.marginWarnings.length).toBeGreaterThan(0);
    expect(dangerousProposal!.diffRows[0]?.warning).toContain("خسارة");
    expect(
      verifyApprovalToken(
        dangerousProposal!.proposalId,
        dangerousProposal!.actions,
        dangerousProposal!.issuedAt,
        dangerousProposal!.approvalToken
      ).valid
    ).toBe(true);
  });

  it("compiles a custom mass bundle with 10% discount, net profit calculation, and matching coupon", () => {
    const productsById = makeSampleProducts();
    const homeConfig = parseHomeLayoutConfig(null);

    const bundleProposal = compileAiProposal({
      title: "باقة الضخامة الذهبية - خصم 10%",
      summary: "واي + كرياتين + BCAA بخصم 10%",
      rawActions: [
        {
          type: "configure_bundle",
          bundleTitle: "باقة الضخامة القصوى",
          bundleSubtitle: "واي أيزوليت + كرياتين نقي + BCAA استشفاء",
          bundleDiscountPct: 10,
          productIds: [1, 2, 3],
          createMatchingCouponCode: "MASS10",
        },
      ],
      productsById,
      coupons: [],
      homeConfig,
      settings: {},
    });

    expect(bundleProposal).not.toBeNull();
    expect(bundleProposal!.marginWarnings).toEqual([]);
    // Orig total = 6000, 10% off = 5400, Cost = 4300, Profit = 1100 (20%)
    expect(bundleProposal!.financialImpactSummary).toContain("5,400");
    expect(bundleProposal!.financialImpactSummary).toContain("1,100");
    expect(bundleProposal!.diffRows.length).toBe(2); // Bundle + Coupon
  });

  it("parses seasonal campaign & bundle discount in home_layout_config and auto-expires past endsAt", () => {
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const pastIso = new Date(Date.now() - 3600_000).toISOString();

    const parsedFuture = parseHomeLayoutConfig(
      JSON.stringify({
        bundleDiscountPct: 15,
        bundleSubtitle: "وفر أكثر مع باقة الضخامة",
        campaign: {
          enabled: true,
          theme: "black_friday",
          announcementText: "عروض البلاك فرايدي",
          promoCouponCode: "bf20",
          endsAt: futureIso,
        },
      })
    );
    expect(parsedFuture.bundleDiscountPct).toBe(15);
    expect(parsedFuture.campaign?.promoCouponCode).toBe("BF20");
    expect(isCampaignCurrentlyActive(parsedFuture.campaign)).toBe(true);

    const parsedExpired = parseHomeLayoutConfig(
      JSON.stringify({
        campaign: {
          enabled: true,
          theme: "black_friday",
          endsAt: pastIso,
        },
      })
    );
    expect(isCampaignCurrentlyActive(parsedExpired.campaign)).toBe(false);
  });

  it("computes real automatic bundle discount at checkout only when full bundle items are present", () => {
    const homeCfg = {
      showBundle: true,
      homeBundleIds: [1, 2, 3],
      bundleDiscountPct: 10,
      bundleTitle: "باقة الضخامة القصوى",
    };

    // Full 1x bundle in cart -> 10% of (1000 + 3800 + 1200) = 600 EGP
    const fullMatch = computeActiveBundleDiscount(
      [
        { productId: 1, quantity: 1, unitPrice: 1000 },
        { productId: 2, quantity: 1, unitPrice: 3800 },
        { productId: 3, quantity: 1, unitPrice: 1200 },
      ],
      homeCfg
    );
    expect(fullMatch.bundleSets).toBe(1);
    expect(fullMatch.discountAmount).toBe(600);

    // 2x complete bundle sets -> 1200 EGP
    const doubleMatch = computeActiveBundleDiscount(
      [
        { productId: 1, quantity: 2, unitPrice: 1000 },
        { productId: 2, quantity: 2, unitPrice: 3800 },
        { productId: 3, quantity: 3, unitPrice: 1200 },
      ],
      homeCfg
    );
    expect(doubleMatch.bundleSets).toBe(2);
    expect(doubleMatch.discountAmount).toBe(1200);

    // Missing product #3 -> 0 discount
    const incomplete = computeActiveBundleDiscount(
      [
        { productId: 1, quantity: 1, unitPrice: 1000 },
        { productId: 2, quantity: 1, unitPrice: 3800 },
      ],
      homeCfg
    );
    expect(incomplete.discountAmount).toBe(0);
  });

  it("compiles Phase 2 coupon deletion, product flags, and order status updates cleanly", () => {
    const productsById = makeSampleProducts();
    const homeConfig = parseHomeLayoutConfig(null);

    const prop = compileAiProposal({
      title: "إجراءات مرحلة 2 متقدمة",
      summary: "حذف كوبون + تحديث شارات منتج + تأكيد طلب",
      rawActions: [
        { type: "delete_coupon", couponId: 9, code: "OLD10" },
        { type: "update_product_flags", items: [{ productId: 3, isBestSeller: true, isNew: false }] },
        { type: "update_order_status", orderId: 105, newStatus: "confirmed" },
      ],
      productsById,
      coupons: [
        {
          id: 9,
          code: "OLD10",
          discountPercent: 10,
          isActive: 1,
          currentUses: 0,
          maxUses: null,
          minOrderAmount: null,
          maxDiscountAmount: null,
        },
      ],
      homeConfig,
      settings: {},
    });

    expect(prop).not.toBeNull();
    expect(prop!.actions.length).toBe(3);
    expect(prop!.diffRows.length).toBe(3);
  });

  it("generates all 5 Phase 3 seasonal campaign presets with valid countdowns, coupons, and homepage diff", () => {
    const productsById = makeSampleProducts();
    const homeConfig = parseHomeLayoutConfig(null);
    const themes = ["black_friday", "ramadan_gold", "summer_ember", "flash_sale", "platinum_noir"] as const;

    for (const theme of themes) {
      const preset = buildSeasonalCampaignPreset(theme, { discountPercent: 15, durationHours: 72 });
      expect(preset.campaign.enabled).toBe(true);
      expect(preset.campaign.theme).toBe(theme);
      expect(isCampaignCurrentlyActive(preset.campaign)).toBe(true);
      expect(preset.suggestedCouponCode.length).toBeGreaterThanOrEqual(4);

      const prop = compileAiProposal({
        title: `تفعيل حملة ${theme}`,
        summary: "تحديث الواجهة الرئيسية",
        rawActions: [{ type: "update_home_campaign", campaign: preset.campaign }],
        productsById,
        coupons: [],
        homeConfig,
        settings: {},
      });
      expect(prop).not.toBeNull();
      expect(prop!.campaignPreview?.theme).toBe(theme);
      expect(prop!.campaignPreview?.replaceHero360).toBe(true);
      expect(prop!.campaignPreview?.featuredProductIds?.length).toBeGreaterThan(0);
    }

    const withHeroImg = parseHomeLayoutConfig(
      JSON.stringify({
        campaign: {
          enabled: true,
          theme: "black_friday",
          heroImageUrl: "/uploads/campaign-bf.jpg",
          replaceHero360: true,
          featuredProductIds: [1, 2, 3],
        },
      })
    );
    expect(withHeroImg.campaign?.heroImageUrl).toBe("/uploads/campaign-bf.jpg");
    expect(withHeroImg.campaign?.replaceHero360).toBe(true);
    expect(withHeroImg.campaign?.featuredProductIds).toEqual([1, 2, 3]);

    const resetProp = compileAiProposal({
      title: "إرجاع التصميم الأصلي",
      summary: "إلغاء الحملة",
      rawActions: [{ type: "update_home_campaign", resetToDefault: true }],
      productsById,
      coupons: [],
      homeConfig,
      settings: {},
    });
    expect(resetProp).not.toBeNull();
    expect(resetProp!.diffRows[0]?.after).toContain("SOLE");
  });
});
