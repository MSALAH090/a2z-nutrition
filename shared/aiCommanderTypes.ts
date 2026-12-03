export type HomeCampaignThemeId =
  | "default"
  | "black_friday"
  | "ramadan_gold"
  | "summer_ember"
  | "flash_sale"
  | "platinum_noir";

export interface HomeCampaignConfig {
  enabled: boolean;
  theme: HomeCampaignThemeId;
  announcementText?: string;
  badgeText?: string;
  heroHeadline?: string;
  heroHighlight?: string;
  heroSubtitle?: string;
  heroCtaLabel?: string;
  heroCtaHref?: string;
  discountBadge?: string;
  promoBannerTitle?: string;
  promoBannerSubtitle?: string;
  promoCouponCode?: string;
  /** Real campaign poster image URL displayed IN PLACE OF the 360° spinning jar on Home Hero */
  heroImageUrl?: string | null;
  /** When true (default when heroImageUrl is set), replaces HeroProduct360 on Home while campaign is active */
  replaceHero360?: boolean;
  /** Optional product IDs highlighted visually inside the campaign poster */
  featuredProductIds?: number[];
  /** Optional ISO timestamp when the seasonal campaign automatically expires back to default SOLE theme */
  endsAt?: string | null;
}

export type HomeLayoutConfig = {
  heroProductId: number | null;
  homeBestSellerIds: number[] | null;
  homeNewArrivalIds: number[] | null;
  homeBundleIds: number[] | null;
  hiddenFromHomeIds: number[];
  showCategories: boolean;
  showBestSellers: boolean;
  showBundle: boolean;
  showNewArrivals: boolean;
  showTrustBanner: boolean;
  showNewsletter: boolean;
  bundleTitle: string;
  bundleSubtitle?: string;
  /** Optional percentage discount (0..60) applied to the featured Home bundle */
  bundleDiscountPct?: number;
  /** Optional seasonal/promotional homepage campaign design */
  campaign?: HomeCampaignConfig | null;
  /** Optional custom AI-generated banner image URLs per SoleLabShowcase category id (protein, preworkout, creatine, vitamins, gear) */
  categoryBannerOverrides?: Record<string, string>;
};

export function isCampaignCurrentlyActive(
  campaign?: HomeCampaignConfig | null,
  nowMs: number = Date.now()
): boolean {
  if (!campaign || !campaign.enabled) return false;
  if (campaign.endsAt) {
    const end = new Date(campaign.endsAt).getTime();
    if (Number.isFinite(end) && end <= nowMs) return false;
  }
  return true;
}

/**
 * Shared authoritative bundle discount calculator used identically by Checkout UI AND
 * server `orders.create` (and recorded in CPA accounting P&L!).
 * Automatically triggers when a cart/order contains ALL products of the active featured Home bundle.
 */
