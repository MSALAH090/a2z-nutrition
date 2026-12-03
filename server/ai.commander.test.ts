import { afterEach, describe, expect, it, vi } from "vitest";
import {
  compileAiProposal,
  signApprovalToken,
  verifyApprovalToken,
  type StoreSnapshotProduct,
} from "./_core/adminAiCommander";
import {
  generateOrEditAiImage,
  resetAiImageDesignerCache,
} from "./_core/aiImageDesigner";
import { ENV } from "./_core/env";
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
    expect(resetProp!.diffRows[0]?.after).toContain("A2Z");
  });

  it("compiles expanded executive permissions (products, bulk orders, reviews, CRM, suppliers, banners, settings, telegram) safely", () => {
    const productsById = makeSampleProducts();
    const homeConfig = parseHomeLayoutConfig(null);

    const prop = compileAiProposal({
      title: "خطة عمليات شاملة",
      summary: "اختبار جميع الصلاحيات الموسعة",
      rawActions: [
        {
          type: "create_product",
          name: "Nitro-Tech Ripped 1.8kg",
          brand: "MuscleTech",
          category: "بروتين",
          description: "واي بروتين معزول مع تركيبة تنشيف عالية النقاء.",
          price: 3600,
          costPrice: 2700,
          stock: 12,
        },
        {
          type: "update_product_details",
          items: [{ productId: 1, description: "كرياتين ميكرونايزد فائق النقاء للأداء القصوى." }],
        },
        {
          type: "delete_product",
          productId: 3,
          reason: "نفد من المورد",
        },
        {
          type: "bulk_update_order_status",
          orderIds: [101, 102, 103],
          newStatus: "confirmed",
        },
        {
          type: "update_order_details",
          orderId: 101,
          shippingCity: "الجيزة",
          shippingAddress: "الشيخ زايد الحي السابع",
        },
        {
          type: "create_manual_order",
          customerName: "أحمد طارق",
          customerPhone: "01012345678",
          city: "القاهرة",
          address: "مدينة نصر شارع عباس العقاد",
          items: [{ productId: 1, quantity: 2, size: "عبوة واحدة" }],
        },
        {
          type: "moderate_reviews",
          items: [{ reviewId: 10, action: "approve" }, { reviewId: 11, action: "delete" }],
        },
        {
          type: "update_customer_crm",
          phone: "01012345678",
          customerName: "أحمد طارق",
          isVip: true,
          notes: "عميل دائم",
        },
        {
          type: "create_supplier",
          name: "شركة النيل للمكملات",
          phone: "01099887766",
        },
        {
          type: "record_supplier_payment",
          supplierId: 1,
          amount: 10000,
        },
        {
          type: "create_purchase_invoice",
          supplierId: 1,
          paidAmount: 14000,
          items: [{ productId: 1, quantity: 20, unitCost: 700, expiryDate: "2028-06-01" }],
        },
        {
          type: "delete_expense",
          expenseId: "exp-1",
          title: "مصروف مكرر",
        },
        {
          type: "update_opening_capital",
          openingCapital: 250000,
        },
        {
          type: "update_category_banners",
          overrides: { protein: "/uploads/ai-protein-8k.jpg", creatine: null },
        },
        {
          type: "update_store_settings",
          whatsappNumber: "201012345678",
          instapayNumber: "sole@instapay",
        },
        {
          type: "send_telegram_alert",
          message: "ملخص اليوم: 12 طلب جديد بصافي ربح 9,400 ج.م",
        },
      ],
      productsById,
      coupons: [],
      homeConfig,
      settings: {},
    });

    expect(prop).not.toBeNull();
    expect(prop!.actions.length).toBe(16);
    expect(prop!.marginWarnings.some((w) => w.includes("حذف منتج"))).toBe(true);
    expect(
      verifyApprovalToken(prop!.proposalId, prop!.actions, prop!.issuedAt, prop!.approvalToken).valid
    ).toBe(true);
  });

  it("sanitizes categoryBannerOverrides inside parseHomeLayoutConfig and strips unsafe URLs", () => {
    const parsed = parseHomeLayoutConfig(
      JSON.stringify({
        categoryBannerOverrides: {
          protein: "/uploads/new-protein-banner.jpg",
          creatine: "javascript:alert(1)",
          unknown_slot: "/uploads/ignored.jpg",
        },
      })
    );
    expect(parsed.categoryBannerOverrides).toEqual({
      protein: "/uploads/new-protein-banner.jpg",
    });
  });

  it("compiles bulk selling + purchase (costPrice) updates in one batch with accurate margin & profit shield", () => {
    const productsById = makeSampleProducts();
    const homeConfig = parseHomeLayoutConfig(null);
    const prop = compileAiProposal({
      title: "تحديث قائمة أسعار الشراء والبيع دفعة واحدة",
      summary: "تحديث سعر الشراء وسعر البيع لمنتجين من كشف المورد",
      rawActions: [
        {
          type: "update_product_prices",
          reason: "تحديث كشف الأسعار الشهري",
          items: [
            // Product 1: new cost 1400, new price 2200 => profit 800 (36% margin, healthy!)
            { productId: 1, newPrice: 2200, newCompareAtPrice: null, newCostPrice: 1400 },
            // Product 2: new cost 1100, new price 1050 => loss -50 against NEW cost!
            { productId: 2, newPrice: 1050, newCompareAtPrice: null, newCostPrice: 1100 },
          ],
        },
      ],
      productsById,
      coupons: [],
      homeConfig,
      settings: {},
    });

    expect(prop).not.toBeNull();
    expect(prop!.actions).toHaveLength(1);
    const act = prop!.actions[0];
    expect(act.type).toBe("update_product_prices");
    if (act.type === "update_product_prices") {
      expect(act.items[0].newCostPrice).toBe(1400);
      expect(act.items[1].newCostPrice).toBe(1100);
    }
    expect(prop!.diffRows).toHaveLength(2);
    expect(prop!.diffRows[0].field).toContain("سعر الشراء");
    expect(prop!.diffRows[0].delta).toContain("36%");
    expect(prop!.diffRows[0].warning).toBeUndefined();
    expect(prop!.diffRows[1].warning).toContain("خسارة");
    expect(prop!.marginWarnings.length).toBe(1);
    expect(prop!.financialImpactSummary).toContain("تكلفة المخزون");
    expect(
      verifyApprovalToken(prop!.proposalId, prop!.actions, prop!.issuedAt, prop!.approvalToken).valid
    ).toBe(true);
  });

  it("compiles Phase 3 quick cash POS orders without phone/address, supports fuzzy name + flavor + customUnitPrice & margin shield", () => {
    const productsById = makeSampleProducts();
    const homeConfig = parseHomeLayoutConfig(null);
    const prop = compileAiProposal({
      title: "بيع سريع كاش وخصم فوري من المخزون",
      summary: "تسجيل بيع مباشر لـ 2 علبة كرياتين بسعر مخصص مع خصم المخزون",
      rawActions: [
        {
          type: "create_manual_order",
          // No phone or address provided -> quick walk-in cash sale!
          customerName: "كابتن يوسف",
          items: [
            // Fuzzy name lookup + flavor + custom unit price below cost triggers Margin Guardrail
            { productName: "Creatine", quantity: 2, flavor: "تفاح أخضر", customUnitPrice: 600 },
          ],
        },
      ],
      productsById,
      coupons: [],
      homeConfig,
      settings: {},
    });

    expect(prop).not.toBeNull();
    expect(prop!.actions).toHaveLength(1);
    const act = prop!.actions[0];
    expect(act.type).toBe("create_manual_order");
    if (act.type === "create_manual_order") {
      expect(act.isQuickCashSale).toBe(true);
      expect(act.status).toBe("delivered");
      expect(act.items[0].productId).toBe(1);
      expect(act.items[0].size).toContain("تفاح أخضر");
      expect(act.items[0].customUnitPrice).toBe(600);
    }
    expect(prop!.diffRows[0].delta).toContain("مخزون 15←13");
    expect(prop!.marginWarnings.some((w) => w.includes("درع الأرباح"))).toBe(true);
    expect(
      verifyApprovalToken(prop!.proposalId, prop!.actions, prop!.issuedAt, prop!.approvalToken).valid
    ).toBe(true);
  });

  it("compiles Phase 3 replace_order_item swap action with stock delta and HMAC signing", () => {
    const productsById = makeSampleProducts();
    const homeConfig = parseHomeLayoutConfig(null);
    const prop = compileAiProposal({
      title: "استبدال صنف في طلب #55",
      summary: "تبديل الكرياتين بواي بروتين مع تحديث المخزون والإجمالي",
      rawActions: [
        {
          type: "replace_order_item",
          orderId: 55,
          oldProductId: 1,
          newProductName: "Whey",
          newQuantity: 1,
          newFlavor: "شوكولاتة",
          reason: "العميل طلب تغيير المنتج",
        },
      ],
      productsById,
      coupons: [],
      homeConfig,
      settings: {},
    });

    expect(prop).not.toBeNull();
    expect(prop!.actions).toHaveLength(1);
    const act = prop!.actions[0];
    expect(act.type === "replace_order_item").toBe(true);
    if (act.type === "replace_order_item") {
      expect(act.orderId).toBe(55);
      expect(act.oldProductId).toBe(1);
      expect(act.newProductId).toBe(2);
      expect(act.newSize).toContain("شوكولاتة");
    }
    expect(prop!.diffRows[0].entity).toContain("#55");
    expect(
      verifyApprovalToken(prop!.proposalId, prop!.actions, prop!.issuedAt, prop!.approvalToken).valid
    ).toBe(true);
  });
});