export function computeActiveBundleDiscount(
  items: Array<{ productId: number; quantity: number; unitPrice: number }>,
  homeConfig?: Pick<HomeLayoutConfig, "showBundle" | "homeBundleIds" | "bundleDiscountPct" | "bundleTitle"> | null
): {
  discountAmount: number;
  bundleSets: number;
  discountPercent: number;
  bundleTitle: string;
} {
  const empty = {
    discountAmount: 0,
    bundleSets: 0,
    discountPercent: 0,
    bundleTitle: homeConfig?.bundleTitle || "",
  };
  if (!homeConfig || homeConfig.showBundle === false) return empty;
  const pct = Math.max(0, Math.min(60, Math.round(Number(homeConfig.bundleDiscountPct ?? 0))));
  const bundleIds = Array.from(
    new Set((homeConfig.homeBundleIds ?? []).map((id) => Number(id)).filter((id) => id > 0))
  );
  if (pct <= 0 || bundleIds.length < 2) return empty;

  const qtyByProduct = new Map<number, number>();
  const unitPriceByProduct = new Map<number, number>();
  for (const item of items) {
    const pid = Number(item.productId);
    const qty = Math.max(0, Math.floor(Number(item.quantity)));
    if (pid <= 0 || qty <= 0) continue;
    qtyByProduct.set(pid, (qtyByProduct.get(pid) ?? 0) + qty);
    if (!unitPriceByProduct.has(pid) || item.unitPrice < (unitPriceByProduct.get(pid) ?? Infinity)) {
      unitPriceByProduct.set(pid, Math.max(0, Number(item.unitPrice)));
    }
  }

  let bundleSets = Infinity;
  let oneSetPrice = 0;
  for (const bid of bundleIds) {
    const availableQty = qtyByProduct.get(bid) ?? 0;
    if (availableQty <= 0) return empty;
    bundleSets = Math.min(bundleSets, availableQty);
    oneSetPrice += unitPriceByProduct.get(bid) ?? 0;
  }

  if (!Number.isFinite(bundleSets) || bundleSets <= 0 || oneSetPrice <= 0) return empty;
  const discountAmount = Math.round((oneSetPrice * bundleSets * pct) / 100);
  return {
    discountAmount,
    bundleSets,
    discountPercent: pct,
    bundleTitle: homeConfig.bundleTitle || "باقة النخبة",
  };
}

export type AiOrderStatus =
  | "pending"
  | "awaiting_payment"
  | "confirmed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "returned";

export type AiCategoryBannerId = "protein" | "massgainer" | "preworkout" | "creatine" | "vitamins" | "gear";

export type AiDesignAspectRatio = "4:5" | "16:9" | "1:1" | "9:16";

export type AiAdPlatformPreset =
  | "ig_post_1_1"
  | "ig_fb_feed_4_5"
  | "story_reel_9_16"
  | "hero_banner_16_9";

export type AiAdVisualStyle =
  | "obsidian_gold_anubis"
  | "cyber_blue_lightning"
  | "volcanic_mass_ember"
  | "basalt_luxury_wall";

export interface AiAdCopyPack {
  shortCaptionAr: string;
  longSalesCaptionAr: string;
  reelScript15sAr: string;
  targetAudienceEgyptAr: string;
  hashtags: string[];
  ctaAr: string;
}

export interface AiAdPackageResult {
  image: AiGeneratedImagePayload;
  copy: AiAdCopyPack;
  productNames: string[];
  platformPreset: AiAdPlatformPreset;
  visualStyle: AiAdVisualStyle;
  generatedAt: string;
}

export interface AiGeneratedImagePayload {
  dataUrl: string;
  base64: string;
  mimeType: string;
  ext: "png" | "jpg" | "webp";
  engine: string;
  interactionId?: string | null;
  aspectRatio: AiDesignAspectRatio;
  mode: "generate" | "edit";
  prompt: string;
  productIds?: number[];
  note?: string;
}

export type AiCommanderAction =
  | {
      type: "update_product_prices";
      reason: string;
      items: Array<{
        productId: number;
        newPrice: number;
        newCompareAtPrice: number | null;
        newCostPrice?: number | null;
      }>;
    }
  | {
      type: "create_product";
      name: string;
      brand: string;
      category: string;
      slug?: string;
      description: string;
      price: number;
      compareAtPrice?: number | null;
      costPrice?: number;
      stock?: number;
      imageUrl?: string;
      colorway?: string;
      nutritionFacts?: string;
      ingredients?: string;
      isBestSeller?: boolean;
      isNew?: boolean;
    }
  | {
      type: "update_product_details";
      items: Array<{
        productId: number;
        name?: string;
        brand?: string;
        category?: string;
        description?: string;
        colorway?: string;
        nutritionFacts?: string;
        ingredients?: string;
        imageUrl?: string;
        nicheImageUrl?: string | null;
        allowPackDiscount?: boolean;
      }>;
    }
  | {
      type: "delete_product";
      productId: number;
      reason?: string;
    }
  | {
      type: "configure_bundle";
      bundleTitle: string;
      bundleSubtitle?: string;
      bundleDiscountPct: number;
      productIds: number[];
      showBundle?: boolean;
      createMatchingCouponCode?: string;
    }
  | {
      type: "create_coupon";
      code: string;
      discountPercent: number;
      minOrderAmount?: number;
      maxDiscountAmount?: number;
      maxUses?: number;
      expiresAt?: string | null;
    }
  | {
      type: "toggle_coupon";
      couponId: number;
      code?: string;
      isActive: boolean;
    }
  | {
      type: "delete_coupon";
      couponId: number;
      code?: string;
    }
  | {
      type: "update_product_stock";
      items: Array<{
        productId: number;
        newStock?: number;
        newCostPrice?: number;
        note?: string;
      }>;
    }
  | {
      type: "update_product_flags";
      items: Array<{
        productId: number;
        isBestSeller?: boolean;
        isNew?: boolean;
      }>;
    }
  | {
      type: "update_order_status";
      orderId: number;
      newStatus: AiOrderStatus;
    }
  | {
      type: "bulk_update_order_status";
      orderIds: number[];
      newStatus: AiOrderStatus;
      reason?: string;
    }
  | {
      type: "update_order_details";
      orderId: number;
      shippingName?: string;
      shippingPhone?: string;
      shippingCity?: string;
      shippingAddress?: string;
      shippingNotes?: string | null;
    }
  | {
      type: "create_manual_order";
      customerName?: string;
      customerPhone?: string;
      city?: string;
      address?: string;
      notes?: string;
      paymentMethod?: "cod" | "instapay" | "vodafone_cash";
      status?: "pending" | "awaiting_payment" | "confirmed" | "shipped" | "delivered";
      customDiscount?: number;
      shippingCost?: number;
      isQuickCashSale?: boolean;
      items: Array<{
        productId?: number;
        productName?: string;
        quantity: number;
        size?: string;
        flavor?: string;
        customUnitPrice?: number;
      }>;
    }
  | {
      type: "replace_order_item";
      orderId: number;
      oldProductId?: number;
      newProductId?: number;
      newProductName?: string;
      newQuantity?: number;
      newSize?: string;
      newFlavor?: string;
      customUnitPrice?: number;
      reason?: string;
    }
  | {
      type: "moderate_reviews";
      items: Array<{
        reviewId: number;
        action: "approve" | "hide" | "delete";
      }>;
    }
  | {
      type: "update_customer_crm";
      phone: string;
      customerName?: string;
      isVip?: boolean;
      isBlocked?: boolean;
      notes?: string;
    }
  | {
      type: "create_supplier";
      name: string;
      phone?: string;
      email?: string;
      notes?: string;
    }
  | {
      type: "record_supplier_payment";
      supplierId: number;
      amount: number;
      note?: string;
    }
  | {
      type: "create_purchase_invoice";
      supplierId?: number | null;
      invoiceNumber?: string;
      invoiceDate?: string;
      paidAmount?: number;
      notes?: string;
      items: Array<{
        productId: number;
        quantity: number;
        unitCost: number;
        batchNumber?: string;
        expiryDate?: string;
      }>;
    }
  | {
      type: "add_expense";
      title: string;
      amount: number;
      date: string;
      category?: string;
    }
  | {
      type: "delete_expense";
      expenseId: string;
      title?: string;
    }
  | {
      type: "update_opening_capital";
      openingCapital: number;
    }
  | {
      type: "update_home_campaign";
      resetToDefault?: boolean;
      heroProductId?: number | null;
      homeBestSellerIds?: number[] | null;
      homeNewArrivalIds?: number[] | null;
      showCategories?: boolean;
      showBestSellers?: boolean;
      showBundle?: boolean;
      showNewArrivals?: boolean;
      showNewsletter?: boolean;
      campaign?: HomeCampaignConfig | null;
    }
  | {
      type: "update_category_banners";
      overrides: Partial<Record<AiCategoryBannerId, string | null>>;
    }
  | {
      type: "update_store_settings";
      freeShippingThreshold?: number;
      shippingFee?: number;
      shippingFeeDelta?: number;
      shippingFeeUpper?: number;
      storeName?: string;
      whatsappNumber?: string;
      supportEmail?: string;
      instapayNumber?: string;
      vodafoneCashNumber?: string;
      socialInstagram?: string;
      socialFacebook?: string;
      socialTiktok?: string;
      socialYoutube?: string;
      socialTelegram?: string;
    }
  | {
      type: "send_telegram_alert";
      message: string;
    };