describe("AI Image Designer — Generation, Multi-Turn Conversational Editing & Fallbacks", () => {
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevForgeUrl = ENV.forgeApiUrl;
  const prevForgeKey = ENV.forgeApiKey;

  afterEach(() => {
    vi.restoreAllMocks();
    resetAiImageDesignerCache();
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    ENV.forgeApiUrl = prevForgeUrl;
    ENV.forgeApiKey = prevForgeKey;
  });

  it("generates artwork with Gemini Nano Banana 2.1 and chains multi-turn surgical edits via previous_interaction_id", async () => {
    process.env.GEMINI_API_KEY = "AIzaSyDesignerTestKey123456";
    ENV.forgeApiUrl = "";
    ENV.forgeApiKey = "";

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "inter_nb21_turn1",
            output_image: {
              data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ",
              mime_type: "image/png",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "inter_nb21_turn2",
            output_image: {
              data: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0k",
              mime_type: "image/png",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    // Turn 1: Create 16:9 cinematic banner
    const created = await generateOrEditAiImage({
      mode: "generate",
      prompt: "بانر سينمائي 8K للكرياتين مع برق أزرق وصخر أسود",
      aspectRatio: "16:9",
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.image.engine).toBe("Gemini Nano Banana 2.1");
    expect(created.image.interactionId).toBe("inter_nb21_turn1");
    expect(created.image.aspectRatio).toBe("16:9");

    const turn1Body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(turn1Body.model).toBe("gemini-nano-banana-2.1");
    expect(turn1Body.store).toBe(true);
    expect(turn1Body.response_format.aspect_ratio).toBe("16:9");

    // Turn 2: Surgical conversational edit ("شيل العلبة اللي ع اليمين")
    const edited = await generateOrEditAiImage({
      mode: "edit",
      prompt: "شيل العلبة اللي على اليمين من الصورة ونضّف الخلفية مكانها",
      aspectRatio: "16:9",
      previousInteractionId: created.image.interactionId,
      sourceImage: {
        base64: created.image.base64,
        mimeType: created.image.mimeType,
      },
    });

    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.image.mode).toBe("edit");
    expect(edited.image.interactionId).toBe("inter_nb21_turn2");

    const turn2Body = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(turn2Body.previous_interaction_id).toBe("inter_nb21_turn1");
  });

  it("falls back automatically to Forge MODEL_GPT_IMAGE_2 when Gemini hits Free Tier 429 limit:0", async () => {
    process.env.GEMINI_API_KEY = "AIzaSyFreeTierImageKey999";
    ENV.forgeApiUrl = "https://forge.example.test";
    ENV.forgeApiKey = "forge-secret-token";

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "limit: 0" },
          }),
          { status: 429 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            image: {
              b64Json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ",
              mimeType: "image/png",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const res = await generateOrEditAiImage({
      mode: "edit",
      prompt: "شيل العلبة اليمين",
      sourceImage: { base64: "ZmFrZQ==", mimeType: "image/jpeg" },
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.image.engine).toBe("GPT Image 2");
    const forgeBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(forgeBody.model).toBe("MODEL_GPT_IMAGE_2");
    expect(forgeBody.original_images.length).toBe(1);
  });
});