export interface AiCommanderDiffRow {
  entity: string;
  field: string;
  before: string;
  after: string;
  delta?: string;
  warning?: string;
}

export interface AiCommanderProposal {
  proposalId: string;
  title: string;
  summary: string;
  actions: AiCommanderAction[];
  diffRows: AiCommanderDiffRow[];
  marginWarnings: string[];
  financialImpactSummary?: string;
  campaignPreview?: HomeCampaignConfig | null;
  /** Server-signed HMAC token guaranteeing only untouched approved plans execute */
  approvalToken: string;
  issuedAt: number;
}

export interface AiCommanderKpi {
  label: string;
  value: string;
  hint?: string;
  tone?: "gold" | "green" | "red" | "neutral";
}

export interface AiCommanderReportTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface AiCommanderMessageInput {
  role: "user" | "assistant";
  content: string;
}

export interface MarketCompetitorQuote {
  storeName: string;
  priceEgp: number;
  productTitle: string;
  url?: string | null;
  note?: string | null;
}

export interface MarketPricingTierRecommendation {
  tier: "competitive" | "balanced" | "luxury_anchor";
  labelAr: string;
  priceEgp: number;
  compareAtPriceEgp: number | null;
  netProfitEgp: number | null;
  marginPct: number | null;
  rationaleAr: string;
}

export interface MarketPriceRadarResult {
  query: string;
  productName: string;
  brand?: string | null;
  sizeOrServings?: string | null;
  currentPriceEgp?: number | null;
  costPriceEgp?: number | null;
  minPriceEgp: number;
  maxPriceEgp: number;
  avgPriceEgp: number;
  medianPriceEgp: number;
  competitors: MarketCompetitorQuote[];
  groundedSources: Array<{ title: string; url: string }>;
  recommendations: MarketPricingTierRecommendation[];
  positionVerdictAr: string;
  summaryAr: string;
  isLiveGrounded: boolean;
  modelUsed: string;
  searchedAt: string;
}

export interface AiCommanderChatResponse {
  reply: string;
  kpis?: AiCommanderKpi[];
  reportTable?: AiCommanderReportTable | null;
  proposal?: AiCommanderProposal | null;
  generatedImage?: AiGeneratedImagePayload | null;
  modelUsed?: string;
}

export interface AiExecutedOrderReceipt {
  orderId: number;
  customerName: string;
  customerPhone: string;
  shippingCity: string;
  shippingAddress: string;
  total: number;
  subtotal: number;
  shippingCost: number;
  discountAmount: number;
  paymentMethod: string;
  status: string;
  createdAt: string;
  whatsappUrl: string | null;
  whatsappMessage: string;
  items: Array<{
    productId: number;
    productName: string;
    quantity: number;
    size: string;
    price: number;
    imageUrl: string;
  }>;
}

export interface AiActionSnapshotSummary {
  id: number;
  title: string;
  summary: string;
  status: "applied" | "rolled_back";
  affectedCount: number;
  createdAt: string;
  rolledBackAt: string | null;
}

export const CAMPAIGN_THEME_META: Record<
  HomeCampaignThemeId,
  {
    labelAr: string;
    accentColor: string;
    secondaryColor: string;
    badgeBg: string;
    gradientClass: string;
  }
> = {
  default: {
    labelAr: "الهوية الذهبية الأصلية (A2Z)",
    accentColor: "#f2ca50",
    secondaryColor: "#b8860b",
    badgeBg: "border-primary/35 bg-primary/15 text-primary",
    gradientClass: "from-[#16120a] via-[#0d0d10] to-[#08090c]",
  },
  black_friday: {
    labelAr: "بلاك فرايدي (Black Friday)",
    accentColor: "#ef4444",
    secondaryColor: "#f5c542",
    badgeBg: "border-red-500/45 bg-red-500/15 text-red-300",
    gradientClass: "from-[#1f070a] via-[#0c070a] to-[#060608]",
  },
  ramadan_gold: {
    labelAr: "ليالي رمضان والعيد الذهبية",
    accentColor: "#f6c95b",
    secondaryColor: "#10b981",
    badgeBg: "border-amber-400/45 bg-amber-400/15 text-amber-200",
    gradientClass: "from-[#181207] via-[#0b100e] to-[#060809]",
  },
  summer_ember: {
    labelAr: "موسم التنشيف والصيف (Summer Shred)",
    accentColor: "#fb923c",
    secondaryColor: "#facc15",
    badgeBg: "border-orange-400/45 bg-orange-500/15 text-orange-200",
    gradientClass: "from-[#1e0f07] via-[#0e0a08] to-[#070709]",
  },
  flash_sale: {
    labelAr: "فلاش سيل (عرض خاطف)",
    accentColor: "#facc15",
    secondaryColor: "#f43f5e",
    badgeBg: "border-yellow-400/50 bg-yellow-400/15 text-yellow-200",
    gradientClass: "from-[#1c1606] via-[#13090c] to-[#070709]",
  },
  platinum_noir: {
    labelAr: "إصدار بلاتينيوم فاخر (VIP Drop)",
    accentColor: "#e2e8f0",
    secondaryColor: "#cbd5e1",
    badgeBg: "border-slate-300/40 bg-slate-200/12 text-slate-100",
    gradientClass: "from-[#14171f] via-[#0b0d12] to-[#050608]",
  },
};

/**
 * Shared luxury Arabic campaign presets matching SOLE Nutrition's brand voice & RTL typography.
 * Used across both Admin AI Commander and Admin Home Customizer for instant 1-click seasonal events.
 */
export function buildSeasonalCampaignPreset(
  theme: Exclude<HomeCampaignThemeId, "default">,
  options?: { discountPercent?: number; durationHours?: number; couponCode?: string }
): { campaign: HomeCampaignConfig; suggestedCouponCode: string; suggestedDiscountPct: number } {
  const defaultHours =
    theme === "flash_sale" ? 24 : theme === "ramadan_gold" ? 240 : theme === "summer_ember" ? 168 : theme === "platinum_noir" ? 72 : 120;
  const hours = Math.max(1, Math.min(24 * 60, Math.round(options?.durationHours ?? defaultHours)));
  const endsAt = new Date(Date.now() + hours * 3600_000).toISOString();
  const disc = Math.max(5, Math.min(50, Math.round(options?.discountPercent ?? (theme === "flash_sale" ? 20 : theme === "platinum_noir" ? 10 : 15))));

  if (theme === "black_friday") {
    const code = (options?.couponCode || `BLACK${disc}`).toUpperCase();
    return {
      suggestedCouponCode: code,
      suggestedDiscountPct: disc,
      campaign: {
        enabled: true,
        theme,
        announcementText: `🔥 البلاك فرايدي في SOLE — خصومات نارية تصل إلى ${disc}% لفترة محدودة وشحن سريع لكل محافظات مصر!`,
        badgeText: "BLACK FRIDAY • أضخم عروض العام",
        heroHeadline: "أقوى عروض البلاك فرايدي",
        heroHighlight: `خصم ${disc}%`,
        heroSubtitle: "مكملات أصلية 100% بأفضل سعر في السنة — الحق العرض قبل نفاد الكميات.",
        heroCtaLabel: "تسوّق عروض البلاك فرايدي",
        heroCtaHref: "/store",
        discountBadge: `خصم حتى ${disc}%`,
        promoBannerTitle: "كود خصم البلاك فرايدي الحصري",
        promoBannerSubtitle: `انسخ الكود واستخدمه في السلة للحصول على خصم فوري ${disc}% على طلبك.`,
        promoCouponCode: code,
        replaceHero360: true,
        endsAt,
      },
    };
  }

  if (theme === "ramadan_gold") {
    const code = (options?.couponCode || `RAMADAN${disc}`).toUpperCase();
    return {
      suggestedCouponCode: code,
      suggestedDiscountPct: disc,
      campaign: {
        enabled: true,
        theme,
        announcementText: `🌙 عروض ليالي رمضان الذهبية من SOLE — خصم ${disc}% على المكملات الأصلية وباقات ما بعد الإفطار!`,
        badgeText: "RAMADAN NIGHTS • عروض رمضان الكريمة",
        heroHeadline: "ليالي القوة والاستشفاء في",
        heroHighlight: "رمضان",
        heroSubtitle: "حافظ على كتلتك العضلية وطاقتك طوال الشهر الكريم بباقات أصلية مختارة للرياضيين.",
        heroCtaLabel: "اكتشف عروض رمضان",
        heroCtaHref: "/store",
        discountBadge: `هدية رمضان ${disc}%`,
        promoBannerTitle: "كود خصم ليالي رمضان الملكي",
        promoBannerSubtitle: `استمتع بخصم ${disc}% إضافي على طلبك بمناسبة الشهر الكريم — العرض لفترة محدودة.`,
        promoCouponCode: code,
        replaceHero360: true,
        endsAt,
      },
    };
  }

  if (theme === "summer_ember") {
    const code = (options?.couponCode || `SHRED${disc}`).toUpperCase();
    return {
      suggestedCouponCode: code,
      suggestedDiscountPct: disc,
      campaign: {
        enabled: true,
        theme,
        announcementText: `☀️ موسم التنشيف والصيف في SOLE — جهّز فورمة الصيف بخصم حصري ${disc}% على البروتين وحوارق الدهون!`,
        badgeText: "SUMMER SHRED • فورمة الصيف",
        heroHeadline: "انحت تفاصيلك لموسم",
        heroHighlight: "الصيف",
        heroSubtitle: "أنقى عزلات الواي أيزوليت وتركيبات التنشيف والطاقة النظيفة بأقوى عروض الموسم.",
        heroCtaLabel: "ابدأ تحدي الصيف",
        heroCtaHref: "/store",
        discountBadge: `خصم الصيف ${disc}%`,
        promoBannerTitle: "كود فورمة الصيف الحصري",
        promoBannerSubtitle: `استخدم الكود عند إتمام الطلب للحصول على خصم ${disc}% على مجموعتك الرياضية.`,
        promoCouponCode: code,
        replaceHero360: true,
        endsAt,
      },
    };
  }

  if (theme === "flash_sale") {
    const code = (options?.couponCode || `FLASH${disc}`).toUpperCase();
    return {
      suggestedCouponCode: code,
      suggestedDiscountPct: disc,
      campaign: {
        enabled: true,
        theme,
        announcementText: `⚡ عرض خاطف لمدة ${hours <= 48 ? `${hours} ساعة فقط` : `${Math.round(hours / 24)} أيام`} — خصم فوري ${disc}% قبل انتهاء العدّاد!`,
        badgeText: "FLASH SALE • عرض خاطف لفترة محدودة",
        heroHeadline: "ساعات قليلة على",
        heroHighlight: "العرض الخاطف",
        heroSubtitle: "خصم فوري على نخبة المكملات الأصلية — السعر يعود لطبيعته تلقائياً بانتهاء العدّاد.",
        heroCtaLabel: "الحق العرض الآن",
        heroCtaHref: "/store",
        discountBadge: `فلاش سيل ${disc}%`,
        promoBannerTitle: "كود العرض الخاطف السريع",
        promoBannerSubtitle: `سارع بنسخ الكود قبل انتهاء العدّاد التنازلي للحصول على خصم ${disc}% فوراً.`,
        promoCouponCode: code,
        replaceHero360: true,
        endsAt,
      },
    };
  }

  // platinum_noir
  const code = (options?.couponCode || `VIP${disc}`).toUpperCase();
  return {
    suggestedCouponCode: code,
    suggestedDiscountPct: disc,
    campaign: {
      enabled: true,
      theme: "platinum_noir",
      announcementText: `💎 إصدار البلاتينيوم الحصري لأعضاء SOLE VIP — امتياز خصم ${disc}% وأولوية شحن فوري!`,
      badgeText: "PLATINUM DROP • إصدار النخبة VIP",
      heroHeadline: "مجموعة البلاتينيوم",
      heroHighlight: "الحصرية",
      heroSubtitle: "إصدارات محدودة مختارة بعناية للنخبة بأعلى معايير النقاء والجودة العالمية.",
      heroCtaLabel: "تصفّح إصدار VIP",
      heroCtaHref: "/store",
      discountBadge: `امتياز VIP ${disc}%`,
      promoBannerTitle: "كود النخبة البلاتيني الحصري",
      promoBannerSubtitle: `استخدم كود أعضاء VIP عند الدفع للحصول على خصم ${disc}% فوري.`,
      promoCouponCode: code,
      replaceHero360: true,
      endsAt,
    },
  };
}

export type AiPosterComposition =
  | "hero_pedestal"
  | "obsidian_arch"
  | "diagonal_slash"
  | "monolith_spotlight"
  | "royal_frame"
  | "cosmic_halo"
  | "floating_kinetic"
  | "twin_pillars";

export type AiPosterStaging = "trio_v" | "solo_giant" | "duo_power" | "cascade_stagger";

export type AiPosterBackdropStyle =
  | "volcanic_rock"
  | "liquid_gold"
  | "neon_laser"
  | "ice_crystal"
  | "ramadan_nights"
  | "luxury_minimal"
  | "crimson_ember"
  | "smoke_studio";

export type AiPosterFx =
  | "fire_embers"
  | "lightning_bolts"
  | "gold_rings"
  | "laser_beams"
  | "crescent_lantern"
  | "smoke_mist"
  | "diamond_sparkles"
  | "geometric_grid"
  | "lens_flare"
  | "basalt_cracks";

export type AiPosterBadgeStyle =
  | "metallic_seal"
  | "ribbon_tag"
  | "diamond_crest"
  | "minimal_pill";

export type AiPosterTypographyLayout =
  | "bottom_editorial"
  | "top_bold_bottom_code"
  | "split_cinematic";

export interface AiPosterBlueprint {
  conceptNameAr: string;
  composition: AiPosterComposition;
  staging: AiPosterStaging;
  backdropStyle: AiPosterBackdropStyle;
  fx: AiPosterFx[];
  badgeStyle: AiPosterBadgeStyle;
  typographyLayout: AiPosterTypographyLayout;
  watermarkText: string;
  palette: {
    bgTop: string;
    bgMid: string;
    bgBottom: string;
    accentHex: string;
    secondaryHex: string;
    glowHex: string;
    badgeFill: string;
    badgeText: string;
  };
  headlineOverride?: string;
  subtitleOverride?: string;
  badgeOverride?: string;
  couponOverride?: string;
  /** Safe sanitized SVG vector backdrop elements (<g>...</g>) authored by Gemini on 928x1152 canvas */
  customSvgMarkup?: string;
  variationSeed: number;
}
