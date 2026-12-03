import crypto from "node:crypto";
import { computeAccountingAnalytics, DEFAULT_COST_RATIO } from "@shared/accountingMath";
import { getShippingFeeForCity, normalizeEgyptPhone } from "@shared/egyptShipping";
import { formatPackWithFlavor, getPackUnitPrice, getPackUnits } from "@shared/packPricing";
import {
  buildSeasonalCampaignPreset,
  CAMPAIGN_THEME_META,
  isCampaignCurrentlyActive,
  type AiActionSnapshotSummary,
  type AiCategoryBannerId,
  type AiCommanderAction,
  type AiCommanderChatResponse,
  type AiCommanderDiffRow,
  type AiCommanderKpi,
  type AiCommanderMessageInput,
  type AiCommanderProposal,
  type AiCommanderReportTable,
  type AiDesignAspectRatio,
  type AiExecutedOrderReceipt,
  type AiGeneratedImagePayload,
  type AiOrderStatus,
  type AiPosterBadgeStyle,
  type AiPosterBackdropStyle,
  type AiPosterBlueprint,
  type AiPosterComposition,
  type AiPosterFx,
  type AiPosterStaging,
  type AiPosterTypographyLayout,
  type HomeCampaignConfig,
  type HomeCampaignThemeId,
  type HomeLayoutConfig,
} from "@shared/aiCommanderTypes";
import {
  addAccountingExpense,
  createCoupon,
  createOrder,
  createProduct,
  createPurchaseInvoice,
  createSupplier,
  deleteAccountingExpense,
  deleteCoupon,
  deleteProduct,
  deleteProductReview,
  ensureAdminOwnerUser,
  getAccountingState,
  getAdminProductsWithInventory,
  getAiActionSnapshotById,
  getAllOrders,
  getAllReviewsForAdmin,
  getCoupons,
  getCustomersSummary,
  getProductBatches,
  getSettings,
  getSuppliers,
  listAiActionSnapshots,
  markAiActionSnapshotRolledBack,
  normalizePhoneKey,
  parseHomeLayoutConfig,
  recordSupplierPayment,
  replaceOrderItemsAndTotals,
  reserveStockForOrder,
  restoreStockForOrder,
  saveAiActionSnapshot,
  saveProductExtras,
  setProductInventory,
  toggleCouponActive,
  toggleReviewApproval,
  updateOpeningCapital,
  updateOrderDetails,
  updateOrderStatus,
  updateProduct,
  updateSetting,
  upsertCustomerCrmNote,
  type HistoricalItemCostMap,
} from "../db";
import {
  generateOrEditAiImage,
  type InlineImageInput,
} from "./aiImageDesigner";
import { getGeminiApiKeyInfo } from "./aiProductStudio";
import { researchEgyptMarketPrices } from "./aiMarketPriceRadar";
import { ENV } from "./env";
import { getTelegramConfig, sendTelegramMessage } from "./telegram";

const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_API_REVISION = "2026-05-20";
const APPROVAL_TTL_MS = 30 * 60 * 1000; // 30 minutes

const COMMANDER_MODELS = [
  "gemini-4-neon",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
] as const;

const ALLOWED_PRODUCT_CATEGORIES = new Set([
  "بروتين",
  "ماس جينر",
  "كرياتين",
  "بري وورك أوت وسيترولين",
  "أحماض أمينية واستشفاء",
  "حوارق دهون وطاقة",
  "فيتامينات",
  "صحة وعافية",
  "إكسسوارات الجيم",
]);

const VALID_BANNER_IDS = new Set<AiCategoryBannerId>([
  "protein",
  "massgainer",
  "preworkout",
  "creatine",
  "vitamins",
  "gear",
]);

const BANNER_LABELS_AR: Record<AiCategoryBannerId, string> = {
  protein: "بانر قسم البروتين والضخامة",
  massgainer: "بانر قسم الماس جينر والضخامة",
  preworkout: "بانر قسم طاقة قبل التمرين",
  creatine: "بانر قسم الكرياتين والقوة",
  vitamins: "بانر قسم الفيتامينات والصحة",
  gear: "بانر قسم معدات الجيم",
};

const ORDER_STATUS_LABELS_AR: Record<AiOrderStatus, string> = {
  pending: "قيد الانتظار",
  awaiting_payment: "بانتظار الدفع",
  confirmed: "مؤكّد",
  shipped: "تم الشحن",
  delivered: "تم التسليم",
  cancelled: "ملغي",
  returned: "مرتجع",
};

const VALID_THEMES = new Set<HomeCampaignThemeId>([
  "default",
  "black_friday",
  "ramadan_gold",
  "summer_ember",
  "flash_sale",
  "platinum_noir",
]);

function formatEgpPlain(value: number): string {
  return `${Math.round(value).toLocaleString("en-US")} ج.م`;
}

function getSigningSecret(): string {
  const configured =
    ENV.cookieSecret ||
    process.env.ADMIN_SECRET_TOKEN ||
    process.env.ADMIN_SECRET ||
    process.env.JWT_SECRET ||
    "";
  if (ENV.isProduction && configured.trim().length < 16) {
    throw new Error(
      "[AI Commander] JWT_SECRET or ADMIN_SECRET_TOKEN (>= 16 chars) is required in production."
    );
  }
  return configured || "sole-nutrition-commander-approval-hmac-key";
}

/**
 * Produces a server-bound HMAC-SHA256 signature for an AI proposal so no action batch can
 * EVER be executed unless it came verbatim from a server-generated proposal approved by Admin.
 */
export function signApprovalToken(
  proposalId: string,
  actions: AiCommanderAction[],
  issuedAt: number
): string {
  const payload = `${proposalId}|${issuedAt}|${JSON.stringify(actions)}`;
  return crypto.createHmac("sha256", getSigningSecret()).update(payload, "utf8").digest("hex");
}

export function verifyApprovalToken(
  proposalId: string,
  actions: AiCommanderAction[],
  issuedAt: number,
  token: string,
  nowMs: number = Date.now()
): { valid: boolean; reason?: string } {
  if (!proposalId || !token || !Number.isFinite(issuedAt)) {
    return { valid: false, reason: "بيانات توقيع الموافقة غير مكتملة" };
  }
  if (nowMs - issuedAt > APPROVAL_TTL_MS) {
    return { valid: false, reason: "انتهت صلاحية الخطة المقترحة (أكثر من 30 دقيقة) — اطلب تجهيزها من جديد" };
  }
  if (issuedAt > nowMs + 60_000) {
    return { valid: false, reason: "طابع زمني غير صالح" };
  }
  const expected = signApprovalToken(proposalId, actions, issuedAt);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(token.trim(), "hex");
  if (a.length !== b.length || a.length === 0 || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "توقيع الموافقة غير مطابق — لم يتم تنفيذ أي تعديل" };
  }
  return { valid: true };
}

export interface StoreSnapshotProduct {
  id: number;
  name: string;
  brand: string;
  category: string;
  slug: string;
  price: number;
  compareAtPrice: number | null;
  costPrice: number;
  stock: number;
  isBestSeller: number;
  isNew: number;
  unitProfit: number;
  marginPct: number;
  soldUnits: number;
  soldRevenue: number;
  description?: string;
  imageUrl?: string;
  nicheImageUrl?: string | null;
  colorway?: string | null;
  nutritionFacts?: string | null;
  ingredients?: string | null;
  allowPackDiscount?: boolean;
}

export interface LiveStoreContext {
  products: StoreSnapshotProduct[];
  productsById: Map<number, StoreSnapshotProduct>;
  categories: string[];
  homeConfig: HomeLayoutConfig;
  settings: Record<string, string>;
  coupons: Array<{
    id: number;
    code: string;
    discountPercent: number;
    isActive: number;
    currentUses: number;
    maxUses: number | null;
    minOrderAmount: number | null;
    maxDiscountAmount: number | null;
  }>;
  analyticsAll: ReturnType<typeof computeAccountingAnalytics>;
  analyticsDelivered: ReturnType<typeof computeAccountingAnalytics>;
  orderStatusCounts: Record<string, number>;
  recentOrders: Array<{
    id: number;
    status: string;
    customerName: string;
    phone: string;
    city: string;
    address: string;
    total: number;
    paymentMethod: string;
    couponCode: string | null;
    itemsSummary: string;
    createdAt: string;
  }>;
  customersCount: number;
  topCustomers: Array<{
    contactKey: string;
    name: string;
    phone: string;
    city: string;
    totalOrders: number;
    totalSpend: number;
    note: string;
    isBlocked: boolean;
  }>;
  suppliers: Array<{
    id: number;
    name: string;
    phone: string | null;
    balanceDue: number;
  }>;
  suppliersPayableTotal: number;
  recentExpenses: Array<{
    id: string;
    title: string;
    amount: number;
    date: string;
    category?: string;
  }>;
  openingCapital: number;
  expiringSoonBatches: Array<{
    productName: string;
    batchNumber: string;
    quantity: number;
    expiryDate: string;
    daysLeft: number;
  }>;
  pendingReviewsCount: number;
  recentReviews: Array<{
    id: number;
    productId: number;
    productName: string;
    authorName: string;
    rating: number;
    comment: string;
    isApproved: boolean;
  }>;
}

export async function buildLiveStoreContext(): Promise<LiveStoreContext> {
  const [
    rawProducts,
    rawOrders,
    accounting,
    settings,
    rawCoupons,
    customers,
    suppliers,
    batches,
    reviews,
  ] = await Promise.all([
    getAdminProductsWithInventory(),
    getAllOrders(),
    getAccountingState(),
    getSettings(),
    getCoupons(),
    getCustomersSummary().catch(() => []),
    getSuppliers().catch(() => []),
    getProductBatches(200).catch(() => []),
    getAllReviewsForAdmin().catch(() => []),
  ]);

  const shippingZoneFees = {
    cairoGiza: parseInt(settings["shipping_fee"] || "50", 10) || 50,
    deltaCanal: parseInt(settings["shipping_fee_delta"] || "65", 10) || 65,
    upperRedSea: parseInt(settings["shipping_fee_upper"] || "85", 10) || 85,
  };

  const accountingProducts = rawProducts.map((p) => ({
    id: p.id,
    name: p.name,
    brand: p.brand,
    category: p.category,
    imageUrl: p.imageUrl,
    price: p.price,
    stock: p.stock,
    costPrice: p.costPrice,
  }));

  const accountingOrders = rawOrders.map((o) => ({
    id: o.id,
    status: o.status,
    total: o.total,
    subtotal: o.subtotal,
    shippingCost: o.shippingCost,
    actualCourierCost: o.actualCourierCost,
    discountAmount: o.discountAmount,
    couponCode: o.couponCode,
    shippingName: o.shippingName,
    shippingCity: o.shippingCity,
    paymentMethod: o.paymentMethod,
    createdAt: o.createdAt,
    items: o.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      quantity: it.quantity,
      size: it.size,
      price: it.price,
      productName: it.productName,
      imageUrl: it.imageUrl,
      unitCost: it.unitCost,
      unitsPerPack: it.unitsPerPack,
    })),
  }));

  const analyticsAll = computeAccountingAnalytics({
    products: accountingProducts,
    orders: accountingOrders,
    accounting,
    shippingZoneFees,
    deliveredOnly: false,
  });

  const analyticsDelivered = computeAccountingAnalytics({
    products: accountingProducts,
    orders: accountingOrders,
    accounting,
    shippingZoneFees,
    deliveredOnly: true,
  });

  const statsById = new Map(analyticsAll.productStats.map((s) => [s.product.id, s]));

  const products: StoreSnapshotProduct[] = rawProducts.map((p) => {
    const st = statsById.get(p.id);
    const costPrice = st?.costPrice ?? p.costPrice ?? Math.round(p.price * 0.65);
    const stock = st?.stock ?? p.stock;
    const unitProfit = p.price - costPrice;
    const marginPct = p.price > 0 ? Math.round((unitProfit / p.price) * 100) : 0;
    return {
      id: p.id,
      name: p.name,
      brand: p.brand,
      category: p.category,
      slug: p.slug,
      price: p.price,
      compareAtPrice: p.compareAtPrice ?? null,
      costPrice,
      stock,
      isBestSeller: p.isBestSeller,
      isNew: p.isNew,
      unitProfit,
      marginPct,
      soldUnits: st?.soldUnits ?? 0,
      soldRevenue: st?.soldRevenue ?? 0,
      description: p.description,
      imageUrl: p.imageUrl,
      nicheImageUrl: p.nicheImageUrl ?? null,
      colorway: p.colorway ?? null,
      nutritionFacts: p.nutritionFacts ?? null,
      ingredients: p.ingredients ?? null,
      allowPackDiscount: p.allowPackDiscount,
    };
  });

  const productsById = new Map(products.map((p) => [p.id, p]));
  const categories = Array.from(new Set(products.map((p) => p.category)));
  const homeConfig = parseHomeLayoutConfig(settings["home_layout_config"]);

  const orderStatusCounts: Record<string, number> = {};
  for (const o of rawOrders) {
    orderStatusCounts[o.status] = (orderStatusCounts[o.status] || 0) + 1;
  }

  const recentOrders = rawOrders.slice(0, 30).map((o) => ({
    id: o.id,
    status: o.status,
    customerName: o.shippingName,
    phone: o.shippingPhone,
    city: o.shippingCity,
    address: o.shippingAddress,
    total: o.total,
    paymentMethod: o.paymentMethod,
    couponCode: o.couponCode ?? null,
    itemsSummary: o.items.map((it) => `${it.productName} ×${it.quantity}`).join(" + ").slice(0, 140),
    createdAt: o.createdAt instanceof Date ? o.createdAt.toISOString().slice(0, 16) : String(o.createdAt ?? "").slice(0, 16),
  }));

  const topCustomers = [...customers]
    .sort((a, b) => b.totalSpend - a.totalSpend)
    .slice(0, 25)
    .map((c) => ({
      contactKey: c.contactKey,
      name: c.name,
      phone: c.phone,
      city: c.city,
      totalOrders: c.totalOrders,
      totalSpend: c.totalSpend,
      note: c.note,
      isBlocked: c.isBlocked,
    }));

  const mappedSuppliers = suppliers.map((s) => ({
    id: s.id,
    name: s.name,
    phone: s.phone ?? null,
    balanceDue: Math.max(0, Number(s.balanceDue ?? 0)),
  }));

  const suppliersPayableTotal = mappedSuppliers.reduce((sum, s) => sum + s.balanceDue, 0);

  const recentExpenses = [...(accounting.expenses || [])].slice(-20).reverse();

  const nowMs = Date.now();
  const expiringSoonBatches = batches
    .map((b) => {
      const exp = new Date(b.expiryDate).getTime();
      const daysLeft = Number.isFinite(exp) ? Math.ceil((exp - nowMs) / 86_400_000) : 999;
      return {
        productName: b.productName || productsById.get(b.productId)?.name || `#${b.productId}`,
        batchNumber: b.batchNumber || "-",
        quantity: b.quantity,
        expiryDate: String(b.expiryDate).slice(0, 10),
        daysLeft,
      };
    })
    .filter((b) => b.daysLeft <= 60 && b.quantity > 0)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 10);

  const pendingReviewsCount = reviews.filter((r) => !r.isApproved).length;
  const recentReviews = reviews.slice(0, 25).map((r) => ({
    id: r.id,
    productId: r.productId,
    productName: productsById.get(r.productId)?.name || `#${r.productId}`,
    authorName: r.authorName,
    rating: r.rating,
    comment: r.comment.slice(0, 140),
    isApproved: Boolean(r.isApproved),
  }));

  return {
    products,
    productsById,
    categories,
    homeConfig,
    settings,
    coupons: rawCoupons.map((c) => ({
      id: c.id,
      code: c.code,
      discountPercent: c.discountPercent,
      isActive: c.isActive,
      currentUses: c.usedCount,
      maxUses: c.maxUses ?? null,
      minOrderAmount: c.minOrderAmount ?? null,
      maxDiscountAmount: c.maxDiscountAmount ?? null,
    })),
    analyticsAll,
    analyticsDelivered,
    orderStatusCounts,
    recentOrders,
    customersCount: customers.length,
    topCustomers,
    suppliers: mappedSuppliers,
    suppliersPayableTotal,
    recentExpenses,
    openingCapital: accounting.openingCapital ?? 0,
    expiringSoonBatches,
    pendingReviewsCount,
    recentReviews,
  };
}

/**
 * Deterministic server-side compiler & Margin Guardrail validator for ANY proposed actions.
 * - Sanitizes & validates every action against live catalog/accounting state.
 * - Computes exact Before -> After diff rows and margin protection warnings.
 * - Signs the verified action list with HMAC-SHA256 so nothing can be tampered with or bypassed.
 */
export function compileAiProposal(params: {
  title: string;
  summary: string;
  rawActions: AiCommanderAction[];
  productsById: Map<number, StoreSnapshotProduct>;
  coupons: LiveStoreContext["coupons"];
  homeConfig: HomeLayoutConfig;
  settings: Record<string, string>;
}): AiCommanderProposal | null {
  const sanitizedActions: AiCommanderAction[] = [];
  const diffRows: AiCommanderDiffRow[] = [];
  const marginWarnings: string[] = [];
  const impactNotes: string[] = [];
  let campaignPreview: HomeCampaignConfig | null = null;

  for (const act of params.rawActions) {
    if (!act || typeof act !== "object") continue;

    if (act.type === "update_product_prices") {
      const validItems: Array<{
        productId: number;
        newPrice: number;
        newCompareAtPrice: number | null;
        newCostPrice?: number | null;
      }> = [];
      let totalInventoryRetailDelta = 0;
      let totalInventoryCostDelta = 0;
      let costUpdatedCount = 0;

      for (const item of act.items || []) {
        const prod = params.productsById.get(Number(item.productId));
        if (!prod) continue;
        const newPrice = Math.max(1, Math.round(Number(item.newPrice)));
        if (!Number.isFinite(newPrice)) continue;
        const newCompareAtPrice =
          item.newCompareAtPrice !== null && item.newCompareAtPrice !== undefined
            ? Math.max(newPrice, Math.round(Number(item.newCompareAtPrice)))
            : null;
        const finalCompare =
          newCompareAtPrice !== null && newCompareAtPrice > newPrice ? newCompareAtPrice : null;

        const rawCost =
          item.newCostPrice !== null && item.newCostPrice !== undefined
            ? Math.round(Number(item.newCostPrice))
            : null;
        const finalCost = rawCost !== null && Number.isFinite(rawCost) && rawCost > 0 ? rawCost : null;
        const effectiveCost = finalCost !== null ? finalCost : prod.costPrice;

        validItems.push({
          productId: prod.id,
          newPrice,
          newCompareAtPrice: finalCompare,
          ...(finalCost !== null ? { newCostPrice: finalCost } : {}),
        });

        const diff = newPrice - prod.price;
        const pct = prod.price > 0 ? Math.round((diff / prod.price) * 100) : 0;
        const costDiff = finalCost !== null ? finalCost - prod.costPrice : 0;
        const newProfit = newPrice - effectiveCost;
        const newMargin = newPrice > 0 ? Math.round((newProfit / newPrice) * 100) : 0;
        totalInventoryRetailDelta += diff * prod.stock;
        if (finalCost !== null) {
          costUpdatedCount++;
          totalInventoryCostDelta += costDiff * prod.stock;
        }

        let warning: string | undefined;
        if (newPrice <= effectiveCost) {
          warning = `خسارة ${formatEgpPlain(Math.abs(newProfit))} للعلبة (التكلفة ${formatEgpPlain(effectiveCost)})`;
          marginWarnings.push(
            `⚠️ درع حماية الأرباح: منتج «${prod.name}» هيصبح بسعر بيع ${formatEgpPlain(newPrice)} وهو أقل من أو يساوي سعر الشراء (${formatEgpPlain(effectiveCost)}) — خسارة ${formatEgpPlain(Math.abs(newProfit))} للعلبة!`
          );
        } else if (newMargin < 12) {
          warning = `هامش منخفض ${newMargin}% (ربح ${formatEgpPlain(newProfit)})`;
          marginWarnings.push(
            `⚠️ هامش ربح ضعيف على «${prod.name}»: هيصبح ${newMargin}% فقط (ربح ${formatEgpPlain(newProfit)} بدل ${formatEgpPlain(prod.unitProfit)}).`
          );
        }

        const beforeText =
          finalCost !== null
            ? `بيع ${formatEgpPlain(prod.price)} | شراء ${formatEgpPlain(prod.costPrice)}`
            : prod.compareAtPrice
              ? `${formatEgpPlain(prod.price)} (كان ${formatEgpPlain(prod.compareAtPrice)})`
              : formatEgpPlain(prod.price);

        const afterText =
          finalCost !== null
            ? `بيع ${formatEgpPlain(newPrice)}${finalCompare ? ` (بدلاً من ${formatEgpPlain(finalCompare)})` : ""} | شراء ${formatEgpPlain(finalCost)}`
            : finalCompare
              ? `${formatEgpPlain(newPrice)} (بدلاً من ${formatEgpPlain(finalCompare)})`
              : formatEgpPlain(newPrice);

        diffRows.push({
          entity: prod.name,
          field:
            finalCost !== null
              ? "سعر البيع + سعر الشراء"
              : finalCompare
                ? "سعر العرض (مع الشطب)"
                : "السعر",
          before: beforeText,
          after: afterText,
          delta: `ربح ${formatEgpPlain(newProfit)}/علبة (${newMargin}%) | فرق البيع ${diff >= 0 ? "+" : ""}${formatEgpPlain(diff)} (${pct >= 0 ? "+" : ""}${pct}%)`,
          warning,
        });
      }

      if (validItems.length > 0) {
        sanitizedActions.push({
          type: "update_product_prices",
          reason: String(act.reason || "تحديث أسعار"),
          items: validItems,
        });
        impactNotes.push(
          `تأثير تعديل الأسعار على القيمة البيعية للمخزون (${validItems.length} منتج): ${totalInventoryRetailDelta >= 0 ? "+" : ""}${formatEgpPlain(totalInventoryRetailDelta)}`
        );
        if (costUpdatedCount > 0) {
          impactNotes.push(
            `تحديث سعر الشراء/التكلفة في المحاسبة (${costUpdatedCount} منتج): فرق قيمة تكلفة المخزون ${totalInventoryCostDelta >= 0 ? "+" : ""}${formatEgpPlain(totalInventoryCostDelta)}`
          );
        }
      }
    } else if (act.type === "configure_bundle") {
      const uniqueIds = Array.from(
        new Set((act.productIds || []).map((id) => Number(id)).filter((id) => params.productsById.has(id)))
      ).slice(0, 6);
      if (uniqueIds.length >= 2) {
        const discountPct = Math.max(0, Math.min(60, Math.round(Number(act.bundleDiscountPct || 0))));
        const bundleTitle = String(act.bundleTitle || "باقة النخبة المخصصة").trim().slice(0, 100);
        const bundleSubtitle = act.bundleSubtitle ? String(act.bundleSubtitle).trim().slice(0, 180) : undefined;
        const couponCode = act.createMatchingCouponCode
          ? String(act.createMatchingCouponCode)
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9_-]/g, "")
            .slice(0, 24)
          : undefined;

        const bundleProducts = uniqueIds.map((id) => params.productsById.get(id)!);
        const origTotal = bundleProducts.reduce((s, p) => s + p.price, 0);
        const costTotal = bundleProducts.reduce((s, p) => s + p.costPrice, 0);
        const finalPrice = Math.round(origTotal * (1 - discountPct / 100));
        const bundleProfit = finalPrice - costTotal;
        const bundleMargin = finalPrice > 0 ? Math.round((bundleProfit / finalPrice) * 100) : 0;

        let warning: string | undefined;
        if (finalPrice <= costTotal) {
          warning = `خسارة ${formatEgpPlain(Math.abs(bundleProfit))} في الباقة`;
          marginWarnings.push(
            `⚠️ درع حماية الأرباح: باقة «${bundleTitle}» بعد خصم ${discountPct}% سعرها ${formatEgpPlain(finalPrice)} وأقل من تكلفتها (${formatEgpPlain(costTotal)})!`
          );
        } else if (bundleMargin < 12) {
          warning = `هامش ربح الباقة منخفض (${bundleMargin}%)`;
          marginWarnings.push(
            `⚠️ هامش ربح الباقة «${bundleTitle}» سيصبح ${bundleMargin}% فقط (ربح ${formatEgpPlain(bundleProfit)}).`
          );
        }

        sanitizedActions.push({
          type: "configure_bundle",
          bundleTitle,
          bundleSubtitle,
          bundleDiscountPct: discountPct,
          productIds: uniqueIds,
          showBundle: act.showBundle ?? true,
          ...(couponCode && couponCode.length >= 3 ? { createMatchingCouponCode: couponCode } : {}),
        });

        diffRows.push({
          entity: `باقة: ${bundleTitle}`,
          field: "مكونات وسعر الباقة",
          before: params.homeConfig.bundleTitle || "الباقة الحالية",
          after: `${bundleProducts.map((p) => p.name).join(" + ")} — ${formatEgpPlain(finalPrice)}${discountPct > 0 ? ` (خصم ${discountPct}% من ${formatEgpPlain(origTotal)})` : ""}`,
          delta: `صافي ربح الباقة: ${formatEgpPlain(bundleProfit)} (${bundleMargin}%)`,
          warning,
        });

        if (couponCode && couponCode.length >= 3 && discountPct > 0) {
          diffRows.push({
            entity: `كوبون الباقة: ${couponCode}`,
            field: "كود خصم تلقائي",
            before: "غير موجود",
            after: `خصم ${discountPct}% بحد أدنى ${formatEgpPlain(Math.round(origTotal * 0.9))}`,
          });
        }

        impactNotes.push(
          `باقة «${bundleTitle}»: السعر النهائي ${formatEgpPlain(finalPrice)} | التكلفة ${formatEgpPlain(costTotal)} | صافي الربح ${formatEgpPlain(bundleProfit)} (${bundleMargin}%)`
        );

        // Also provide a visual campaign preview so the owner sees the bundle artwork BEFORE approving!
        if (!campaignPreview) {
          campaignPreview = {
            enabled: true,
            theme: "default",
            badgeText: `باقة النخبة • ${uniqueIds.length} منتجات`,
            heroHeadline: bundleTitle,
            heroHighlight: discountPct > 0 ? `خصم ${discountPct}%` : "عرض حصري",
            heroSubtitle: bundleSubtitle || bundleProducts.map((p) => p.name).join(" + "),
            discountBadge: discountPct > 0 ? `وفّر ${discountPct}%` : undefined,
            promoCouponCode: couponCode && couponCode.length >= 3 ? couponCode : undefined,
            replaceHero360: true,
            featuredProductIds: uniqueIds.slice(0, 3),
            endsAt: null,
          };
        }
      }
    } else if (act.type === "create_coupon") {
      const code = String(act.code || "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "")
        .slice(0, 28);
      const discountPercent = Math.max(1, Math.min(80, Math.round(Number(act.discountPercent || 10))));
      if (code.length >= 3) {
        sanitizedActions.push({
          type: "create_coupon",
          code,
          discountPercent,
          minOrderAmount: act.minOrderAmount ? Math.max(1, Math.round(Number(act.minOrderAmount))) : undefined,
          maxDiscountAmount: act.maxDiscountAmount ? Math.max(1, Math.round(Number(act.maxDiscountAmount))) : undefined,
          maxUses: act.maxUses ? Math.max(1, Math.round(Number(act.maxUses))) : undefined,
          expiresAt: act.expiresAt || null,
        });
        if (discountPercent >= 30) {
          marginWarnings.push(
            `⚠️ تنبيه ربحية: كوبون «${code}» بخصم ${discountPercent}% قد يضغط على هامش المنتجات ذات الهامش المتوسط — يُنصح بوضع حد أقصى للخصم أو حد أدنى للطلب.`
          );
        }
        diffRows.push({
          entity: `كوبون ${code}`,
          field: "إنشاء كود خصم",
          before: "غير موجود",
          after: `خصم ${discountPercent}%${act.minOrderAmount ? ` | حد أدنى ${formatEgpPlain(act.minOrderAmount)}` : ""}${act.maxDiscountAmount ? ` | أقصى خصم ${formatEgpPlain(act.maxDiscountAmount)}` : ""}`,
        });
      }
    } else if (act.type === "toggle_coupon") {
      const found = params.coupons.find(
        (c) => c.id === Number(act.couponId) || (act.code && c.code.toUpperCase() === act.code.toUpperCase())
      );
      if (found) {
        sanitizedActions.push({
          type: "toggle_coupon",
          couponId: found.id,
          code: found.code,
          isActive: Boolean(act.isActive),
        });
        diffRows.push({
          entity: `كوبون ${found.code}`,
          field: "حالة الكوبون",
          before: found.isActive ? "مفعّل" : "معطّل",
          after: act.isActive ? "مفعّل" : "معطّل",
        });
      }
    } else if (act.type === "delete_coupon") {
      const found = params.coupons.find(
        (c) => c.id === Number(act.couponId) || (act.code && c.code.toUpperCase() === act.code.toUpperCase())
      );
      if (found) {
        sanitizedActions.push({
          type: "delete_coupon",
          couponId: found.id,
          code: found.code,
        });
        diffRows.push({
          entity: `كوبون ${found.code}`,
          field: "حذف كوبون",
          before: `مفعّل (${found.discountPercent}%)`,
          after: "سيتم حذفه نهائياً",
        });
      }
    } else if (act.type === "update_product_flags") {
      const validItems: Array<{ productId: number; isBestSeller?: boolean; isNew?: boolean }> = [];
      for (const item of act.items || []) {
        const prod = params.productsById.get(Number(item.productId));
        if (!prod) continue;
        if (item.isBestSeller === undefined && item.isNew === undefined) continue;
        validItems.push({
          productId: prod.id,
          ...(item.isBestSeller !== undefined ? { isBestSeller: Boolean(item.isBestSeller) } : {}),
          ...(item.isNew !== undefined ? { isNew: Boolean(item.isNew) } : {}),
        });
        diffRows.push({
          entity: prod.name,
          field: "شارات الظهور",
          before: `${prod.isBestSeller ? "أكثر مبيعاً " : ""}${prod.isNew ? "وصل حديثاً" : ""}`.trim() || "عادي",
          after: `${(item.isBestSeller ?? Boolean(prod.isBestSeller)) ? "أكثر مبيعاً " : ""}${(item.isNew ?? Boolean(prod.isNew)) ? "وصل حديثاً" : ""}`.trim() || "عادي",
        });
      }
      if (validItems.length > 0) {
        sanitizedActions.push({ type: "update_product_flags", items: validItems });
      }
    } else if (act.type === "update_order_status") {
      const orderId = Math.round(Number(act.orderId));
      const allowedStatuses = new Set([
        "pending",
        "awaiting_payment",
        "confirmed",
        "shipped",
        "delivered",
        "cancelled",
        "returned",
      ]);
      if (orderId > 0 && allowedStatuses.has(act.newStatus)) {
        sanitizedActions.push({
          type: "update_order_status",
          orderId,
          newStatus: act.newStatus,
        });
        diffRows.push({
          entity: `طلب #${orderId}`,
          field: "حالة الطلب",
          before: "الحالة الحالية",
          after: act.newStatus,
        });
      }
    } else if (act.type === "update_product_stock") {
      const validItems: Array<{
        productId: number;
        newStock?: number;
        newCostPrice?: number;
        note?: string;
      }> = [];
      for (const item of act.items || []) {
        const prod = params.productsById.get(Number(item.productId));
        if (!prod) continue;
        const newStock =
          item.newStock !== undefined ? Math.max(0, Math.round(Number(item.newStock))) : undefined;
        const newCostPrice =
          item.newCostPrice !== undefined ? Math.max(0, Math.round(Number(item.newCostPrice))) : undefined;
        if (newStock === undefined && newCostPrice === undefined) continue;
        validItems.push({
          productId: prod.id,
          ...(newStock !== undefined ? { newStock } : {}),
          ...(newCostPrice !== undefined ? { newCostPrice } : {}),
          note: item.note ? String(item.note).slice(0, 180) : "تحديث عبر القائد الذكي AI",
        });
        diffRows.push({
          entity: prod.name,
          field: newStock !== undefined && newCostPrice !== undefined ? "المخزون والتكلفة" : newStock !== undefined ? "المخزون" : "سعر التكلفة",
          before: `${prod.stock} عبوة | تكلفة ${formatEgpPlain(prod.costPrice)}`,
          after: `${newStock ?? prod.stock} عبوة | تكلفة ${formatEgpPlain(newCostPrice ?? prod.costPrice)}`,
          delta:
            newStock !== undefined
              ? `${newStock - prod.stock >= 0 ? "+" : ""}${newStock - prod.stock} عبوة`
              : undefined,
        });
      }
      if (validItems.length > 0) {
        sanitizedActions.push({ type: "update_product_stock", items: validItems });
      }
    } else if (act.type === "add_expense") {
      const title = String(act.title || "").trim().slice(0, 150);
      const amount = Math.round(Number(act.amount || 0));
      const date = String(act.date || new Date().toISOString().slice(0, 10)).slice(0, 20);
      if (title && amount >= 1) {
        sanitizedActions.push({
          type: "add_expense",
          title,
          amount,
          date,
          category: act.category ? String(act.category).slice(0, 60) : "أخرى",
        });
        diffRows.push({
          entity: `مصروف: ${title}`,
          field: act.category || "مصروف تشغيلي",
          before: "غير مسجل",
          after: `-${formatEgpPlain(amount)} (${date})`,
          delta: `يُخصم من صافي الربح والخزينة`,
        });
      }
    } else if (act.type === "update_home_campaign") {
      const resetToDefault = Boolean(act.resetToDefault);
      let nextCampaign: HomeCampaignConfig | null | undefined = undefined;
      if (resetToDefault) {
        nextCampaign = null;
      } else if (act.campaign) {
        const theme: HomeCampaignThemeId = VALID_THEMES.has(act.campaign.theme)
          ? act.campaign.theme
          : "black_friday";
        const heroIds = Array.isArray(act.campaign.featuredProductIds)
          ? act.campaign.featuredProductIds
            .map((n) => Number(n))
            .filter((id) => params.productsById.has(id))
            .slice(0, 3)
          : Array.from(params.productsById.values())
            .filter((p) => p.category !== "إكسسوارات الجيم")
            .sort((a, b) => b.isBestSeller - a.isBestSeller || b.soldUnits - a.soldUnits)
            .slice(0, 3)
            .map((p) => p.id);

        nextCampaign = {
          enabled: act.campaign.enabled !== false,
          theme,
          announcementText: act.campaign.announcementText?.trim().slice(0, 180),
          badgeText: act.campaign.badgeText?.trim().slice(0, 80),
          heroHeadline: act.campaign.heroHeadline?.trim().slice(0, 120),
          heroHighlight: act.campaign.heroHighlight?.trim().slice(0, 80),
          heroSubtitle: act.campaign.heroSubtitle?.trim().slice(0, 260),
          heroCtaLabel: act.campaign.heroCtaLabel?.trim().slice(0, 50),
          heroCtaHref: act.campaign.heroCtaHref?.trim().slice(0, 140),
          discountBadge: act.campaign.discountBadge?.trim().slice(0, 50),
          promoBannerTitle: act.campaign.promoBannerTitle?.trim().slice(0, 120),
          promoBannerSubtitle: act.campaign.promoBannerSubtitle?.trim().slice(0, 240),
          promoCouponCode: act.campaign.promoCouponCode?.trim().toUpperCase().slice(0, 32),
          heroImageUrl: act.campaign.heroImageUrl?.trim() || null,
          replaceHero360: act.campaign.replaceHero360 !== false,
          featuredProductIds: heroIds,
          endsAt: act.campaign.endsAt || null,
        };
        campaignPreview = nextCampaign;
      }

      const heroProductId =
        act.heroProductId !== undefined
          ? act.heroProductId === null
            ? null
            : params.productsById.has(Number(act.heroProductId))
              ? Number(act.heroProductId)
              : undefined
          : undefined;

      sanitizedActions.push({
        type: "update_home_campaign",
        resetToDefault,
        ...(heroProductId !== undefined ? { heroProductId } : {}),
        ...(act.homeBestSellerIds !== undefined ? { homeBestSellerIds: act.homeBestSellerIds } : {}),
        ...(act.homeNewArrivalIds !== undefined ? { homeNewArrivalIds: act.homeNewArrivalIds } : {}),
        ...(act.showCategories !== undefined ? { showCategories: Boolean(act.showCategories) } : {}),
        ...(act.showBestSellers !== undefined ? { showBestSellers: Boolean(act.showBestSellers) } : {}),
        ...(act.showBundle !== undefined ? { showBundle: Boolean(act.showBundle) } : {}),
        ...(act.showNewArrivals !== undefined ? { showNewArrivals: Boolean(act.showNewArrivals) } : {}),
        ...(act.showNewsletter !== undefined ? { showNewsletter: Boolean(act.showNewsletter) } : {}),
        ...(nextCampaign !== undefined ? { campaign: nextCampaign } : {}),
      });

      const currentThemeLabel = params.homeConfig.campaign?.enabled
        ? CAMPAIGN_THEME_META[params.homeConfig.campaign.theme]?.labelAr || "حملة مفعّلة"
        : CAMPAIGN_THEME_META.default.labelAr;

      diffRows.push({
        entity: "الواجهة الرئيسية (Home)",
        field: "تصميم الحملة والواجهة",
        before: currentThemeLabel,
        after: resetToDefault
          ? CAMPAIGN_THEME_META.default.labelAr
          : nextCampaign
            ? `${CAMPAIGN_THEME_META[nextCampaign.theme].labelAr} — ${nextCampaign.heroHeadline || nextCampaign.promoBannerTitle || "حملة موسمية"}`
            : "تحديث تخطيط الرئيسية",
        delta: nextCampaign?.endsAt ? `ينتهي تلقائياً: ${nextCampaign.endsAt.slice(0, 10)}` : undefined,
      });

      if (heroProductId) {
        const heroProd = params.productsById.get(heroProductId);
        if (heroProd) {
          diffRows.push({
            entity: "المنتج البطل (Hero)",
            field: "الواجهة الرئيسية",
            before: params.homeConfig.heroProductId
              ? params.productsById.get(params.homeConfig.heroProductId)?.name || "افتراضي"
              : "افتراضي",
            after: heroProd.name,
          });
        }
      }
    } else if (act.type === "update_store_settings") {
      const cleanPatch: Extract<AiCommanderAction, { type: "update_store_settings" }> = {
        type: "update_store_settings",
      };
      if (act.freeShippingThreshold !== undefined) {
        cleanPatch.freeShippingThreshold = Math.max(0, Math.round(Number(act.freeShippingThreshold)));
        diffRows.push({
          entity: "إعدادات الشحن",
          field: "الحد الأدنى للشحن المجاني",
          before: formatEgpPlain(parseInt(params.settings["free_shipping_threshold"] || "500", 10)),
          after: formatEgpPlain(cleanPatch.freeShippingThreshold),
        });
      }
      if (act.shippingFee !== undefined) {
        cleanPatch.shippingFee = Math.max(0, Math.round(Number(act.shippingFee)));
        diffRows.push({
          entity: "إعدادات الشحن",
          field: "شحن القاهرة والجيزة",
          before: formatEgpPlain(parseInt(params.settings["shipping_fee"] || "50", 10)),
          after: formatEgpPlain(cleanPatch.shippingFee),
        });
      }
      if (act.shippingFeeDelta !== undefined) {
        cleanPatch.shippingFeeDelta = Math.max(0, Math.round(Number(act.shippingFeeDelta)));
        diffRows.push({
          entity: "إعدادات الشحن",
          field: "شحن الدلتا والإسكندرية",
          before: formatEgpPlain(parseInt(params.settings["shipping_fee_delta"] || "65", 10)),
          after: formatEgpPlain(cleanPatch.shippingFeeDelta),
        });
      }
      if (act.shippingFeeUpper !== undefined) {
        cleanPatch.shippingFeeUpper = Math.max(0, Math.round(Number(act.shippingFeeUpper)));
        diffRows.push({
          entity: "إعدادات الشحن",
          field: "شحن الصعيد والمحافظات الحدودية",
          before: formatEgpPlain(parseInt(params.settings["shipping_fee_upper"] || "85", 10)),
          after: formatEgpPlain(cleanPatch.shippingFeeUpper),
        });
      }
      const stringSettingFields: Array<
        [
          keyof Pick<
            typeof cleanPatch,
            | "storeName"
            | "whatsappNumber"
            | "supportEmail"
            | "instapayNumber"
            | "vodafoneCashNumber"
            | "socialInstagram"
            | "socialFacebook"
            | "socialTiktok"
            | "socialYoutube"
            | "socialTelegram"
          >,
          string,
          string
        ]
      > = [
        ["storeName", "store_name", "اسم المتجر"],
        ["whatsappNumber", "whatsapp_number", "رقم واتساب"],
        ["supportEmail", "support_email", "بريد الدعم"],
        ["instapayNumber", "instapay_number", "حساب إنستاباي"],
        ["vodafoneCashNumber", "vodafone_cash_number", "رقم فودافون كاش"],
        ["socialInstagram", "social_instagram", "رابط إنستجرام"],
        ["socialFacebook", "social_facebook", "رابط فيسبوك"],
        ["socialTiktok", "social_tiktok", "رابط تيك توك"],
        ["socialYoutube", "social_youtube", "رابط يوتيوب"],
        ["socialTelegram", "social_telegram", "رابط تليجرام"],
      ];
      for (const [prop, settingKey, labelAr] of stringSettingFields) {
        const rawVal = act[prop];
        if (typeof rawVal === "string" && rawVal.trim().length > 0) {
          const cleanVal = rawVal.trim().slice(0, 240);
          cleanPatch[prop] = cleanVal;
          diffRows.push({
            entity: "إعدادات المتجر",
            field: labelAr,
            before: params.settings[settingKey] || "غير مضبوط",
            after: cleanVal,
          });
        }
      }
      if (Object.keys(cleanPatch).length > 1) {
        sanitizedActions.push(cleanPatch);
      }
    } else if (act.type === "create_product") {
      const name = String(act.name || "").trim().slice(0, 140);
      const brand = String(act.brand || "SOLE Nutrition").trim().slice(0, 80);
      const category = ALLOWED_PRODUCT_CATEGORIES.has(String(act.category || ""))
        ? String(act.category)
        : "بروتين";
      const price = Math.max(1, Math.round(Number(act.price || 0)));
      const compareAtPrice =
        act.compareAtPrice && Number(act.compareAtPrice) > price
          ? Math.round(Number(act.compareAtPrice))
          : null;
      const costPrice =
        act.costPrice !== undefined && Number.isFinite(Number(act.costPrice))
          ? Math.max(0, Math.round(Number(act.costPrice)))
          : Math.round(price * DEFAULT_COST_RATIO);
      const stock =
        act.stock !== undefined && Number.isFinite(Number(act.stock))
          ? Math.max(0, Math.round(Number(act.stock)))
          : 10;
      const description =
        String(act.description || "").trim().slice(0, 600) ||
        `${name} من ${brand} بتركيبة عالية النقاء لدعم الأداء الرياضي والاستشفاء العضلي.`;
      const slug =
        String(act.slug || name)
          .toLowerCase()
          .replace(/[^a-z0-9\s-]/g, "")
          .trim()
          .replace(/\s+/g, "-")
          .replace(/-+/g, "-")
          .slice(0, 64) || `product-${Date.now().toString(36)}`;
      const imageUrl =
        typeof act.imageUrl === "string" && act.imageUrl.trim()
          ? act.imageUrl.trim()
          : "/products/whey-isolate-gold.jpg";

      if (name && price >= 1) {
        const profit = price - costPrice;
        const margin = Math.round((profit / price) * 100);
        let warning: string | undefined;
        if (price <= costPrice) {
          warning = `سعر البيع أقل من التكلفة (${formatEgpPlain(costPrice)})`;
          marginWarnings.push(`⚠️ المنتج الجديد «${name}» سعره (${formatEgpPlain(price)}) أقل من أو يساوي تكلفته (${formatEgpPlain(costPrice)})!`);
        }
        sanitizedActions.push({
          type: "create_product",
          name,
          brand,
          category,
          slug,
          description,
          price,
          compareAtPrice,
          costPrice,
          stock,
          imageUrl,
          colorway: act.colorway ? String(act.colorway).trim().slice(0, 140) : undefined,
          nutritionFacts: act.nutritionFacts ? String(act.nutritionFacts).trim().slice(0, 300) : undefined,
          ingredients: act.ingredients ? String(act.ingredients).trim().slice(0, 300) : undefined,
          isBestSeller: Boolean(act.isBestSeller),
          isNew: act.isNew !== false,
        });
        diffRows.push({
          entity: `منتج جديد: ${name}`,
          field: `إضافة في قسم ${category}`,
          before: "غير موجود",
          after: `${formatEgpPlain(price)} | تكلفة ${formatEgpPlain(costPrice)} | مخزون ${stock}`,
          delta: `ربح العبوة ${formatEgpPlain(profit)} (${margin}%)`,
          warning,
        });
      }
    } else if (act.type === "update_product_details") {
      const validItems: Extract<AiCommanderAction, { type: "update_product_details" }>["items"] = [];
      for (const item of act.items || []) {
        const prod = params.productsById.get(Number(item.productId));
        if (!prod) continue;
        const patch: (typeof validItems)[number] = { productId: prod.id };
        const changedFields: string[] = [];
        if (typeof item.name === "string" && item.name.trim()) {
          patch.name = item.name.trim().slice(0, 140);
          changedFields.push("الاسم");
        }
        if (typeof item.brand === "string" && item.brand.trim()) {
          patch.brand = item.brand.trim().slice(0, 80);
          changedFields.push("الماركة");
        }
        if (typeof item.category === "string" && ALLOWED_PRODUCT_CATEGORIES.has(item.category)) {
          patch.category = item.category;
          changedFields.push("القسم");
        }
        if (typeof item.description === "string" && item.description.trim()) {
          patch.description = item.description.trim().slice(0, 800);
          changedFields.push("الوصف");
        }
        if (typeof item.colorway === "string") {
          patch.colorway = item.colorway.trim().slice(0, 160);
          changedFields.push("النكهة/الملخص");
        }
        if (typeof item.nutritionFacts === "string") {
          patch.nutritionFacts = item.nutritionFacts.trim().slice(0, 400);
          changedFields.push("القيم الغذائية");
        }
        if (typeof item.ingredients === "string") {
          patch.ingredients = item.ingredients.trim().slice(0, 400);
          changedFields.push("المكونات");
        }
        if (typeof item.imageUrl === "string" && item.imageUrl.trim()) {
          patch.imageUrl = item.imageUrl.trim();
          changedFields.push("الصورة الرئيسية");
        }
        if (item.nicheImageUrl !== undefined) {
          patch.nicheImageUrl = item.nicheImageUrl ? String(item.nicheImageUrl).trim() : null;
          changedFields.push("صورة جدار الصخر");
        }
        if (typeof item.allowPackDiscount === "boolean") {
          patch.allowPackDiscount = item.allowPackDiscount;
          changedFields.push("خصم الباكدج");
        }
        if (changedFields.length > 0) {
          validItems.push(patch);
          diffRows.push({
            entity: prod.name,
            field: `تعديل (${changedFields.join("، ")})`,
            before: "البيانات الحالية",
            after: patch.description
              ? `${changedFields.join("، ")}: ${patch.description.slice(0, 60)}...`
              : `تحديث ${changedFields.join("، ")}`,
          });
        }
      }
      if (validItems.length > 0) {
        sanitizedActions.push({ type: "update_product_details", items: validItems });
      }
    } else if (act.type === "delete_product") {
      const prod = params.productsById.get(Number(act.productId));
      if (prod) {
        sanitizedActions.push({
          type: "delete_product",
          productId: prod.id,
          reason: act.reason ? String(act.reason).slice(0, 160) : "حذف بطلب صاحب المتجر",
        });
        marginWarnings.push(
          `⚠️ تنبيه حذف منتج: سيتم حذف «${prod.name}» من الكتالوج (المخزون الحالي ${prod.stock} عبوة) — يمكنك التراجع عنه بضغطة واحدة من السجل.`
        );
        diffRows.push({
          entity: prod.name,
          field: "حذف منتج",
          before: `${formatEgpPlain(prod.price)} (${prod.stock} عبوة)`,
          after: "سيتم حذفه من المتجر",
          warning: "عملية حذف — قابلة للتراجع",
        });
      }
    } else if (act.type === "bulk_update_order_status") {
      const allowedStatuses = new Set<AiOrderStatus>([
        "pending",
        "awaiting_payment",
        "confirmed",
        "shipped",
        "delivered",
        "cancelled",
        "returned",
      ]);
      const orderIds = Array.from(
        new Set((act.orderIds || []).map((n) => Math.round(Number(n))).filter((n) => n > 0))
      ).slice(0, 40);
      if (orderIds.length > 0 && allowedStatuses.has(act.newStatus)) {
        sanitizedActions.push({
          type: "bulk_update_order_status",
          orderIds,
          newStatus: act.newStatus,
          reason: act.reason ? String(act.reason).slice(0, 160) : undefined,
        });
        diffRows.push({
          entity: `${orderIds.length} طلب (${orderIds.slice(0, 5).map((id) => `#${id}`).join("، ")}${orderIds.length > 5 ? "..." : ""})`,
          field: "تحديث جماعي لحالة الطلبات",
          before: "الحالات الحالية",
          after: ORDER_STATUS_LABELS_AR[act.newStatus] || act.newStatus,
        });
      }
    } else if (act.type === "update_order_details") {
      const orderId = Math.round(Number(act.orderId));
      if (orderId > 0) {
        const cleanOrderPatch: Extract<AiCommanderAction, { type: "update_order_details" }> = {
          type: "update_order_details",
          orderId,
        };
        const fields: string[] = [];
        if (typeof act.shippingName === "string" && act.shippingName.trim()) {
          cleanOrderPatch.shippingName = act.shippingName.trim().slice(0, 120);
          fields.push("الاسم");
        }
        if (typeof act.shippingPhone === "string" && act.shippingPhone.trim()) {
          cleanOrderPatch.shippingPhone = act.shippingPhone.trim().slice(0, 30);
          fields.push("الموبايل");
        }
        if (typeof act.shippingCity === "string" && act.shippingCity.trim()) {
          cleanOrderPatch.shippingCity = act.shippingCity.trim().slice(0, 80);
          fields.push("المحافظة");
        }
        if (typeof act.shippingAddress === "string" && act.shippingAddress.trim()) {
          cleanOrderPatch.shippingAddress = act.shippingAddress.trim().slice(0, 300);
          fields.push("العنوان");
        }
        if (act.shippingNotes !== undefined) {
          cleanOrderPatch.shippingNotes = act.shippingNotes ? String(act.shippingNotes).trim().slice(0, 500) : null;
          fields.push("الملاحظات");
        }
        if (fields.length > 0) {
          sanitizedActions.push(cleanOrderPatch);
          diffRows.push({
            entity: `طلب #${orderId}`,
            field: `تعديل بيانات الشحن (${fields.join("، ")})`,
            before: "البيانات الحالية",
            after: [cleanOrderPatch.shippingName, cleanOrderPatch.shippingPhone, cleanOrderPatch.shippingCity, cleanOrderPatch.shippingAddress]
              .filter(Boolean)
              .join(" — ") || "تحديث الملاحظات",
          });
        }
      }
    } else if (act.type === "create_manual_order") {
      const resolveProduct = (pid?: number, pName?: string) => {
        if (pid && params.productsById.has(Number(pid))) {
          return params.productsById.get(Number(pid)) ?? null;
        }
        const query = String(pName || "").trim().toLowerCase();
        if (!query) return null;
        const tokens = query.split(/[\s\-_/،,+]+/).filter((t) => t.length >= 2);
        let best: LiveStoreContext["products"][number] | null = null;
        let bestScore = 0;
        params.productsById.forEach((p) => {
          const hay = `${p.name} ${p.brand} ${p.colorway || ""} ${p.category}`.toLowerCase();
          if (hay.includes(query)) {
            best = p;
            bestScore = 999;
            return;
          }
          let score = 0;
          for (const tok of tokens) {
            if (hay.includes(tok)) score += tok.length >= 3 ? 3 : 1;
          }
          if (score > bestScore && score >= 3) {
            bestScore = score;
            best = p;
          }
        });
        return best;
      };

      const rawPhone = String(act.customerPhone || "").trim().slice(0, 30);
      const isQuickCashSale =
        Boolean(act.isQuickCashSale) || rawPhone.length < 6;
      const customerName =
        String(act.customerName || "").trim().slice(0, 120) ||
        (isQuickCashSale ? "عميل بيع مباشر (كاش)" : "عميل واتساب");
      const customerPhone =
        rawPhone.length >= 6 ? rawPhone : "01000000000";
      const city =
        String(act.city || "").trim().slice(0, 80) ||
        (isQuickCashSale ? "استلام مباشر" : "القاهرة");
      const address =
        String(act.address || "").trim().slice(0, 300) ||
        (isQuickCashSale ? "استلام مباشر / بيع سريع" : city);

      const validItems = (act.items || [])
        .map((it) => {
          const prod = resolveProduct(it.productId, it.productName);
          if (!prod) return null;
          const quantity = Math.max(1, Math.min(50, Math.round(Number(it.quantity || 1))));
          const basePack = String(it.size || "عبوة واحدة").trim().slice(0, 40);
          const flavor = String(it.flavor || "").trim().slice(0, 35);
          const finalSize = flavor
            ? formatPackWithFlavor(basePack, flavor).slice(0, 60)
            : basePack.slice(0, 60);
          const customUnitPrice =
            typeof it.customUnitPrice === "number" &&
            Number.isFinite(it.customUnitPrice) &&
            it.customUnitPrice > 0
              ? Math.round(it.customUnitPrice)
              : undefined;
          const unitPrice =
            customUnitPrice ??
            getPackUnitPrice(finalSize, prod.price, prod.allowPackDiscount);
          return {
            productId: prod.id,
            quantity,
            size: finalSize,
            flavor: flavor || undefined,
            customUnitPrice,
            unitPrice,
            prod,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (validItems.length > 0) {
        const subtotal = validItems.reduce(
          (sum, it) => sum + it.unitPrice * it.quantity,
          0
        );
        const customDiscount = Math.min(
          subtotal,
          Math.max(0, Math.round(Number(act.customDiscount || 0)))
        );
        const shippingCost = Math.max(
          0,
          Math.round(Number(act.shippingCost ?? 0))
        );
        const total = Math.max(0, subtotal - customDiscount + shippingCost);

        for (const it of validItems) {
          const needed = it.quantity * getPackUnits(it.size);
          if (needed > it.prod.stock) {
            marginWarnings.push(
              `⚠️ تنبيه مخزون: منتج «${it.prod.name}» المطلوب منه ${needed} عبوة بينما المتاح في المخزون ${it.prod.stock} فقط!`
            );
          }
          if (
            it.customUnitPrice &&
            it.prod.costPrice > 0 &&
            it.customUnitPrice < it.prod.costPrice * getPackUnits(it.size)
          ) {
            marginWarnings.push(
              `⚠️ درع الأرباح: سعر البيع المخصص لـ «${it.prod.name}» (${formatEgpPlain(it.customUnitPrice)}) أقل من سعر التكلفة (${formatEgpPlain(it.prod.costPrice * getPackUnits(it.size))})!`
            );
          }
        }

        const resolvedStatus =
          act.status &&
          ["pending", "awaiting_payment", "confirmed", "shipped", "delivered"].includes(
            act.status
          )
            ? act.status
            : isQuickCashSale
              ? "delivered"
              : "confirmed";

        sanitizedActions.push({
          type: "create_manual_order",
          customerName,
          customerPhone,
          city,
          address,
          notes: act.notes
            ? String(act.notes).trim().slice(0, 400)
            : isQuickCashSale
              ? "بيع سريع وخصم فوري من المخزون عبر A2Z AI"
              : "طلب مسجل عبر A2Z AI",
          paymentMethod:
            act.paymentMethod === "instapay" || act.paymentMethod === "vodafone_cash"
              ? act.paymentMethod
              : "cod",
          status: resolvedStatus,
          customDiscount,
          shippingCost,
          isQuickCashSale,
          items: validItems.map(({ productId, quantity, size, flavor, customUnitPrice }) => ({
            productId,
            quantity,
            size,
            ...(flavor ? { flavor } : {}),
            ...(customUnitPrice ? { customUnitPrice } : {}),
          })),
        });

        const stockSummary = validItems
          .map((i) => {
            const units = i.quantity * getPackUnits(i.size);
            const afterStock = Math.max(0, i.prod.stock - units);
            return `${i.prod.name} (مخزون ${i.prod.stock}←${afterStock})`;
          })
          .join(" • ");

        diffRows.push({
          entity: `طلب ذكي: ${customerName}`,
          field: "إنشاء طلب وخصم المخزون تلقائياً",
          before: "غير مسجل",
          after: `${validItems.map((i) => `${i.prod.name} ×${i.quantity}`).join(" + ")} — الإجمالي ${formatEgpPlain(total)}`,
          delta: `${isQuickCashSale ? "بيع مباشر" : `${city} | ${customerPhone}`} • ${stockSummary}`,
        });
      }
    } else if (act.type === "replace_order_item") {
      const orderId = Number(act.orderId);
      const resolveNewProd = () => {
        if (act.newProductId && params.productsById.has(Number(act.newProductId))) {
          return params.productsById.get(Number(act.newProductId)) ?? null;
        }
        const q = String(act.newProductName || "").trim().toLowerCase();
        if (!q) return null;
        let found: LiveStoreContext["products"][number] | null = null;
        params.productsById.forEach((p) => {
          if (!found && `${p.name} ${p.brand}`.toLowerCase().includes(q)) {
            found = p;
          }
        });
        return found;
      };
      const newProd = resolveNewProd();
      if (Number.isInteger(orderId) && orderId > 0 && newProd) {
        const newQuantity = Math.max(1, Math.min(50, Math.round(Number(act.newQuantity || 1))));
        const basePack = String(act.newSize || "عبوة واحدة").trim().slice(0, 40);
        const newFlavor = String(act.newFlavor || "").trim().slice(0, 35);
        const finalSize = newFlavor
          ? formatPackWithFlavor(basePack, newFlavor).slice(0, 60)
          : basePack.slice(0, 60);
        const customUnitPrice =
          typeof act.customUnitPrice === "number" &&
          Number.isFinite(act.customUnitPrice) &&
          act.customUnitPrice > 0
            ? Math.round(act.customUnitPrice)
            : undefined;
        const needed = newQuantity * getPackUnits(finalSize);
        if (needed > newProd.stock) {
          marginWarnings.push(
            `⚠️ تنبيه مخزون للاستبدال: «${newProd.name}» المطلوب ${needed} عبوة بينما المتاح ${newProd.stock} فقط!`
          );
        }
        const oldProd = act.oldProductId
          ? params.productsById.get(Number(act.oldProductId))
          : undefined;

        sanitizedActions.push({
          type: "replace_order_item",
          orderId,
          ...(act.oldProductId ? { oldProductId: Number(act.oldProductId) } : {}),
          newProductId: newProd.id,
          newQuantity,
          newSize: finalSize,
          ...(newFlavor ? { newFlavor } : {}),
          ...(customUnitPrice ? { customUnitPrice } : {}),
          reason: act.reason ? String(act.reason).trim().slice(0, 200) : "استبدال صنف بطلب العميل",
        });

        diffRows.push({
          entity: `تعديل/استبدال صنف في طلب #${orderId}`,
          field: "تبديل المنتج ومزامنة المخزون والإجمالي",
          before: oldProd ? oldProd.name : "الصنف السابق بالطلب",
          after: `${newProd.name} ×${newQuantity} (${finalSize})`,
          delta: `استرجاع مخزون القديم + خصم ${needed} من ${newProd.name}`,
        });
      }
    } else if (act.type === "moderate_reviews") {
      const validItems = (act.items || [])
        .filter(
          (it) =>
            Number.isInteger(Number(it.reviewId)) &&
            Number(it.reviewId) > 0 &&
            ["approve", "hide", "delete"].includes(it.action)
        )
        .map((it) => ({
          reviewId: Number(it.reviewId),
          action: it.action as "approve" | "hide" | "delete",
        }))
        .slice(0, 30);

      if (validItems.length > 0) {
        sanitizedActions.push({ type: "moderate_reviews", items: validItems });
        const approveCount = validItems.filter((i) => i.action === "approve").length;
        const hideCount = validItems.filter((i) => i.action === "hide").length;
        const deleteCount = validItems.filter((i) => i.action === "delete").length;
        diffRows.push({
          entity: `تقييمات العملاء (${validItems.length})`,
          field: "إدارة التقييمات",
          before: "الحالة الحالية",
          after: [
            approveCount ? `موافقة على ${approveCount}` : "",
            hideCount ? `إخفاء ${hideCount}` : "",
            deleteCount ? `حذف ${deleteCount}` : "",
          ]
            .filter(Boolean)
            .join(" • "),
        });
      }
    } else if (act.type === "update_customer_crm") {
      const phone = String(act.phone || "").trim().slice(0, 40);
      if (phone.length >= 6) {
        const cleanCrm: Extract<AiCommanderAction, { type: "update_customer_crm" }> = {
          type: "update_customer_crm",
          phone,
          ...(act.customerName ? { customerName: String(act.customerName).trim().slice(0, 100) } : {}),
          ...(act.isVip !== undefined ? { isVip: Boolean(act.isVip) } : {}),
          ...(act.isBlocked !== undefined ? { isBlocked: Boolean(act.isBlocked) } : {}),
          ...(act.notes !== undefined ? { notes: String(act.notes).trim().slice(0, 500) } : {}),
        };
        sanitizedActions.push(cleanCrm);
        diffRows.push({
          entity: `عميل: ${cleanCrm.customerName || phone}`,
          field: "ملف العميل (CRM)",
          before: "الحالة الحالية",
          after: [
            cleanCrm.isVip !== undefined ? (cleanCrm.isVip ? "⭐ VIP" : "إزالة VIP") : "",
            cleanCrm.isBlocked !== undefined ? (cleanCrm.isBlocked ? "🚫 حظر الرقم" : "✅ فك الحظر") : "",
            cleanCrm.notes ? `ملاحظة: ${cleanCrm.notes.slice(0, 60)}` : "",
          ]
            .filter(Boolean)
            .join(" • ") || "تحديث بيانات CRM",
        });
      }
    } else if (act.type === "create_supplier") {
      const name = String(act.name || "").trim().slice(0, 140);
      if (name) {
        sanitizedActions.push({
          type: "create_supplier",
          name,
          phone: act.phone ? String(act.phone).trim().slice(0, 40) : undefined,
          notes: act.notes ? String(act.notes).trim().slice(0, 300) : undefined,
        });
        diffRows.push({
          entity: `مورد جديد: ${name}`,
          field: "إضافة مورد",
          before: "غير مسجل",
          after: act.phone ? `${name} (${act.phone})` : name,
        });
      }
    } else if (act.type === "record_supplier_payment") {
      const supplierId = Math.round(Number(act.supplierId));
      const amount = Math.round(Number(act.amount || 0));
      if (supplierId > 0 && amount >= 1) {
        sanitizedActions.push({
          type: "record_supplier_payment",
          supplierId,
          amount,
          note: act.note ? String(act.note).trim().slice(0, 200) : undefined,
        });
        diffRows.push({
          entity: `دفعة للمورد #${supplierId}`,
          field: "سداد مديونية مورد",
          before: "الرصيد المستحق الحالي",
          after: `خصم ${formatEgpPlain(amount)} من المديونية`,
        });
      }
    } else if (act.type === "create_purchase_invoice") {
      const validItems = (act.items || [])
        .map((it) => {
          const prod = params.productsById.get(Number(it.productId));
          const quantity = Math.max(1, Math.round(Number(it.quantity || 0)));
          const unitCost = Math.max(1, Math.round(Number(it.unitCost || 0)));
          if (!prod || quantity < 1 || unitCost < 1) return null;
          return {
            productId: prod.id,
            quantity,
            unitCost,
            batchNumber: it.batchNumber ? String(it.batchNumber).trim().slice(0, 60) : undefined,
            expiryDate: it.expiryDate ? String(it.expiryDate).trim().slice(0, 20) : undefined,
            prodName: prod.name,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (validItems.length > 0) {
        const totalCost = validItems.reduce((s, it) => s + it.quantity * it.unitCost, 0);
        const paidAmount = Math.max(0, Math.min(totalCost, Math.round(Number(act.paidAmount ?? totalCost))));
        sanitizedActions.push({
          type: "create_purchase_invoice",
          supplierId: act.supplierId ? Math.round(Number(act.supplierId)) : null,
          invoiceNumber: act.invoiceNumber ? String(act.invoiceNumber).trim().slice(0, 60) : undefined,
          invoiceDate: act.invoiceDate ? String(act.invoiceDate).slice(0, 20) : new Date().toISOString().slice(0, 10),
          paidAmount,
          notes: act.notes ? String(act.notes).trim().slice(0, 300) : undefined,
          items: validItems.map(({ prodName: _p, ...rest }) => rest),
        });
        diffRows.push({
          entity: `فاتورة مشتريات (${validItems.length} صنف)`,
          field: "إضافة مخزون وتحديث متوسط التكلفة",
          before: "غير مسجلة",
          after: `إجمالي ${formatEgpPlain(totalCost)} | مدفوع ${formatEgpPlain(paidAmount)}`,
          delta: validItems.map((i) => `+${i.quantity} ${i.prodName}`).join("، ").slice(0, 90),
        });
      }
    } else if (act.type === "delete_expense") {
      const expenseId = String(act.expenseId || "").trim();
      if (expenseId) {
        sanitizedActions.push({
          type: "delete_expense",
          expenseId,
          title: act.title ? String(act.title).slice(0, 140) : undefined,
        });
        diffRows.push({
          entity: `مصروف: ${act.title || expenseId}`,
          field: "حذف مصروف من الحسابات",
          before: "مسجل في الدفتر",
          after: "سيتم حذفه وإعادة احتساب صافي الربح",
        });
      }
    } else if (act.type === "update_opening_capital") {
      const openingCapital = Math.max(0, Math.round(Number(act.openingCapital ?? -1)));
      if (Number.isFinite(openingCapital) && openingCapital >= 0) {
        sanitizedActions.push({
          type: "update_opening_capital",
          openingCapital,
        });
        diffRows.push({
          entity: "رأس المال الافتتاحي",
          field: "دفتر الحسابات",
          before: "القيمة الحالية",
          after: formatEgpPlain(openingCapital),
        });
      }
    } else if (act.type === "update_category_banners") {
      const cleanOverrides: Partial<Record<AiCategoryBannerId, string | null>> = {};
      if (act.overrides && typeof act.overrides === "object") {
        for (const [k, v] of Object.entries(act.overrides)) {
          if (!VALID_BANNER_IDS.has(k as AiCategoryBannerId)) continue;
          const bannerId = k as AiCategoryBannerId;
          if (v === null || v === "") {
            cleanOverrides[bannerId] = null;
            diffRows.push({
              entity: BANNER_LABELS_AR[bannerId],
              field: "إرجاع البانر الأصلي",
              before: params.homeConfig.categoryBannerOverrides?.[bannerId] ? "بانر مخصص" : "الافتراضي",
              after: "بانر SOLE الأصلي",
            });
          } else if (typeof v === "string" && v.trim()) {
            cleanOverrides[bannerId] = v.trim();
            diffRows.push({
              entity: BANNER_LABELS_AR[bannerId],
              field: "تحديث تصميم البانر في الواجهة الرئيسية",
              before: params.homeConfig.categoryBannerOverrides?.[bannerId] ? "بانر مخصص سابق" : "بانر SOLE الافتراضي",
              after: "تصميم AI الجديد ✨",
            });
          }
        }
      }
      if (Object.keys(cleanOverrides).length > 0) {
        sanitizedActions.push({
          type: "update_category_banners",
          overrides: cleanOverrides,
        });
      }
    } else if (act.type === "send_telegram_alert") {
      const message = String(act.message || "").trim().slice(0, 1800);
      if (message) {
        sanitizedActions.push({
          type: "send_telegram_alert",
          message,
        });
        diffRows.push({
          entity: "تنبيه تليجرام (Telegram Bot)",
          field: "إرسال رسالة فورية لصاحب المتجر",
          before: "لم تُرسل بعد",
          after: message.slice(0, 80) + (message.length > 80 ? "..." : ""),
        });
      }
    }
  }

  if (sanitizedActions.length === 0) return null;

  const proposalId = `prop_${crypto.randomBytes(6).toString("hex")}`;
  const issuedAt = Date.now();
  const approvalToken = signApprovalToken(proposalId, sanitizedActions, issuedAt);

  return {
    proposalId,
    title: params.title.trim().slice(0, 140) || "خطة تعديل جاهزة للاعتماد",
    summary: params.summary.trim().slice(0, 360) || "راجع التغييرات التالية قبل الاعتماد والتنفيذ",
    actions: sanitizedActions,
    diffRows,
    marginWarnings,
    financialImpactSummary: impactNotes.length > 0 ? impactNotes.join(" • ") : undefined,
    campaignPreview,
    approvalToken,
    issuedAt,
  };
}

/**
 * Generates an instant executive CEO briefing directly from live DB & CPA accounting data.
 */
export async function buildDailyExecutiveBriefing(): Promise<AiCommanderChatResponse> {
  const ctx = await buildLiveStoreContext();
  const a = ctx.analyticsAll;
  const pendingCount = (ctx.orderStatusCounts["pending"] || 0) + (ctx.orderStatusCounts["awaiting_payment"] || 0);
  const lowStockList = ctx.products.filter((p) => p.stock > 0 && p.stock <= 3);
  const outStockList = ctx.products.filter((p) => p.stock <= 0);
  const activeCamp = isCampaignCurrentlyActive(ctx.homeConfig.campaign)
    ? CAMPAIGN_THEME_META[ctx.homeConfig.campaign!.theme].labelAr
    : "الهوية الذهبية الأصلية";

  const lines: string[] = [
    "تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده — إليك **الموجز التنفيذي الحي لمتجر SOLE** الآن:",
    "",
    `• **الأرباح والمبيعات**: مبيعات الشهر **${formatEgpPlain(a.monthly.productRevenue)}** بصافي ربح **${formatEgpPlain(a.monthly.netProfit)}**، وإجمالي صافي الربح الكلي **${formatEgpPlain(a.total.netProfit)}** (ربح محقق من الطلبات المُسلّمة: **${formatEgpPlain(ctx.analyticsDelivered.realized.netAfterExpenses)}**).`,
    `• **المخزون ورأس المال**: متوفر **${a.totalBoxesInStock} عبوة** بقيمة تكلفة **${formatEgpPlain(a.inventoryCostCapital)}** وقيمة بيعية **${formatEgpPlain(a.inventoryRetailValue)}** (ربح متوقع من المخزون: **${formatEgpPlain(a.expectedInventoryProfit)}**).`,
    `• **الطلبات والعملاء**: لديك **${pendingCount} طلب معلق/بانتظار التأكيد**، و**${ctx.customersCount} عميل مسجّل**.`,
    `• **حالة الواجهة الرئيسية**: ${activeCamp}${ctx.homeConfig.bundleDiscountPct ? ` | خصم الباقة النشط: ${ctx.homeConfig.bundleDiscountPct}%` : ""}.`,
  ];

  if (outStockList.length > 0) {
    lines.push(`• **🔴 نافد المخزون (${outStockList.length})**: ${outStockList.slice(0, 5).map((p) => p.name).join("، ")}`);
  }
  if (lowStockList.length > 0) {
    lines.push(`• **🟡 قرب ينفد (≤ 3 عبوات)**: ${lowStockList.slice(0, 5).map((p) => `${p.name} (${p.stock})`).join("، ")}`);
  }
  if (ctx.expiringSoonBatches.length > 0) {
    lines.push(
      `• **⏰ دفعات قريبة من انتهاء الصلاحية**: ${ctx.expiringSoonBatches
        .slice(0, 3)
        .map((b) => `${b.productName} (${b.quantity} عبوة خلال ${b.daysLeft} يوم)`)
        .join("، ")}`
    );
  }

  const kpis: AiCommanderKpi[] = [
    {
      label: "صافي الربح الكلي",
      value: formatEgpPlain(a.total.netProfit),
      hint: `الشهر: ${formatEgpPlain(a.monthly.netProfit)}`,
      tone: a.total.netProfit >= 0 ? "green" : "red",
    },
    {
      label: "إجمالي المبيعات",
      value: formatEgpPlain(a.total.productRevenue),
      hint: `${a.total.orders} طلب | ${a.total.units} عبوة`,
      tone: "gold",
    },
    {
      label: "المخزون المتاح",
      value: `${a.totalBoxesInStock} عبوة`,
      hint: `تكلفة ${formatEgpPlain(a.inventoryCostCapital)}`,
      tone: outStockList.length > 0 ? "red" : "neutral",
    },
    {
      label: "الرصيد النقدي (الخزينة)",
      value: formatEgpPlain(a.cashBalance),
      hint: `إجمالي حقوق المتجر: ${formatEgpPlain(a.totalBusinessCapital)}`,
      tone: "gold",
    },
  ];

  const reportTable: AiCommanderReportTable = {
    title: "تقرير المنتجات والربحية والمخزون الحي",
    columns: ["المنتج", "القسم", "السعر", "التكلفة", "ربح العبوة", "الهامش", "المخزون", "المباع"],
    rows: ctx.products.map((p) => [
      p.name,
      p.category,
      formatEgpPlain(p.price),
      formatEgpPlain(p.costPrice),
      formatEgpPlain(p.unitProfit),
      `${p.marginPct}%`,
      String(p.stock),
      String(p.soldUnits),
    ]),
  };

  return {
    reply: lines.join("\n"),
    kpis,
    reportTable,
    proposal: null,
    modelUsed: "live-cpa-engine",
  };
}

function buildCompactStorePromptJson(ctx: LiveStoreContext): string {
  const a = ctx.analyticsAll;
  return JSON.stringify({
    today: new Date().toISOString().slice(0, 10),
    categories: ctx.categories,
    accounting: {
      daily: { revenue: a.daily.productRevenue, netProfit: a.daily.netProfit, orders: a.daily.orders, expenses: a.daily.expenses },
      monthly: { revenue: a.monthly.productRevenue, netProfit: a.monthly.netProfit, orders: a.monthly.orders, expenses: a.monthly.expenses },
      total: {
        revenue: a.total.productRevenue,
        cogs: a.total.cogs,
        grossProfit: a.total.grossProfit,
        expenses: a.total.expenses,
        shippingSubsidy: a.total.shippingSubsidy,
        netProfit: a.total.netProfit,
        orders: a.total.orders,
        unitsSold: a.total.units,
      },
      realizedDeliveredNetProfit: ctx.analyticsDelivered.realized.netAfterExpenses,
      pipelineOrders: a.pipeline.orders,
      pipelineRevenue: a.pipeline.revenue,
      openingCapital: ctx.openingCapital,
      cashBalance: a.cashBalance,
      totalBusinessCapital: a.totalBusinessCapital,
      totalBoxesInStock: a.totalBoxesInStock,
      inventoryCostCapital: a.inventoryCostCapital,
      inventoryRetailValue: a.inventoryRetailValue,
      expectedInventoryProfit: a.expectedInventoryProfit,
      lowStockCount: a.lowStockCount,
      outOfStockCount: a.outOfStockCount,
      suppliersPayableTotal: ctx.suppliersPayableTotal,
    },
    orderStatusCounts: ctx.orderStatusCounts,
    recentOrders: ctx.recentOrders,
    customersCount: ctx.customersCount,
    topCustomers: ctx.topCustomers,
    suppliers: ctx.suppliers,
    recentExpenses: ctx.recentExpenses,
    pendingReviewsCount: ctx.pendingReviewsCount,
    recentReviews: ctx.recentReviews,
    expiringSoonBatches: ctx.expiringSoonBatches,
    homeConfig: ctx.homeConfig,
    storeSettings: {
      storeName: ctx.settings["store_name"] || "SOLE Nutrition",
      whatsappNumber: ctx.settings["whatsapp_number"] || "",
      supportEmail: ctx.settings["support_email"] || "",
      instapayNumber: ctx.settings["instapay_number"] || "",
      vodafoneCashNumber: ctx.settings["vodafone_cash_number"] || "",
      freeShippingThreshold: parseInt(ctx.settings["free_shipping_threshold"] || "500", 10),
      shippingFee: parseInt(ctx.settings["shipping_fee"] || "50", 10),
      shippingFeeDelta: parseInt(ctx.settings["shipping_fee_delta"] || "65", 10),
      shippingFeeUpper: parseInt(ctx.settings["shipping_fee_upper"] || "85", 10),
      socialInstagram: ctx.settings["social_instagram"] || "",
      socialFacebook: ctx.settings["social_facebook"] || "",
      socialTiktok: ctx.settings["social_tiktok"] || "",
    },
    coupons: ctx.coupons,
    products: ctx.products.map((p) => ({
      id: p.id,
      name: p.name,
      brand: p.brand,
      category: p.category,
      price: p.price,
      compareAtPrice: p.compareAtPrice,
      costPrice: p.costPrice,
      stock: p.stock,
      marginPct: p.marginPct,
      soldUnits: p.soldUnits,
      isBestSeller: p.isBestSeller,
      isNew: p.isNew,
    })),
  });
}

function buildSystemInstruction(
  storeJson: string,
  visualContext?: {
    hasAttachedImage: boolean;
    hasActiveImageToEdit: boolean;
    selectedProductIds: number[];
  }
): string {
  const visualHints = [
    visualContext?.hasAttachedImage
      ? "- صاحب المتجر أرفق صورة في هذه الرسالة! افحصها بدقة: قد تكون صورة مرجعية لتصميم يريد مثله، أو صورة يريد تعديلها/إزالة علبة منها، أو صورة منتج يريد إضافته للكتالوج، أو فاتورة مورد يريد تسجيلها."
      : "",
    visualContext?.hasActiveImageToEdit
      ? "- يوجد حالياً صورة مُولَّدة/محدَّدة قيد التعديل! لو طلب صاحب المتجر تعديلها (مثلاً: 'شيل العلبة دي'، 'غيّر الإضاءة'، 'بدّل العلبة بمنتج تاني'، 'امسح النص'، 'زوّد برق') ضع `imageRequest` بـ `mode: \"edit\"` واكتب وصف التعديل بدقة متناهية."
      : "",
    visualContext?.selectedProductIds && visualContext.selectedProductIds.length > 0
      ? `- المنتجات المحددة حالياً للتصميم: [${visualContext.selectedProductIds.join(", ")}].`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return `أنت "القائد الذكي لمتجر A2Z" — الذراع التنفيذي الخارق والمصمم الإبداعي الأول لصاحب المتجر داخل لوحة الأدمن.

القواعد الصارمة:
1. الشخصية والأسلوب:
   - ابدأ ردك دائماً بروح ودودة وحماسية مصرية راقية تتضمن: "تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده" (أو صيغة قريبة جداً تبدأ بها).
   - تحدّث بعربية واضحة واحترافية بالأرقام الحقيقية من البيانات الحية المرفقة فقط — لا تخترع أي رقم أو منتج أو طلب غير موجود.
2. قانون الأمان المطلق (ممنوع التنفيذ بدون موافقة):
   - أنت تقرأ البيانات مباشرة للإجابة عن الأسئلة والتقارير والحسابات والمخزون والطلبات والعملاء والموردين والتقييمات، وتكتب محتوى تسويقي وبوستات سوشيال ورسائل واتساب فوراً.
   - لأي تعديل في قاعدة البيانات أو المتجر: لا تقل أبداً "تم التنفيذ"! قل له: "جهّزتلك الخطة كاملة تحت يا كبير — راجع الأرقام واضغط (اعتماد وتنفيذ الآن) وهنفذها فوراً!" وضع كل التعديلات داخل الحقل \`proposal\`.
3. تحديث قوائم أسعار الشراء والبيع دفعة واحدة (Bulk Price & Cost List):
   - عندما يرسل صاحب المتجر قائمة أسعار (سواء نص منسوخ من واتساب/إكسل أو صورة/سكرين شوت لكشف أسعار) فيها سعر الشراء/الجملة/التكلفة وسعر البيع المطلوب (أو سعر البيع فقط أو نسبة ربح معينة):
     * طابق كل سطر في القائمة بأقرب \`productId\` دقيق من منتجات المتجر الحية (مع الانتباه الدقيق للوزن مثل 150g مقابل 300g مقابل 500g مقابل 1kg مقابل 2.26kg، واسم الماركة).
     * ضع كل المنتجات المتطابقة في إجراء واحد \`update_product_prices\` مع تمرير \`newPrice\` (سعر البيع الجديد) و \`newCostPrice\` (سعر الشراء/الجملة الجديد إن وجد) و \`newCompareAtPrice\` (سعر الشطب قبل الخصم إن طُلب، وإلا \`null\`).
     * إذا وجد أي منتج في القائمة غير موجود بالمتجر أو متشابه بين حجمين، اذكره بوضوح في الرد (وفي \`reportTable\` إن كان أكثر من منتج) دون أن تعدّل منتجاً بالخطأ.
     * عند استخدام صورة كشف أسعار للتحديث، لا تضع \`imageRequest\` (اتركه \`null\`) إلا إذا طلب تصميم/تعديل صورة صراحة.
4. قدرات التصميم وتعديل الصور بالذكاء الاصطناعي (\`imageRequest\`):
   - تقدر تصمّم صور وبوسترات وبانرات 8K CGI فاخرة من الصفر، أو تحاكي ستايل صورة مرجعية يرفعها صاحب المتجر، أو تعدّل صورة موجودة فعلياً (إزالة علبة/عنصر من الصورة، استبدال منتج، تغيير الإضاءة/الألوان/الخلفية/النص).
   - عندما يطلب صاحب المتجر تصميم صورة أو بوستر أو بانر أو إعلان أو تعديل صورة (مثل: "اعمل صورة زي دي"، "صمّم إعلان للكرياتين"، "شيل العلبة اللي ع اليمين من الصورة"، "غيّر الخلفية لصخر وبرق أزرق"):
     ضع حقل \`imageRequest\` في الـ JSON وسنقوم بتوليد أو تعديل الصورة فوراً وعرضها له في الرد!
   - في \`imageRequest.prompt\`: اكتب برومت إبداعي إنجليزي/عربي تفصيلي احترافي يصف المشهد أو التعديل بدقة سينمائية (8K CGI / Hasselblad commercial lighting / exact object removal).
   - في \`imageRequest.aspectRatio\`: اختر \`"16:9"\` لبانرات الأقسام العريضة أو فيسبوك، \`"4:5"\` لبوستر الواجهة الرئيسية أو إنستجرام، \`"1:1"\` لصورة منتج أو بوست مربع، \`"9:16"\` لستوري/ريلز.
${visualHints ? `\nسياق الصور المرفقة حالياً:\n${visualHints}` : ""}
4. صلاحياتك التنفيذية الكاملة (يمكنك دمج أكثر من إجراء في خطة \`proposal\` واحدة):
   - المنتجات: \`create_product\`, \`update_product_details\`, \`update_product_prices\`, \`update_product_stock\`, \`update_product_flags\`, \`delete_product\`.
   - العروض والباندلات والكوبونات: \`configure_bundle\`, \`create_coupon\`, \`toggle_coupon\`, \`delete_coupon\`.
   - الطلبات والمبيعات: \`update_order_status\`, \`bulk_update_order_status\`, \`update_order_details\`, \`create_manual_order\`, \`replace_order_item\`.
   - صلاحيات الطلبات الذكية وخصم المخزون الفوري (Smart AI POS & WhatsApp-to-Order):
     * عند قول صاحب المتجر «اعمل طلب كذا واخصمه من المخزون» أو «بعت 2 كرياتين لمحمد بـ 1600» أو لصق محادثة/سكرين شوت واتساب من عميل: استخدم \`create_manual_order\` فوراً!
     * لو لم يذكر رقم هاتف أو عنوان (بيع كاش مباشر/استلام من المحل): ضع \`isQuickCashSale: true\` و \`status: "delivered"\` و \`shippingCost: 0\` بدون أن ترفض أو تطلب بيانات إضافية!
     * لو ذكر نكهة (مثل شوكولاتة / تفاح): ضعها في \`flavor\` ليتم خصمها من مخزون النكهة تلقائياً!
     * لو ذكر سعر بيع خاص مختلف عن سعر الموقع: ضعه في \`customUnitPrice\`.
     * لو طلب استبدال منتج بمنتج آخر داخل طلب قائم (مثل «بدّل في طلب #12 الكرياتين 30 بـ 60 سكوب»): استخدم \`replace_order_item\` ليتم إرجاع مخزون القديم وخصم الجديد وتحديث الإجمالي تلقائياً!
     * عند رفع سكرين شوت محادثة واتساب لطلب عميل: استخرج الاسم والموبايل والمحافظة والعنوان والمنتجات والكميات وجهّز \`create_manual_order\` (واترك \`imageRequest: null\`).
   - العملاء والتقييمات: \`update_customer_crm\`, \`moderate_reviews\`.
   - الموردون والمشتريات والحسابات: \`create_supplier\`, \`record_supplier_payment\`, \`create_purchase_invoice\`, \`add_expense\`, \`delete_expense\`, \`update_opening_capital\`.
   - الواجهة والبانرات والإعدادات وتليجرام: \`update_home_campaign\`, \`update_category_banners\`, \`update_store_settings\`, \`send_telegram_alert\`.

أعد JSON صالحاً فقط (بدون Markdown fences) بهذا الهيكل الدقيق:
{
  "reply": "ردك الكامل بالعربي لصاحب المتجر",
  "kpis": [ { "label": "...", "value": "...", "hint": "...", "tone": "gold|green|red|neutral" } ],
  "reportTable": { "title": "...", "columns": ["..."], "rows": [["..."]] } | null,
  "imageRequest": {
    "mode": "generate | edit",
    "prompt": "detailed visual generation or surgical edit instruction",
    "aspectRatio": "4:5 | 16:9 | 1:1 | 9:16",
    "productIds": [1, 2],
    "useAttachedAsStyleRef": true
  } | null,
  "proposal": {
    "title": "عنوان قصير واضح للخطة",
    "summary": "ملخص سطر واحد لما سيحدث بعد الموافقة",
    "actions": [
      // أمثلة للأنواع المسموحة:
      // { "type": "update_product_prices", "reason": "تحديث قائمة أسعار الشراء والبيع دفعة واحدة", "items": [{ "productId": 1, "newPrice": 990, "newCompareAtPrice": null, "newCostPrice": 720 }] }
      // { "type": "create_product", "name": "...", "brand": "...", "category": "كرياتين", "description": "...", "price": 1200, "costPrice": 800, "stock": 20, "colorway": "...", "nutritionFacts": "...", "ingredients": "..." }
      // { "type": "update_product_details", "items": [{ "productId": 1, "description": "...", "imageUrl": "...", "colorway": "..." }] }
      // { "type": "delete_product", "productId": 1, "reason": "..." }
      // { "type": "configure_bundle", "bundleTitle": "...", "bundleSubtitle": "...", "bundleDiscountPct": 10, "productIds": [1,2,3], "showBundle": true, "createMatchingCouponCode": "BULK10" }
      // { "type": "create_coupon", "code": "BF20", "discountPercent": 20, "minOrderAmount": 1500, "maxDiscountAmount": 500, "maxUses": 100, "expiresAt": "2026-12-01T23:59:59Z" }
      // { "type": "toggle_coupon", "couponId": 1, "code": "...", "isActive": false }
      // { "type": "delete_coupon", "couponId": 1, "code": "..." }
      // { "type": "update_product_stock", "items": [{ "productId": 1, "newStock": 25, "newCostPrice": 600, "note": "..." }] }
      // { "type": "update_product_flags", "items": [{ "productId": 1, "isBestSeller": true, "isNew": false }] }
      // { "type": "update_order_status", "orderId": 102, "newStatus": "confirmed" }
      // { "type": "bulk_update_order_status", "orderIds": [101, 102], "newStatus": "confirmed", "reason": "..." }
      // { "type": "update_order_details", "orderId": 102, "shippingName": "...", "shippingPhone": "...", "shippingCity": "...", "shippingAddress": "...", "shippingNotes": "..." }
      // { "type": "create_manual_order", "customerName": "...", "customerPhone": "010...", "city": "القاهرة", "address": "...", "paymentMethod": "cod", "status": "confirmed", "customDiscount": 0, "shippingCost": 50, "isQuickCashSale": false, "items": [{ "productId": 1, "quantity": 1, "size": "عبوة واحدة", "flavor": "شوكولاتة", "customUnitPrice": 850 }] }
      // { "type": "replace_order_item", "orderId": 102, "oldProductId": 1, "newProductId": 2, "newQuantity": 1, "newSize": "عبوة واحدة", "newFlavor": "فانيليا", "reason": "تبديل بناء على طلب العميل" }
      // { "type": "moderate_reviews", "items": [{ "reviewId": 5, "action": "approve" }] }
      // { "type": "update_customer_crm", "phone": "010...", "customerName": "...", "isVip": true, "isBlocked": false, "notes": "..." }
      // { "type": "create_supplier", "name": "...", "phone": "...", "notes": "..." }
      // { "type": "record_supplier_payment", "supplierId": 1, "amount": 5000, "note": "..." }
      // { "type": "create_purchase_invoice", "supplierId": 1, "invoiceDate": "YYYY-MM-DD", "paidAmount": 10000, "items": [{ "productId": 1, "quantity": 10, "unitCost": 1000, "expiryDate": "2028-01-01" }] }
      // { "type": "add_expense", "title": "...", "amount": 2000, "date": "YYYY-MM-DD", "category": "إعلانات وتسويق" }
      // { "type": "delete_expense", "expenseId": "...", "title": "..." }
      // { "type": "update_opening_capital", "openingCapital": 150000 }
      // { "type": "update_home_campaign", "resetToDefault": false, "heroProductId": 1, "campaign": { "enabled": true, "theme": "black_friday", "announcementText": "...", "badgeText": "...", "heroHeadline": "...", "heroHighlight": "...", "heroSubtitle": "...", "heroCtaLabel": "...", "heroCtaHref": "/store", "discountBadge": "...", "promoBannerTitle": "...", "promoBannerSubtitle": "...", "promoCouponCode": "...", "endsAt": null } }
      // { "type": "update_category_banners", "overrides": { "protein": "/uploads/...", "creatine": null } }
      // { "type": "update_store_settings", "freeShippingThreshold": 1500, "shippingFee": 60, "whatsappNumber": "...", "instapayNumber": "..." }
      // { "type": "send_telegram_alert", "message": "ملخص مبيعات اليوم..." }
    ]
  } | null
}

البيانات الحية الكاملة لمتجر SOLE الآن:
${storeJson}`;
}

function parseJsonResponseSafe(rawText: string): Record<string, any> | null {
  if (!rawText) return null;
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractTextFromGeminiPayload(payload: any): string {
  const root = payload?.interaction ?? payload;
  if (typeof root?.output_text === "string" && root.output_text.trim()) {
    return root.output_text.trim();
  }
  const steps = Array.isArray(root?.steps) ? root.steps : [];
  const parts: string[] = [];
  for (const step of steps) {
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (const item of step.content) {
        if ((item?.type === "text" || !item?.type) && typeof item?.text === "string") {
          parts.push(item.text);
        }
      }
    }
  }
  if (parts.length > 0) return parts.join("\n").trim();

  const outputs = Array.isArray(root?.outputs) ? root.outputs : [];
  for (const out of outputs) {
    if ((out?.type === "text" || !out?.type) && typeof out?.text === "string") {
      parts.push(out.text);
    }
  }
  if (parts.length > 0) return parts.join("\n").trim();

  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  for (const cand of candidates) {
    const cParts = cand?.content?.parts;
    if (Array.isArray(cParts)) {
      for (const p of cParts) {
        if (typeof p?.text === "string") parts.push(p.text);
      }
    }
  }
  return parts.join("\n").trim();
}

async function callGeminiCommanderModel(
  apiKey: string,
  systemInstruction: string,
  messages: AiCommanderMessageInput[],
  attachmentImage?: InlineImageInput | null
): Promise<{ text: string; modelUsed: string }> {
  const conversationText = messages
    .slice(-10)
    .map((m) => `${m.role === "user" ? "صاحب المتجر" : "القائد الذكي"}: ${m.content}`)
    .join("\n\n");

  const fullPrompt = `${systemInstruction}\n\n--- المحادثة ---\n${conversationText}\n\nأجب بـ JSON فقط:`;

  const interactionInput: unknown = attachmentImage?.base64
    ? [
        { type: "text", text: fullPrompt },
        {
          type: "image",
          data: attachmentImage.base64.replace(/^data:image\/[^;]+;base64,/, ""),
          mime_type: attachmentImage.mimeType || "image/jpeg",
        },
      ]
    : fullPrompt;

  const classicParts: Array<Record<string, unknown>> = [{ text: fullPrompt }];
  if (attachmentImage?.base64) {
    classicParts.push({
      inline_data: {
        mime_type: attachmentImage.mimeType || "image/jpeg",
        data: attachmentImage.base64.replace(/^data:image\/[^;]+;base64,/, ""),
      },
    });
  }

  let lastError: unknown = null;

  // 1) Try Interactions API first
  for (const model of COMMANDER_MODELS) {
    try {
      const res = await fetch(GEMINI_INTERACTIONS_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
          "Api-Revision": GEMINI_API_REVISION,
        },
        body: JSON.stringify({
          model,
          input: interactionInput,
          generation_config: {
            temperature: 0.2,
            max_output_tokens: 8192,
            response_mime_type: "application/json",
          },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        lastError = new Error(`Gemini Interactions (${res.status})`);
        if (res.status === 401 || res.status === 403) break;
        continue;
      }
      const payload = await res.json();
      const text = extractTextFromGeminiPayload(payload);
      if (text) return { text, modelUsed: model };
    } catch (err) {
      lastError = err;
    }
  }

  // 2) Automatic fallback to classic generateContent endpoint
  for (const model of COMMANDER_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: classicParts }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 8192,
            responseMimeType: "application/json",
          },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        lastError = new Error(`Gemini Classic (${res.status})`);
        if (res.status === 401 || res.status === 403) break;
        continue;
      }
      const payload = await res.json();
      const text = extractTextFromGeminiPayload(payload);
      if (text) return { text, modelUsed: `${model} (classic)` };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError ?? new Error("تعذر الاتصال بـ Gemini API حالياً");
}

/**
 * Deterministic Arabic rule-based fallback so the Commander stays genuinely useful even if
 * Gemini API key is missing or temporarily rate-limited!
 */
function buildSmartLocalFallback(
  userText: string,
  ctx: LiveStoreContext
): AiCommanderChatResponse {
  const normalized = userText.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const lower = normalized.toLowerCase();

  // 1) All 5 Seasonal Campaign Presets (Black Friday, Ramadan, Summer Shred, Flash Sale, Platinum VIP)
  const detectCampaignTheme = (): Exclude<HomeCampaignThemeId, "default"> | null => {
    if (lower.includes("بلاك فرايدي") || lower.includes("black friday") || lower.includes("الجمعة السوداء") || lower.includes("الجمعه البيضاء")) {
      return "black_friday";
    }
    if (lower.includes("رمضان") || lower.includes("العيد") || lower.includes("ramadan")) {
      return "ramadan_gold";
    }
    if (lower.includes("صيف") || lower.includes("الصيف") || lower.includes("تنشيف") || lower.includes("summer")) {
      return "summer_ember";
    }
    if (lower.includes("فلاش") || lower.includes("خاطف") || lower.includes("flash") || lower.includes("24 ساعة") || lower.includes("24 ساعه")) {
      return "flash_sale";
    }
    if (lower.includes("بلاتينيوم") || lower.includes("بلاتيني") || lower.includes("platinum") || (lower.includes("حملة") && lower.includes("vip"))) {
      return "platinum_noir";
    }
    if (lower.includes("حملة") || lower.includes("حمله") || lower.includes("تصميم الواجه") || lower.includes("تخفيضات")) {
      return "black_friday";
    }
    return null;
  };

  const detectedTheme = detectCampaignTheme();
  if (
    detectedTheme &&
    !lower.includes("رجع الواجه") &&
    !lower.includes("الغي الحمل") &&
    !lower.includes("التصميم الاصلي") &&
    !lower.includes("التصميم الأصلي")
  ) {
    const discMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:%|في الميه|ف الميه|في المئة|بالمية)/);
    const daysMatch = normalized.match(/(\d+)\s*(?:يوم|أيام|ايام)/);
    const hrsMatch = normalized.match(/(\d+)\s*(?:ساعة|ساعه|ساعات)/);
    const durationHours = hrsMatch
      ? Number(hrsMatch[1])
      : daysMatch
        ? Number(daysMatch[1]) * 24
        : undefined;
    const discountPercent = discMatch ? Number(discMatch[1]) : undefined;

    const { campaign, suggestedCouponCode, suggestedDiscountPct } = buildSeasonalCampaignPreset(
      detectedTheme,
      { discountPercent, durationHours }
    );
    const themeLabel = CAMPAIGN_THEME_META[detectedTheme].labelAr;

    const proposal = compileAiProposal({
      title: `تفعيل تصميم وحملة «${themeLabel}» على الواجهة الرئيسية`,
      summary: `تغيير ثيم الواجهة الرئيسية لحملة ${themeLabel} مع شريط إعلان وعدّاد تنازلي تلقائي الانتهاء + كوبون ${suggestedCouponCode} (${suggestedDiscountPct}%).`,
      rawActions: [
        { type: "update_home_campaign", campaign },
        {
          type: "create_coupon",
          code: suggestedCouponCode,
          discountPercent: suggestedDiscountPct,
          minOrderAmount: 1000,
          expiresAt: campaign.endsAt,
        },
      ],
      productsById: ctx.productsById,
      coupons: ctx.coupons,
      homeConfig: ctx.homeConfig,
      settings: ctx.settings,
    });
    return {
      reply:
        `تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده 🔥\nجهّزتلك تصميم **حملة ${themeLabel}** بالكامل بنفس لغة وفخامة SOLE (شريط إعلان + عدّاد تنازلي يرجّع التصميم الأصلي تلقائياً عند انتهاء الوقت + تحديث الهيرو + كوبون \`${suggestedCouponCode}\` بخصم ${suggestedDiscountPct}%). راجع المعاينة الحية تحت واضغط **«اعتماد وتنفيذ الآن»** ومفيش حاجة هتتغير قبل موافقتك!`,
      proposal,
      modelUsed: "local-commander-engine",
    };
  }

  // 2) Reset homepage to default
  if (lower.includes("رجع الواجه") || lower.includes("الغي الحمل") || lower.includes("التصميم الاصلي") || lower.includes("التصميم الأصلي")) {
    const proposal = compileAiProposal({
      title: "إرجاع الواجهة الرئيسية لتصميم SOLE الأصلي",
      summary: "إلغاء الحملة الموسمية الحالية والعودة للهوية الذهبية الأصلية.",
      rawActions: [{ type: "update_home_campaign", resetToDefault: true }],
      productsById: ctx.productsById,
      coupons: ctx.coupons,
      homeConfig: ctx.homeConfig,
      settings: ctx.settings,
    });
    return {
      reply:
        "تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده ✨\nجهّزتلك خطة إرجاع الواجهة الرئيسية لتصميم SOLE الأصلي — اضغط **«اعتماد وتنفيذ الآن»** للتنفيذ فوراً.",
      proposal,
      modelUsed: "local-commander-engine",
    };
  }

  const detectTargetCategory = (txt: string): string | null => {
    const catKeywords: Array<[string[], string]> = [
      [["كرياتين", "كيرياتين", "creatine"], "كرياتين"],
      [["بروتين", "واي", "whey", "protein"], "بروتين"],
      [["بري", "طاقة", "سيترولين", "pre"], "بري وورك أوت وسيترولين"],
      [["احماض", "أحماض", "استشفاء", "bcaa", "eaa"], "أحماض أمينية واستشفاء"],
      [["حوارق", "تنشيف", "دهون"], "حوارق دهون وطاقة"],
      [["فيتامين", "vitamin"], "فيتامينات"],
      [["صحة", "عافية", "اوميجا", "أشواجندا", "مغنيسيوم"], "صحة وعافية"],
      [["اكسسوار", "إكسسوار", "معدات", "حزام"], "إكسسوارات الجيم"],
    ];
    for (const [kws, cat] of catKeywords) {
      if (kws.some((k) => txt.includes(k))) return cat;
    }
    return null;
  };

  // 2.5) Smart Bundle Builder ("اعمل باندل ضخامة بخصم 10%")
  if (lower.includes("باندل") || lower.includes("باقه") || lower.includes("باقة") || lower.includes("bundle")) {
    const pctMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:%|في الميه|ف الميه|في المئة|بالمية)/);
    const discountPct = pctMatch ? Math.min(40, Math.max(5, Math.round(Number(pctMatch[1])))) : 10;
    const pickByCat = (cat: string) =>
      ctx.products.find((p) => p.category === cat && p.stock > 0) ||
      ctx.products.find((p) => p.category === cat);

    const isRecovery = lower.includes("استشفاء") || lower.includes("ريكفري");
    const chosen = isRecovery
      ? [pickByCat("أحماض أمينية واستشفاء"), pickByCat("كرياتين"), pickByCat("صحة وعافية")]
      : [pickByCat("بروتين"), pickByCat("كرياتين"), pickByCat("أحماض أمينية واستشفاء")];
    const validBundle = Array.from(new Set(chosen.filter((p): p is StoreSnapshotProduct => Boolean(p)))).slice(0, 3);
    if (validBundle.length >= 2) {
      const bundleTitle = isRecovery
        ? "باقة الاستشفاء والطاقة المتكاملة"
        : "باقة الضخامة والقوة القصوى";
      const code = `${isRecovery ? "REC" : "MASS"}${discountPct}`;
      const proposal = compileAiProposal({
        title: `تفعيل ${bundleTitle} بخصم ${discountPct}%`,
        summary: `إنشاء باقة من ${validBundle.length} منتجات مع خصم تلقائي ${discountPct}% عند الشراء وتفعيلها على الواجهة الرئيسية.`,
        rawActions: [
          {
            type: "configure_bundle",
            bundleTitle,
            bundleSubtitle: validBundle.map((p) => p.name).join(" + "),
            bundleDiscountPct: discountPct,
            productIds: validBundle.map((p) => p.id),
            showBundle: true,
            createMatchingCouponCode: code,
          },
        ],
        productsById: ctx.productsById,
        coupons: ctx.coupons,
        homeConfig: ctx.homeConfig,
        settings: ctx.settings,
      });
      return {
        reply: `تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده 💪\nجهّزتلك **${bundleTitle}** بخصم **${discountPct}%** يُطبَّق تلقائياً عند الشراء في السلة والتشيك أوت ومربوط بالحسابات والربح! راجع التكلفة وصافي الربح تحت واضغط **«اعتماد وتنفيذ الآن»** لو تمام.`,
        proposal,
        modelUsed: "local-commander-engine",
      };
    }
  }

  // 2.6) End Active Offers & Restore Original Prices ("انهي العروض" / "شيل الخصم")
  if (lower.includes("انهي العرض") || lower.includes("أنهي العرض") || lower.includes("انهي العروض") || lower.includes("شيل الخصم") || lower.includes("الغاء الخصم")) {
    const targetCategory = detectTargetCategory(lower);
    const discounted = ctx.products.filter(
      (p) =>
        p.compareAtPrice &&
        p.compareAtPrice > p.price &&
        (!targetCategory || p.category === targetCategory)
    );
    if (discounted.length > 0) {
      const proposal = compileAiProposal({
        title: `إنهاء العروض وإرجاع الأسعار الأصلية (${discounted.length} منتج)`,
        summary: "إعادة الأسعار إلى قيمتها الأصلية قبل الخصم وإزالة السعر المشطوب.",
        rawActions: [
          {
            type: "update_product_prices",
            reason: "إنهاء العروض وإرجاع الأسعار الأصلية",
            items: discounted.map((p) => ({
              productId: p.id,
              newPrice: p.compareAtPrice!,
              newCompareAtPrice: null,
            })),
          },
        ],
        productsById: ctx.productsById,
        coupons: ctx.coupons,
        homeConfig: ctx.homeConfig,
        settings: ctx.settings,
      });
      return {
        reply: `تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده ✨\nلقيت **${discounted.length} منتج** عليه خصم نشط وجهّزتلك خطة إرجاع أسعارهم الأصلية بالكامل — راجع الجدول واضغط **«اعتماد وتنفيذ الآن»**.`,
        proposal,
        modelUsed: "local-commander-engine",
      };
    }
  }

  // 2.7) Record Accounting Expense ("سجل مصروف إعلانات 3500 جنيه")
  if (lower.includes("مصروف") || lower.includes("مصاريف")) {
    const amtMatch = normalized.match(/(\d+(?:,\d+)*)/);
    if (amtMatch) {
      const amount = Math.round(Number(amtMatch[1].replace(/,/g, "")));
      if (amount > 0) {
        const category = lower.includes("اعلان") || lower.includes("إعلان") || lower.includes("فيسبوك") || lower.includes("تسويق")
          ? "إعلانات وتسويق"
          : lower.includes("شحن") || lower.includes("توصيل")
            ? "شحن ومرتجعات"
            : lower.includes("تغليف") || lower.includes("علب")
              ? "تغليف ومستلزمات"
              : "أخرى";
        const today = new Date().toISOString().slice(0, 10);
        const proposal = compileAiProposal({
          title: `تسجيل مصروف تشغيلي (${formatEgpPlain(amount)})`,
          summary: `إضافة مصروف في بند «${category}» بتاريخ ${today} وربطه بحسابات صافي الربح.`,
          rawActions: [
            {
              type: "add_expense",
              title: userText.trim().slice(0, 80),
              amount,
              date: today,
              category,
            },
          ],
          productsById: ctx.productsById,
          coupons: ctx.coupons,
          homeConfig: ctx.homeConfig,
          settings: ctx.settings,
        });
        return {
          reply: `تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده 📒\nجهّزتلك قيد المصروف بمبلغ **${formatEgpPlain(amount)}** تحت بند **${category}** — اضغط **«اعتماد وتنفيذ الآن»** لتسجيله في دفتر الحسابات فوراً.`,
          proposal,
          modelUsed: "local-commander-engine",
        };
      }
    }
  }

  // 3) Percentage OR Fixed-EGP price increase/decrease on a category
  const pctMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:%|في الميه|ف الميه|في المئة|بالمية)/);
  const fixedEgpMatch = !pctMatch ? normalized.match(/(\d+)\s*(?:جنيه|ج\.م|egp)/i) : null;
  if (
    (pctMatch || fixedEgpMatch) &&
    (lower.includes("زود") || lower.includes("زيادة") || lower.includes("ارفع") || lower.includes("قلل") || lower.includes("خصم") || lower.includes("عرض") || lower.includes("خفض"))
  ) {
    const isDiscount = lower.includes("خصم") || lower.includes("عرض") || lower.includes("قلل") || lower.includes("خفض");
    const isOffer = lower.includes("عرض") || lower.includes("خصم");
    const targetCategory = detectTargetCategory(lower);
    const targets = targetCategory
      ? ctx.products.filter((p) => p.category === targetCategory)
      : ctx.products;

    if (targets.length > 0) {
      const pct = pctMatch ? Math.min(60, Math.max(1, Number(pctMatch[1]))) : 0;
      const fixedAmt = fixedEgpMatch ? Math.min(5000, Math.max(5, Number(fixedEgpMatch[1]))) : 0;

      const items = targets.map((p) => {
        const rawNext = pctMatch
          ? p.price * (isDiscount ? 1 - pct / 100 : 1 + pct / 100)
          : p.price + (isDiscount ? -fixedAmt : fixedAmt);
        const newPrice = Math.max(1, Math.round(rawNext / 5) * 5);
        return {
          productId: p.id,
          newPrice,
          newCompareAtPrice: isOffer ? Math.max(p.price, p.compareAtPrice || p.price) : p.compareAtPrice,
        };
      });

      const scopeLabel = targetCategory ? `قسم ${targetCategory}` : "كل منتجات المتجر";
      const amountLabel = pctMatch ? `بنسبة ${pct}%` : `بمبلغ ${formatEgpPlain(fixedAmt)}`;
      const proposal = compileAiProposal({
        title: `${isDiscount ? "خصم" : "زيادة"} أسعار ${scopeLabel} ${amountLabel}`,
        summary: `تحديث أسعار ${items.length} منتج في ${scopeLabel} ${amountLabel} مع فحص درع حماية الأرباح.`,
        rawActions: [{ type: "update_product_prices", reason: `${isDiscount ? "خصم" : "زيادة"} ${amountLabel} على ${scopeLabel}`, items }],
        productsById: ctx.productsById,
        coupons: ctx.coupons,
        homeConfig: ctx.homeConfig,
        settings: ctx.settings,
      });

      return {
        reply: `تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده 💪\nجهّزتلك خطة ${isDiscount ? "خصم" : "زيادة"} أسعار **${scopeLabel}** **${amountLabel}** (${items.length} منتج) وراجعت هوامش الربح مقابل التكلفة. راجع الجدول تحت واضغط **«اعتماد وتنفيذ الآن»** لو موافق!`,
        proposal,
        modelUsed: "local-commander-engine",
      };
    }
  }

  // 4) Default: Live accounting & inventory report
  const a = ctx.analyticsAll;
  const kpis: AiCommanderKpi[] = [
    { label: "صافي الربح الكلي", value: formatEgpPlain(a.total.netProfit), hint: `الشهر: ${formatEgpPlain(a.monthly.netProfit)}`, tone: a.total.netProfit >= 0 ? "green" : "red" },
    { label: "المبيعات الإجمالية", value: formatEgpPlain(a.total.productRevenue), hint: `${a.total.orders} طلب`, tone: "gold" },
    { label: "إجمالي المخزون", value: `${a.totalBoxesInStock} عبوة`, hint: `تكلفة ${formatEgpPlain(a.inventoryCostCapital)}`, tone: "neutral" },
    { label: "الربح المتوقع بالمخزون", value: formatEgpPlain(a.expectedInventoryProfit), hint: `قيمة بيعية ${formatEgpPlain(a.inventoryRetailValue)}`, tone: "green" },
  ];

  return {
    reply:
      `تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده 👑\n\n` +
      `إليك ملخص الأرقام الحية لمتجرك الآن:\n` +
      `• **صافي الربح الكلي**: ${formatEgpPlain(a.total.netProfit)} (هذا الشهر: ${formatEgpPlain(a.monthly.netProfit)})\n` +
      `• **المخزون المتاح**: ${a.totalBoxesInStock} عبوة بقيمة تكلفة ${formatEgpPlain(a.inventoryCostCapital)} وقيمة بيعية ${formatEgpPlain(a.inventoryRetailValue)}\n` +
      `• **الرصيد النقدي (الخزينة)**: ${formatEgpPlain(a.cashBalance)} | **إجمالي حقوق المتجر**: ${formatEgpPlain(a.totalBusinessCapital)}\n\n` +
      `*(ملاحظة: أضف مفتاح Gemini API من استوديو المنتجات لو عايز فهم حر متقدم لكل الأوامر المعقدة والباندلات المخصصة)*`,
    kpis,
    reportTable: {
      title: "تقرير المخزون والأرباح الحالي",
      columns: ["المنتج", "القسم", "السعر", "التكلفة", "الربح", "الهامش", "المخزون"],
      rows: ctx.products.map((p) => [
        p.name,
        p.category,
        formatEgpPlain(p.price),
        formatEgpPlain(p.costPrice),
        formatEgpPlain(p.unitProfit),
        `${p.marginPct}%`,
        String(p.stock),
      ]),
    },
    proposal: null,
    modelUsed: "local-commander-engine",
  };
}

export interface AdminAiCommanderChatOptions {
  attachmentImage?: InlineImageInput | null;
  activeImageContext?: {
    base64?: string;
    mimeType?: string;
    interactionId?: string | null;
    aspectRatio?: AiDesignAspectRatio;
  } | null;
  selectedProductIds?: number[];
}

function detectLocalImageRequest(
  userText: string,
  options?: AdminAiCommanderChatOptions
): {
  mode: "generate" | "edit";
  prompt: string;
  aspectRatio: AiDesignAspectRatio;
  useAttachedAsStyleRef: boolean;
} | null {
  const lower = userText.toLowerCase();
  const hasActiveOrAttached = Boolean(
    options?.activeImageContext?.base64 ||
      options?.activeImageContext?.interactionId ||
      options?.attachmentImage?.base64
  );

  const wantsEdit =
    hasActiveOrAttached &&
    /شيل|امسح|احذف|غير\s+ال|غيّر\s+ال|عدل|عدّل|بدل|بدّل|استبدل|كبر|كبّر|صغر|صغّر|حط\s+مكان|remove|delete|erase|edit|replace|swap/.test(
      lower
    );

  const wantsGenerate =
    /صورة|صوره|بوستر|بانر|اعلان|إعلان|تصميم\s+(?:صوره|صورة|بوستر|بانر|اعلان|إعلان|زي\s+دي)|اعمل\s+صوره|اعمل\s+صورة|ارسم|generate\s+image|create\s+poster|banner/.test(
      lower
    );

  if (!wantsEdit && !wantsGenerate) return null;

  const aspectRatio: AiDesignAspectRatio =
    /بانر|عريض|16:9|فيسبوك|كفر|قسم/.test(lower)
      ? "16:9"
      : /ستوري|ريلز|9:16|طولي/.test(lower)
        ? "9:16"
        : /مربع|1:1|منتج/.test(lower)
          ? "1:1"
          : options?.activeImageContext?.aspectRatio || "4:5";

  const useAttachedAsStyleRef =
    Boolean(options?.attachmentImage?.base64) &&
    (/زي\s+دي|مثل\s+دي|بنفس\s+ستايل|نفس\s+الشكل|شبه\s+دي|like\s+this|style/.test(lower) || !wantsEdit);

  return {
    mode: wantsEdit && !useAttachedAsStyleRef ? "edit" : "generate",
    prompt: userText,
    aspectRatio,
    useAttachedAsStyleRef,
  };
}

/**
 * STRICTLY READ-ONLY AI Commander turn:
 * Reads live store + CPA accounting state, talks to Gemini, and returns answers/reports
 * plus a cryptographically signed Proposal Card for ANY requested change, AND supports
 * generative image design & surgical conversational image editing directly in chat!
 * NEVER mutates any DB table!
 */
function detectMarketPriceResearchIntent(
  text: string,
  ctx: LiveStoreContext
): {
  productName: string;
  brand?: string | null;
  sizeOrServings?: string | null;
  matchedProduct?: LiveStoreContext["products"][number];
} | null {
  const lower = text.toLowerCase();
  const hasMarketSignal =
    /(منافس|المنافسين|السوق|اعلى سعر|أعلى سعر|ارخص سعر|أرخص سعر|بكام في|بكام ف |في مصر|ف مصر|ابحث.*سعر|سعر.*السوق|اسعر.*كام|أسعر.*كام|رادار السعر|رادار الأسعار|رادار الاسعار|قارن.*السوق|competitor|market price)/i.test(
      text
    );
  if (!hasMarketSignal) return null;

  // Try matching an existing catalog product by name / brand / slug tokens
  let bestProduct: LiveStoreContext["products"][number] | undefined;
  let bestScore = 0;
  for (const prod of ctx.products) {
    const tokens = `${prod.name} ${prod.brand} ${prod.colorway || ""}`
      .toLowerCase()
      .split(/[\s\-_/،,]+/)
      .filter((t) => t.length >= 2);
    let score = 0;
    for (const tok of tokens) {
      if (lower.includes(tok)) score += tok.length >= 4 ? 3 : 1;
    }
    if (score > bestScore && score >= 4) {
      bestScore = score;
      bestProduct = prod;
    }
  }

  if (bestProduct) {
    return {
      productName: bestProduct.name,
      brand: bestProduct.brand,
      sizeOrServings: bestProduct.colorway ?? null,
      matchedProduct: bestProduct,
    };
  }

  // Strip command filler words to extract external product name
  const cleaned = text
    .replace(
      /(ابحثلي|ابحث لي|ابحث|شوفلي|شوف لي|هاتلي|قارن|اعلى سعر|أعلى سعر|ارخص سعر|أرخص سعر|سعر|اسعار|أسعار|المنافسين|منافس|في السوق المصري|في السوق|السوق المصري|في مصر|ف مصر|على الانترنت|ع الانترنت|على جوجل|ع جوجل|وقولي|ورشحلي|اسعر على كام|أسعر على كام|بكام|للمنتج|المنتج|رادار|عن)/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length >= 3) {
    return { productName: cleaned.slice(0, 120) };
  }
  return null;
}

export async function runAdminAiCommanderChat(
  messages: AiCommanderMessageInput[],
  options?: AdminAiCommanderChatOptions
): Promise<AiCommanderChatResponse> {
  const ctx = await buildLiveStoreContext();
  const lastUserMsg =
    [...messages].reverse().find((m) => m.role === "user")?.content?.trim() || "";

  // Phase 1 A2Z AI OS: Intercept live Egypt market price radar queries directly!
  const marketReq = !options?.attachmentImage
    ? detectMarketPriceResearchIntent(lastUserMsg, ctx)
    : null;
  if (marketReq) {
    try {
      const radar = await researchEgyptMarketPrices({
        productName: marketReq.productName,
        brand: marketReq.brand,
        sizeOrServings: marketReq.sizeOrServings,
        currentPriceEgp: marketReq.matchedProduct?.price ?? null,
        costPriceEgp: marketReq.matchedProduct?.costPrice ?? null,
      });

      const balanced = radar.recommendations.find((r) => r.tier === "balanced") ?? radar.recommendations[0];
      const competitive = radar.recommendations.find((r) => r.tier === "competitive");
      const luxury = radar.recommendations.find((r) => r.tier === "luxury_anchor");

      const recLines = [competitive, balanced, luxury]
        .filter((r): r is NonNullable<typeof r> => Boolean(r))
        .map((r) => {
          const profitTxt =
            r.netProfitEgp !== null && r.marginPct !== null
              ? ` (صافي ربحك: +${formatEgpPlain(r.netProfitEgp)} • هامش ${r.marginPct}%)`
              : "";
          const cmpTxt = r.compareAtPriceEgp
            ? ` — سعر قبل الخصم: ${formatEgpPlain(r.compareAtPriceEgp)}`
            : "";
          return `• **${r.labelAr}:** ${formatEgpPlain(r.priceEgp)}${cmpTxt}${profitTxt}`;
        })
        .join("\n");

      const reply = `🔎 **رادار أسعار السوق المصري الحي — ${radar.productName}** ${radar.isLiveGrounded ? "(بحث حي على Google ✓)" : "(تحليل السوق المصري)"}\n\n${radar.positionVerdictAr}\n\n${radar.summaryAr}\n\n**توصيات التسعير الذكية لـ A2Z:**\n${recLines}`;

      const kpis: AiCommanderKpi[] = [
        {
          label: "أرخص سعر في مصر",
          value: formatEgpPlain(radar.minPriceEgp),
          hint: radar.competitors[0]?.storeName || "أقل منافس",
          tone: "neutral",
        },
        {
          label: "أعلى سعر في مصر",
          value: formatEgpPlain(radar.maxPriceEgp),
          hint: radar.competitors[radar.competitors.length - 1]?.storeName || "أعلى منافس",
          tone: "neutral",
        },
        {
          label: "متوسط السوق",
          value: formatEgpPlain(radar.avgPriceEgp),
          hint: `الوسيط: ${formatEgpPlain(radar.medianPriceEgp)}`,
          tone: "gold",
        },
        {
          label: "السعر المرشّح لـ A2Z",
          value: formatEgpPlain(balanced?.priceEgp ?? radar.avgPriceEgp),
          hint:
            balanced?.marginPct !== null && balanced?.marginPct !== undefined
              ? `هامش ربح ${balanced.marginPct}%`
              : "الترشيح المتوازن ★",
          tone: "green",
        },
      ];

      const reportTable: AiCommanderReportTable | null =
        radar.competitors.length > 0
          ? {
              title: `مقارنة أسعار المنافسين في مصر — ${radar.productName}`,
              columns: ["المتجر", "السعر (ج.م)", "تفاصيل المنتج", "ملاحظة / الرابط"],
              rows: radar.competitors.map((c) => [
                c.storeName,
                formatEgpPlain(c.priceEgp),
                c.productTitle,
                c.url || c.note || "—",
              ]),
            }
          : null;

      let proposal: AiCommanderProposal | null = null;
      if (marketReq.matchedProduct && balanced && balanced.priceEgp !== marketReq.matchedProduct.price) {
        proposal = compileAiProposal({
          title: `تحديث سعر «${marketReq.matchedProduct.name}» وفق رادار السوق المصري`,
          summary: `تطبيق الترشيح المتوازن (${formatEgpPlain(balanced.priceEgp)}) بناءً على أسعار المنافسين الحية في مصر.`,
          rawActions: [
            {
              type: "update_product_prices",
              reason: "تسعير مبني على رادار المنافسين الحي في السوق المصري",
              items: [
                {
                  productId: marketReq.matchedProduct.id,
                  newPrice: balanced.priceEgp,
                  newCompareAtPrice: balanced.compareAtPriceEgp,
                },
              ],
            },
          ],
          productsById: ctx.productsById,
          coupons: ctx.coupons,
          homeConfig: ctx.homeConfig,
          settings: ctx.settings,
        });
      }

      return {
        reply,
        kpis,
        reportTable,
        proposal,
        modelUsed: `${radar.modelUsed} (Google Search)`,
      };
    } catch {
      // Fall through cleanly to normal AI Commander if live search fails
    }
  }

  const { apiKey } = await getGeminiApiKeyInfo();
  if (!apiKey) {
    const fallback = buildSmartLocalFallback(lastUserMsg, ctx);
    const localImgReq = detectLocalImageRequest(lastUserMsg, options);
    if (localImgReq) {
      const imgRes = await generateOrEditAiImage({
        mode: localImgReq.mode,
        prompt: localImgReq.prompt,
        aspectRatio: localImgReq.aspectRatio,
        productIds: options?.selectedProductIds,
        sourceImage:
          localImgReq.mode === "edit"
            ? options?.attachmentImage ||
              (options?.activeImageContext?.base64
                ? {
                    base64: options.activeImageContext.base64,
                    mimeType: options.activeImageContext.mimeType || "image/png",
                  }
                : null)
            : null,
        styleReference:
          localImgReq.mode === "generate" && localImgReq.useAttachedAsStyleRef
            ? options?.attachmentImage || null
            : null,
        previousInteractionId:
          localImgReq.mode === "edit" ? options?.activeImageContext?.interactionId : null,
      });
      if (imgRes.ok) {
        return {
          reply:
            localImgReq.mode === "edit"
              ? `تحت أمرك يا كبير، عنياااااااا! نفّذت التعديل المطلوب على الصورة بنجاح بـ **${imgRes.image.engine}** ✨\nلو عايز تعدّل حاجة تانية فيها أو تنشرها على المتجر اضغط الأزرار تحت الصورة.`
              : `تحت أمرك يا كبير، عنياااااااا! صمّمتلك الصورة دي بـ **${imgRes.image.engine}** ✨\nتقدر تطلب مني تعديل أي تفصيلة فيها (مثلاً: «شيل العلبة اليمين» أو «غيّر الإضاءة») أو تنشرها فوراً!`,
          generatedImage: imgRes.image,
          modelUsed: imgRes.image.engine,
        };
      }
      return {
        ...fallback,
        reply: `${fallback.reply}\n\n⚠️ **ملاحظة محرك الصور**: ${imgRes.reason}`,
      };
    }
    return fallback;
  }

  try {
    const storeJson = buildCompactStorePromptJson(ctx);
    const systemInstruction = buildSystemInstruction(storeJson, {
      hasAttachedImage: Boolean(options?.attachmentImage?.base64),
      hasActiveImageToEdit: Boolean(
        options?.activeImageContext?.base64 || options?.activeImageContext?.interactionId
      ),
      selectedProductIds: options?.selectedProductIds ?? [],
    });
    const { text, modelUsed } = await callGeminiCommanderModel(
      apiKey,
      systemInstruction,
      messages,
      options?.attachmentImage
    );
    const parsed = parseJsonResponseSafe(text);

    if (!parsed || typeof parsed.reply !== "string") {
      return {
        reply: text || "تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده — وضحلي طلبك أكثر وسأجهزلك الخطة فوراً.",
        modelUsed,
      };
    }

    const kpis: AiCommanderKpi[] | undefined = Array.isArray(parsed.kpis)
      ? parsed.kpis
        .filter((k: any) => k && typeof k.label === "string" && typeof k.value === "string")
        .slice(0, 6)
        .map((k: any) => ({
          label: String(k.label).slice(0, 60),
          value: String(k.value).slice(0, 60),
          hint: typeof k.hint === "string" ? k.hint.slice(0, 90) : undefined,
          tone: ["gold", "green", "red", "neutral"].includes(k.tone) ? k.tone : "neutral",
        }))
      : undefined;

    const reportTable: AiCommanderReportTable | null =
      parsed.reportTable &&
        Array.isArray(parsed.reportTable.columns) &&
        Array.isArray(parsed.reportTable.rows)
        ? {
          title: String(parsed.reportTable.title || "تقرير القائد الذكي").slice(0, 120),
          columns: parsed.reportTable.columns.map((c: unknown) => String(c)).slice(0, 10),
          rows: parsed.reportTable.rows
            .filter((r: unknown) => Array.isArray(r))
            .slice(0, 80)
            .map((r: unknown[]) => r.map((cell) => String(cell ?? ""))),
        }
        : null;

    let proposal: AiCommanderProposal | null = null;
    if (
      parsed.proposal &&
      Array.isArray(parsed.proposal.actions) &&
      parsed.proposal.actions.length > 0
    ) {
      proposal = compileAiProposal({
        title: String(parsed.proposal.title || "خطة تعديل جاهزة للاعتماد"),
        summary: String(parsed.proposal.summary || "راجع التعديلات المقترحة قبل الاعتماد"),
        rawActions: parsed.proposal.actions as AiCommanderAction[],
        productsById: ctx.productsById,
        coupons: ctx.coupons,
        homeConfig: ctx.homeConfig,
        settings: ctx.settings,
      });
    }

    let reply = parsed.reply.trim();
    if (!reply.includes("تحت أمرك") && !reply.includes("عنيا")) {
      reply = `تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده\n\n${reply}`;
    }

    // Execute real AI Image Design / Conversational Editing whenever requested by the model
    let generatedImage: AiGeneratedImagePayload | null = null;
    const rawImgReq =
      parsed.imageRequest && typeof parsed.imageRequest === "object"
        ? (parsed.imageRequest as Record<string, any>)
        : null;

    if (rawImgReq && typeof rawImgReq.prompt === "string" && rawImgReq.prompt.trim().length > 0) {
      const reqMode: "generate" | "edit" = rawImgReq.mode === "edit" ? "edit" : "generate";
      const validRatios = new Set<AiDesignAspectRatio>(["4:5", "16:9", "1:1", "9:16"]);
      const aspectRatio: AiDesignAspectRatio = validRatios.has(rawImgReq.aspectRatio)
        ? rawImgReq.aspectRatio
        : options?.activeImageContext?.aspectRatio || "4:5";
      const requestedProductIds: number[] = Array.isArray(rawImgReq.productIds)
        ? rawImgReq.productIds
            .map((n: unknown) => Number(n))
            .filter((n: number) => Number.isInteger(n) && ctx.productsById.has(n))
            .slice(0, 4)
        : options?.selectedProductIds ?? [];

      const sourceImage: InlineImageInput | null =
        reqMode === "edit"
          ? options?.attachmentImage ||
            (options?.activeImageContext?.base64
              ? {
                  base64: options.activeImageContext.base64,
                  mimeType: options.activeImageContext.mimeType || "image/png",
                }
              : null)
          : null;

      const styleReference: InlineImageInput | null =
        reqMode === "generate" && rawImgReq.useAttachedAsStyleRef !== false && options?.attachmentImage?.base64
          ? options.attachmentImage
          : null;

      const imgRes = await generateOrEditAiImage({
        mode: reqMode,
        prompt: rawImgReq.prompt.trim(),
        aspectRatio,
        productIds: requestedProductIds,
        sourceImage,
        styleReference,
        previousInteractionId:
          reqMode === "edit" && !options?.attachmentImage?.base64
            ? options?.activeImageContext?.interactionId ?? null
            : null,
      });

      if (imgRes.ok) {
        generatedImage = imgRes.image;
      } else {
        reply = `${reply}\n\n⚠️ **ملاحظة محرك توليد وتعديل الصور**: ${imgRes.reason}`;
      }
    }

    return {
      reply,
      kpis,
      reportTable,
      proposal,
      generatedImage,
      modelUsed,
    };
  } catch (err) {
    console.warn("[AdminAiCommander] Gemini unavailable, using smart local engine:", err);
    return buildSmartLocalFallback(lastUserMsg, ctx);
  }
}

interface RollbackPayload {
  productsBefore: Array<{
    id: number;
    price: number;
    compareAtPrice: number | null;
  }>;
  productDetailsBefore?: Array<{
    id: number;
    name: string;
    brand: string;
    category: string;
    description: string;
    imageUrl: string;
    colorway: string | null;
    nutritionFacts: string | null;
    ingredients: string | null;
    nicheImageUrl: string | null;
    allowPackDiscount?: boolean;
  }>;
  createdProductIds?: number[];
  deletedProductsBefore?: Array<{
    name: string;
    brand: string;
    slug: string;
    category: string;
    description: string;
    price: number;
    compareAtPrice: number | null;
    costPrice: number;
    stock: number;
    imageUrl: string;
    colorway: string | null;
    nutritionFacts: string | null;
    ingredients: string | null;
    isBestSeller: boolean;
    isNew: boolean;
  }>;
  productFlagsBefore: Array<{
    id: number;
    isBestSeller: number;
    isNew: number;
  }>;
  inventoryBefore: Array<{
    id: number;
    stock: number;
    costPrice: number;
  }>;
  homeConfigBefore?: string | null;
  settingsBefore: Record<string, string>;
  createdCouponIds: number[];
  toggledCouponsBefore: Array<{ id: number; isActive: boolean }>;
  deletedCouponsBefore: Array<{
    code: string;
    discountPercent: number;
    minOrderAmount?: number;
    maxDiscountAmount?: number;
    maxUses?: number;
  }>;
  ordersBefore: Array<{
    id: number;
    status: AiOrderStatus;
  }>;
  orderDetailsBefore?: Array<{
    id: number;
    shippingName: string;
    shippingPhone: string;
    shippingCity: string;
    shippingAddress: string;
    shippingNotes: string | null;
  }>;
  createdOrderIds?: number[];
  replacedOrderItemsBefore?: Array<{
    orderId: number;
    previousTotal: number;
    previousSubtotal: number;
    previousShippingCost: number;
    previousActualCourierCost?: number;
    previousDiscountAmount: number;
    previousCouponCode?: string | null;
    previousItems: Array<{
      productId: number;
      quantity: number;
      size: string;
      price: number;
      productName: string;
      imageUrl: string;
    }>;
    restoredItem: { productId: number; quantity: number; size: string; productName: string };
    reservedItem: { productId: number; quantity: number; size: string; productName: string };
  }>;
  reviewsBefore?: Array<{ id: number; isApproved: boolean }>;
  crmBefore?: Array<{ contactKey: string; note: string; isBlocked: boolean }>;
  createdExpenseIds: string[];
  deletedExpensesBefore?: Array<{ title: string; amount: number; date: string; category?: string }>;
  openingCapitalBefore?: number;
}

/**
 * Executes an EXPLICITLY APPROVED AI Proposal after verifying its HMAC signature,
 * capturing a full before-state Rollback Snapshot so every single change is 1-click reversible!
 */
export async function executeApprovedAiProposal(input: {
  proposalId: string;
  title: string;
  summary: string;
  actions: AiCommanderAction[];
  issuedAt: number;
  approvalToken: string;
  /** Optional rendered/uploaded campaign poster image approved visually by Admin to replace Hero 360° */
  campaignHeroImageUrl?: string | null;
  replaceHero360?: boolean;
}): Promise<{
  snapshot: AiActionSnapshotSummary;
  appliedCount: number;
  details: string[];
  createdOrders: AiExecutedOrderReceipt[];
}> {
  const verification = verifyApprovalToken(
    input.proposalId,
    input.actions,
    input.issuedAt,
    input.approvalToken
  );
  if (!verification.valid) {
    throw new Error(verification.reason || "توقيع الموافقة غير صالح");
  }

  const ctx = await buildLiveStoreContext();
  const rollback: RollbackPayload = {
    productsBefore: [],
    productDetailsBefore: [],
    createdProductIds: [],
    deletedProductsBefore: [],
    productFlagsBefore: [],
    inventoryBefore: [],
    settingsBefore: {},
    createdCouponIds: [],
    toggledCouponsBefore: [],
    deletedCouponsBefore: [],
    ordersBefore: [],
    orderDetailsBefore: [],
    createdOrderIds: [],
    replacedOrderItemsBefore: [],
    reviewsBefore: [],
    crmBefore: [],
    createdExpenseIds: [],
    deletedExpensesBefore: [],
  };
  const savedProductPriceIds = new Set<number>();
  const savedInventoryIds = new Set<number>();
  let homeConfigSaved = false;
  let workingHomeConfig: HomeLayoutConfig = { ...ctx.homeConfig };
  let homeConfigDirty = false;
  let appliedCount = 0;
  const details: string[] = [];
  const createdOrders: AiExecutedOrderReceipt[] = [];

  for (const act of input.actions) {
    if (act.type === "update_product_prices") {
      let costUpdated = 0;
      for (const item of act.items) {
        const prod = ctx.productsById.get(item.productId);
        if (!prod) continue;
        if (!savedProductPriceIds.has(prod.id)) {
          savedProductPriceIds.add(prod.id);
          rollback.productsBefore.push({
            id: prod.id,
            price: prod.price,
            compareAtPrice: prod.compareAtPrice,
          });
        }
        await updateProduct(prod.id, {
          price: Math.max(1, Math.round(item.newPrice)),
          compareAtPrice:
            item.newCompareAtPrice !== null && item.newCompareAtPrice > item.newPrice
              ? Math.round(item.newCompareAtPrice)
              : null,
        });
        if (
          item.newCostPrice !== null &&
          item.newCostPrice !== undefined &&
          Number.isFinite(Number(item.newCostPrice)) &&
          Number(item.newCostPrice) > 0
        ) {
          if (!savedInventoryIds.has(prod.id)) {
            savedInventoryIds.add(prod.id);
            rollback.inventoryBefore.push({
              id: prod.id,
              stock: prod.stock,
              costPrice: prod.costPrice,
            });
          }
          await setProductInventory(prod.id, {
            costPrice: Math.round(Number(item.newCostPrice)),
            note: act.reason || "تحديث سعر الشراء من قائمة الأسعار (AI)",
          });
          costUpdated++;
        }
        appliedCount++;
      }
      details.push(
        costUpdated > 0
          ? `تم تحديث سعر البيع (${act.items.length} منتج) + سعر الشراء/التكلفة المحاسبي (${costUpdated} منتج)`
          : `تم تحديث أسعار ${act.items.length} منتج`
      );
    } else if (act.type === "configure_bundle") {
      if (!homeConfigSaved) {
        homeConfigSaved = true;
        rollback.homeConfigBefore = ctx.settings["home_layout_config"] ?? null;
      }
      workingHomeConfig = {
        ...workingHomeConfig,
        homeBundleIds: act.productIds,
        bundleTitle: act.bundleTitle,
        bundleSubtitle: act.bundleSubtitle ?? workingHomeConfig.bundleSubtitle ?? "",
        bundleDiscountPct: Math.max(0, Math.min(60, Math.round(act.bundleDiscountPct || 0))),
        showBundle: act.showBundle ?? true,
      };
      // If Admin also approved displaying the rendered Bundle Offer Poster in place of the 360° Hero jar
      if (input.campaignHeroImageUrl && input.replaceHero360 !== false) {
        workingHomeConfig = {
          ...workingHomeConfig,
          campaign: {
            enabled: true,
            theme: workingHomeConfig.campaign?.enabled ? workingHomeConfig.campaign.theme : "default",
            badgeText: `باقة النخبة • ${act.productIds.length} منتجات`,
            heroHeadline: act.bundleTitle,
            heroHighlight:
              act.bundleDiscountPct > 0 ? `خصم ${act.bundleDiscountPct}%` : "عرض الباقة",
            heroSubtitle: act.bundleSubtitle || workingHomeConfig.bundleSubtitle || "",
            discountBadge:
              act.bundleDiscountPct > 0 ? `خصم ${act.bundleDiscountPct}%` : undefined,
            promoCouponCode: act.createMatchingCouponCode || undefined,
            heroImageUrl: input.campaignHeroImageUrl,
            replaceHero360: true,
            featuredProductIds: act.productIds.slice(0, 3),
            endsAt: workingHomeConfig.campaign?.endsAt ?? null,
          },
        };
      }
      homeConfigDirty = true;
      appliedCount++;
      details.push(`تم تفعيل باقة «${act.bundleTitle}» بخصم ${workingHomeConfig.bundleDiscountPct}%`);

      if (act.createMatchingCouponCode && act.bundleDiscountPct > 0) {
        try {
          const origTotal = act.productIds.reduce(
            (s, id) => s + (ctx.productsById.get(id)?.price ?? 0),
            0
          );
          const created = await createCoupon({
            code: act.createMatchingCouponCode,
            discountPercent: Math.max(1, Math.min(60, Math.round(act.bundleDiscountPct))),
            minOrderAmount: Math.max(1, Math.round(origTotal * 0.85)),
          });
          if (created?.id) rollback.createdCouponIds.push(created.id);
          appliedCount++;
          details.push(`تم إنشاء كوبون الباقة «${act.createMatchingCouponCode}»`);
        } catch {
          // Coupon code may already exist — keep bundle update clean
        }
      }
    } else if (act.type === "create_coupon") {
      const created = await createCoupon({
        code: act.code,
        discountPercent: Math.max(1, Math.min(80, Math.round(act.discountPercent))),
        minOrderAmount: act.minOrderAmount,
        maxDiscountAmount: act.maxDiscountAmount,
        maxUses: act.maxUses,
        expiresAt: act.expiresAt ? new Date(act.expiresAt) : undefined,
      });
      if (created?.id) rollback.createdCouponIds.push(created.id);
      appliedCount++;
      details.push(`تم إنشاء كوبون الخصم «${act.code}» (${act.discountPercent}%)`);
    } else if (act.type === "toggle_coupon") {
      const existing = ctx.coupons.find((c) => c.id === act.couponId);
      if (existing) {
        rollback.toggledCouponsBefore.push({ id: existing.id, isActive: Boolean(existing.isActive) });
        await toggleCouponActive(existing.id, act.isActive);
        appliedCount++;
        details.push(`تم ${act.isActive ? "تفعيل" : "تعطيل"} كوبون «${existing.code}»`);
      }
    } else if (act.type === "delete_coupon") {
      const existing = ctx.coupons.find((c) => c.id === act.couponId);
      if (existing) {
        rollback.deletedCouponsBefore.push({
          code: existing.code,
          discountPercent: existing.discountPercent,
          minOrderAmount: existing.minOrderAmount ?? undefined,
          maxDiscountAmount: existing.maxDiscountAmount ?? undefined,
          maxUses: existing.maxUses ?? undefined,
        });
        await deleteCoupon(existing.id);
        appliedCount++;
        details.push(`تم حذف كوبون «${existing.code}»`);
      }
    } else if (act.type === "update_product_flags") {
      for (const item of act.items) {
        const prod = ctx.productsById.get(item.productId);
        if (!prod) continue;
        rollback.productFlagsBefore.push({
          id: prod.id,
          isBestSeller: prod.isBestSeller,
          isNew: prod.isNew,
        });
        await updateProduct(prod.id, {
          ...(item.isBestSeller !== undefined ? { isBestSeller: Boolean(item.isBestSeller) } : {}),
          ...(item.isNew !== undefined ? { isNew: Boolean(item.isNew) } : {}),
        });
        appliedCount++;
      }
      details.push(`تم تحديث شارات الظهور لـ ${act.items.length} منتج`);
    } else if (act.type === "update_order_status") {
      const allOrders = await getAllOrders();
      const targetOrder = allOrders.find((o) => o.id === act.orderId);
      if (targetOrder) {
        rollback.ordersBefore.push({
          id: targetOrder.id,
          status: targetOrder.status as RollbackPayload["ordersBefore"][number]["status"],
        });
        await updateOrderStatus(targetOrder.id, act.newStatus);
        appliedCount++;
        details.push(`تم تحديث حالة الطلب #${targetOrder.id} إلى ${act.newStatus}`);
      }
    } else if (act.type === "update_product_stock") {
      for (const item of act.items) {
        const prod = ctx.productsById.get(item.productId);
        if (!prod) continue;
        if (!savedInventoryIds.has(prod.id)) {
          savedInventoryIds.add(prod.id);
          rollback.inventoryBefore.push({
            id: prod.id,
            stock: prod.stock,
            costPrice: prod.costPrice,
          });
        }
        await setProductInventory(prod.id, {
          ...(item.newStock !== undefined ? { stock: Math.max(0, Math.round(item.newStock)) } : {}),
          ...(item.newCostPrice !== undefined ? { costPrice: Math.max(0, Math.round(item.newCostPrice)) } : {}),
          note: item.note || "تحديث عبر القائد الذكي AI",
        });
        appliedCount++;
      }
      details.push(`تم تحديث مخزون/تكلفة ${act.items.length} منتج`);
    } else if (act.type === "add_expense") {
      const beforeExpenses = (await getAccountingState()).expenses;
      const beforeIds = new Set(beforeExpenses.map((e) => e.id));
      const nextState = await addAccountingExpense({
        title: act.title,
        amount: act.amount,
        date: act.date,
        category: act.category || "أخرى",
      });
      for (const e of nextState.expenses) {
        if (!beforeIds.has(e.id)) rollback.createdExpenseIds.push(e.id);
      }
      appliedCount++;
      details.push(`تم تسجيل مصروف «${act.title}» (${formatEgpPlain(act.amount)})`);
    } else if (act.type === "update_home_campaign") {
      if (!homeConfigSaved) {
        homeConfigSaved = true;
        rollback.homeConfigBefore = ctx.settings["home_layout_config"] ?? null;
      }
      if (act.resetToDefault) {
        workingHomeConfig = {
          ...workingHomeConfig,
          campaign: null,
        };
      } else {
        const mergedCampaign =
          act.campaign !== undefined
            ? act.campaign
              ? {
                ...act.campaign,
                ...(input.campaignHeroImageUrl ? { heroImageUrl: input.campaignHeroImageUrl } : {}),
                ...(input.replaceHero360 !== undefined
                  ? { replaceHero360: input.replaceHero360 }
                  : { replaceHero360: act.campaign.replaceHero360 !== false }),
              }
              : null
            : workingHomeConfig.campaign;

        workingHomeConfig = {
          ...workingHomeConfig,
          ...(act.heroProductId !== undefined ? { heroProductId: act.heroProductId } : {}),
          ...(act.homeBestSellerIds !== undefined ? { homeBestSellerIds: act.homeBestSellerIds } : {}),
          ...(act.homeNewArrivalIds !== undefined ? { homeNewArrivalIds: act.homeNewArrivalIds } : {}),
          ...(act.showCategories !== undefined ? { showCategories: act.showCategories } : {}),
          ...(act.showBestSellers !== undefined ? { showBestSellers: act.showBestSellers } : {}),
          ...(act.showBundle !== undefined ? { showBundle: act.showBundle } : {}),
          ...(act.showNewArrivals !== undefined ? { showNewArrivals: act.showNewArrivals } : {}),
          ...(act.showNewsletter !== undefined ? { showNewsletter: act.showNewsletter } : {}),
          ...(act.campaign !== undefined ? { campaign: mergedCampaign } : {}),
        };
      }
      homeConfigDirty = true;
      appliedCount++;
      details.push(
        act.resetToDefault
          ? "تم إرجاع الواجهة الرئيسية لتصميم SOLE الأصلي"
          : "تم تحديث تصميم وحملة الواجهة الرئيسية بنجاح"
      );
    } else if (act.type === "update_store_settings") {
      const numMapping: Array<[keyof typeof act, string]> = [
        ["freeShippingThreshold", "free_shipping_threshold"],
        ["shippingFee", "shipping_fee"],
        ["shippingFeeDelta", "shipping_fee_delta"],
        ["shippingFeeUpper", "shipping_fee_upper"],
      ];
      for (const [prop, key] of numMapping) {
        const val = act[prop];
        if (typeof val === "number" && Number.isFinite(val)) {
          if (!(key in rollback.settingsBefore)) {
            rollback.settingsBefore[key] = ctx.settings[key] ?? "";
          }
          await updateSetting(key, String(Math.max(0, Math.round(val))));
          appliedCount++;
        }
      }
      const strMapping: Array<[keyof typeof act, string]> = [
        ["storeName", "store_name"],
        ["whatsappNumber", "whatsapp_number"],
        ["supportEmail", "support_email"],
        ["instapayNumber", "instapay_number"],
        ["vodafoneCashNumber", "vodafone_cash_number"],
        ["socialInstagram", "social_instagram"],
        ["socialFacebook", "social_facebook"],
        ["socialTiktok", "social_tiktok"],
        ["socialYoutube", "social_youtube"],
        ["socialTelegram", "social_telegram"],
      ];
      for (const [prop, key] of strMapping) {
        const val = act[prop];
        if (typeof val === "string" && val.trim()) {
          if (!(key in rollback.settingsBefore)) {
            rollback.settingsBefore[key] = ctx.settings[key] ?? "";
          }
          await updateSetting(key, val.trim().slice(0, 240));
          appliedCount++;
        }
      }
      details.push("تم تحديث إعدادات الشحن والمتجر");
    } else if (act.type === "create_product") {
      const created = await createProduct({
        name: act.name,
        brand: act.brand,
        slug:
          act.slug ||
          act.name
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, "")
            .trim()
            .replace(/\s+/g, "-") ||
          `product-${Date.now().toString(36)}`,
        description: act.description,
        price: Math.max(1, Math.round(act.price)),
        compareAtPrice: act.compareAtPrice ?? null,
        imageUrl: act.imageUrl || "/products/whey-isolate-gold.jpg",
        category: act.category,
        colorway: act.colorway ?? null,
        nutritionFacts: act.nutritionFacts ?? null,
        ingredients: act.ingredients ?? null,
        isBestSeller: Boolean(act.isBestSeller),
        isNew: act.isNew !== false,
      });
      rollback.createdProductIds?.push(created.id);
      if (act.stock !== undefined || act.costPrice !== undefined) {
        await setProductInventory(created.id, {
          ...(act.stock !== undefined ? { stock: Math.max(0, Math.round(act.stock)) } : {}),
          ...(act.costPrice !== undefined ? { costPrice: Math.max(0, Math.round(act.costPrice)) } : {}),
          note: "إضافة منتج جديد عبر القائد الذكي AI",
        });
      }
      appliedCount++;
      details.push(`تم إضافة المنتج الجديد «${created.name}»`);
    } else if (act.type === "update_product_details") {
      for (const item of act.items) {
        const prod = ctx.productsById.get(item.productId);
        if (!prod) continue;
        rollback.productDetailsBefore?.push({
          id: prod.id,
          name: prod.name,
          brand: prod.brand,
          category: prod.category,
          description: prod.description || "",
          imageUrl: prod.imageUrl || "/products/whey-isolate-gold.jpg",
          colorway: prod.colorway ?? null,
          nutritionFacts: prod.nutritionFacts ?? null,
          ingredients: prod.ingredients ?? null,
          nicheImageUrl: prod.nicheImageUrl ?? null,
          allowPackDiscount: prod.allowPackDiscount,
        });
        await updateProduct(prod.id, {
          ...(item.name !== undefined ? { name: item.name } : {}),
          ...(item.brand !== undefined ? { brand: item.brand } : {}),
          ...(item.category !== undefined ? { category: item.category } : {}),
          ...(item.description !== undefined ? { description: item.description } : {}),
          ...(item.colorway !== undefined ? { colorway: item.colorway } : {}),
          ...(item.nutritionFacts !== undefined ? { nutritionFacts: item.nutritionFacts } : {}),
          ...(item.ingredients !== undefined ? { ingredients: item.ingredients } : {}),
          ...(item.imageUrl !== undefined ? { imageUrl: item.imageUrl } : {}),
        });
        if (item.nicheImageUrl !== undefined || item.allowPackDiscount !== undefined) {
          await saveProductExtras(prod.id, {
            ...(item.nicheImageUrl !== undefined ? { nicheImageUrl: item.nicheImageUrl } : {}),
            ...(item.allowPackDiscount !== undefined ? { allowPackDiscount: item.allowPackDiscount } : {}),
          });
        }
        appliedCount++;
      }
      details.push(`تم تحديث بيانات/صور ${act.items.length} منتج`);
    } else if (act.type === "delete_product") {
      const prod = ctx.productsById.get(act.productId);
      if (prod) {
        rollback.deletedProductsBefore?.push({
          name: prod.name,
          brand: prod.brand,
          slug: prod.slug,
          category: prod.category,
          description: prod.description || "",
          price: prod.price,
          compareAtPrice: prod.compareAtPrice,
          costPrice: prod.costPrice,
          stock: prod.stock,
          imageUrl: prod.imageUrl || "/products/whey-isolate-gold.jpg",
          colorway: prod.colorway ?? null,
          nutritionFacts: prod.nutritionFacts ?? null,
          ingredients: prod.ingredients ?? null,
          isBestSeller: Boolean(prod.isBestSeller),
          isNew: Boolean(prod.isNew),
        });
        await deleteProduct(prod.id);
        appliedCount++;
        details.push(`تم حذف المنتج «${prod.name}»`);
      }
    } else if (act.type === "bulk_update_order_status") {
      const allOrders = await getAllOrders();
      const byId = new Map(allOrders.map((o) => [o.id, o]));
      let changed = 0;
      for (const oid of act.orderIds) {
        const targetOrder = byId.get(oid);
        if (!targetOrder) continue;
        rollback.ordersBefore.push({
          id: targetOrder.id,
          status: targetOrder.status as AiOrderStatus,
        });
        await updateOrderStatus(targetOrder.id, act.newStatus);
        changed++;
        appliedCount++;
      }
      details.push(`تم تحديث حالة ${changed} طلب إلى ${ORDER_STATUS_LABELS_AR[act.newStatus] || act.newStatus}`);
    } else if (act.type === "update_order_details") {
      const allOrders = await getAllOrders();
      const targetOrder = allOrders.find((o) => o.id === act.orderId);
      if (targetOrder) {
        rollback.orderDetailsBefore?.push({
          id: targetOrder.id,
          shippingName: targetOrder.shippingName,
          shippingPhone: targetOrder.shippingPhone,
          shippingCity: targetOrder.shippingCity,
          shippingAddress: targetOrder.shippingAddress,
          shippingNotes: targetOrder.shippingNotes ?? null,
        });
        await updateOrderDetails(targetOrder.id, {
          shippingName: act.shippingName ?? targetOrder.shippingName,
          shippingPhone: act.shippingPhone ?? targetOrder.shippingPhone,
          shippingCity: act.shippingCity ?? targetOrder.shippingCity,
          shippingAddress: act.shippingAddress ?? targetOrder.shippingAddress,
          shippingNotes: act.shippingNotes !== undefined ? act.shippingNotes : targetOrder.shippingNotes,
        });
        appliedCount++;
        details.push(`تم تحديث بيانات الشحن للطلب #${targetOrder.id}`);
      }
    } else if (act.type === "create_manual_order") {
      const adminUser = await ensureAdminOwnerUser();
      const rawPhone = (act.customerPhone || "").trim();
      const cleanPhone = normalizeEgyptPhone(rawPhone) || rawPhone || "01000000000";
      const customerName = (act.customerName || "").trim() || "عميل بيع مباشر (كاش)";
      const city = (act.city || "").trim() || (act.isQuickCashSale ? "استلام مباشر" : "القاهرة");
      const address = (act.address || "").trim() || (act.isQuickCashSale ? "استلام مباشر / بيع سريع" : city);
      const accountingState = await getAccountingState();
      let subtotal = 0;
      const costMap: HistoricalItemCostMap = {};
      const verifiedItems = act.items
        .map((it, idx) => {
          const prod = it.productId ? ctx.productsById.get(it.productId) : undefined;
          if (!prod) return null;
          const size = it.size || "عبوة واحدة";
          const unitsPerPack = getPackUnits(size);
          const linePrice =
            typeof it.customUnitPrice === "number" &&
            Number.isFinite(it.customUnitPrice) &&
            it.customUnitPrice > 0
              ? Math.round(it.customUnitPrice)
              : getPackUnitPrice(size, prod.price, prod.allowPackDiscount);
          subtotal += linePrice * it.quantity;
          const invEntry = accountingState.inventory[String(prod.id)];
          const unitCost =
            typeof invEntry?.costPrice === "number" && Number.isFinite(invEntry.costPrice)
              ? Math.max(0, Math.round(invEntry.costPrice))
              : prod.costPrice;
          costMap[`${prod.id}:${size}`] = { unitCost, unitsPerPack };
          costMap[`idx:${idx}`] = { unitCost, unitsPerPack };
          return {
            productId: prod.id,
            quantity: it.quantity,
            size,
            price: linePrice,
            productName: prod.name,
            imageUrl: prod.imageUrl || "/products/whey-isolate-gold.jpg",
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (verifiedItems.length > 0) {
        await reserveStockForOrder(
          verifiedItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            size: i.size,
            productName: i.productName,
          }))
        );
        const discountAmount = Math.min(subtotal, Math.max(0, Math.round(act.customDiscount || 0)));
        const shippingCost = Math.max(0, Math.round(act.shippingCost ?? 0));
        const isWalkIn = Boolean(act.isQuickCashSale) || city === "استلام مباشر";
        const zoneFee = isWalkIn
          ? 0
          : getShippingFeeForCity(city, {
              cairoGiza: parseInt(ctx.settings["shipping_fee"] || "50", 10),
              deltaCanal: parseInt(ctx.settings["shipping_fee_delta"] || "65", 10),
              upperRedSea: parseInt(ctx.settings["shipping_fee_upper"] || "85", 10),
            });
        const total = Math.max(0, subtotal - discountAmount + shippingCost);
        try {
          const createdOrder = await createOrder(
            adminUser.id,
            total,
            {
              name: customerName,
              phone: cleanPhone,
              city,
              address,
              notes: act.notes || "طلب مسجل عبر A2Z AI",
            },
            verifiedItems,
            act.paymentMethod || "cod",
            {
              subtotal,
              shippingCost,
              actualCourierCost: zoneFee,
              discountAmount,
              couponCode: discountAmount > 0 ? "AI-POS" : null,
              paymentReceiptUrl: null,
              paymentReference: "AI-POS",
              itemCosts: costMap,
            },
            { initialStatus: act.status || (isWalkIn ? "delivered" : "confirmed"), clearUserCart: false }
          );
          rollback.createdOrderIds?.push(createdOrder.id);
          appliedCount++;
          details.push(`تم إنشاء الطلب #${createdOrder.id} للعميل «${customerName}» (${formatEgpPlain(total)}) وخصم المخزون تلقائياً`);

          const digits = cleanPhone.replace(/\D/g, "");
          const hasRealPhone = digits.length >= 10 && digits !== "01000000000";
          const waDigits = digits.startsWith("0") && digits.length === 11 ? `2${digits}` : digits;
          const itemsText = verifiedItems
            .map((it) => `• ${it.productName} (${it.size}) ×${it.quantity} — ${formatEgpPlain(it.price * it.quantity)}`)
            .join("\n");
          const whatsappMessage = `أهلاً ${customerName} 💪\nتم تسجيل وتأكيد طلبك رقم #${createdOrder.id} من *A2Z Nutrition*:\n${itemsText}\n\nالإجمالي: *${formatEgpPlain(total)}*${shippingCost > 0 ? ` (شامل الشحن ${formatEgpPlain(shippingCost)})` : ""}\nالعنوان: ${city} — ${address}\nشكراً لثقتك في A2Z! 🏆`;

          createdOrders.push({
            orderId: createdOrder.id,
            customerName,
            customerPhone: cleanPhone,
            shippingCity: city,
            shippingAddress: address,
            total,
            subtotal,
            shippingCost,
            discountAmount,
            paymentMethod: act.paymentMethod || "cod",
            status: act.status || (isWalkIn ? "delivered" : "confirmed"),
            createdAt: new Date(createdOrder.createdAt).toISOString(),
            whatsappUrl: hasRealPhone
              ? `https://wa.me/${waDigits}?text=${encodeURIComponent(whatsappMessage)}`
              : null,
            whatsappMessage,
            items: verifiedItems,
          });
        } catch (err) {
          await restoreStockForOrder(
            verifiedItems.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              size: i.size,
              productName: i.productName,
            }))
          );
          throw err;
        }
      }
    } else if (act.type === "replace_order_item") {
      const allOrders = await getAllOrders();
      const targetOrder = allOrders.find((o) => o.id === act.orderId);
      const newProd = act.newProductId ? ctx.productsById.get(act.newProductId) : undefined;
      if (targetOrder && newProd && targetOrder.items.length > 0) {
        const idxToReplace = act.oldProductId
          ? targetOrder.items.findIndex((it) => it.productId === act.oldProductId)
          : 0;
        const safeIdx = idxToReplace >= 0 ? idxToReplace : 0;
        const oldItem = targetOrder.items[safeIdx];
        const newSize = act.newSize || "عبوة واحدة";
        const newQuantity = Math.max(1, Math.min(50, Math.round(act.newQuantity || oldItem.quantity)));
        const newUnitPrice =
          typeof act.customUnitPrice === "number" &&
          Number.isFinite(act.customUnitPrice) &&
          act.customUnitPrice > 0
            ? Math.round(act.customUnitPrice)
            : getPackUnitPrice(newSize, newProd.price, newProd.allowPackDiscount);

        const nextItems = targetOrder.items.map((it, idx) =>
          idx === safeIdx
            ? {
                productId: newProd.id,
                quantity: newQuantity,
                size: newSize,
                price: newUnitPrice,
                productName: newProd.name,
                imageUrl: newProd.imageUrl || "/products/whey-isolate-gold.jpg",
              }
            : {
                productId: it.productId,
                quantity: it.quantity,
                size: it.size,
                price: it.price,
                productName: it.productName,
                imageUrl: it.imageUrl,
              }
        );

        const nextSubtotal = nextItems.reduce((s, it) => s + it.price * it.quantity, 0);
        const prevShipping = targetOrder.shippingCost ?? 0;
        const prevDiscount = targetOrder.discountAmount ?? 0;
        const nextTotal = Math.max(0, nextSubtotal - prevDiscount + prevShipping);

        const accountingState = await getAccountingState();
        const nextCostMap: HistoricalItemCostMap = {};
        nextItems.forEach((it, idx) => {
          const p = ctx.productsById.get(it.productId);
          const invEntry = accountingState.inventory[String(it.productId)];
          const unitCost =
            typeof invEntry?.costPrice === "number" && Number.isFinite(invEntry.costPrice)
              ? Math.max(0, Math.round(invEntry.costPrice))
              : p?.costPrice ?? Math.round(it.price * DEFAULT_COST_RATIO);
          const unitsPerPack = getPackUnits(it.size);
          nextCostMap[`${it.productId}:${it.size}`] = { unitCost, unitsPerPack };
          nextCostMap[`idx:${idx}`] = { unitCost, unitsPerPack };
        });

        await restoreStockForOrder([
          {
            productId: oldItem.productId,
            quantity: oldItem.quantity,
            size: oldItem.size,
            productName: oldItem.productName,
          },
        ]);
        try {
          await reserveStockForOrder([
            {
              productId: newProd.id,
              quantity: newQuantity,
              size: newSize,
              productName: newProd.name,
            },
          ]);
        } catch (err) {
          await reserveStockForOrder([
            {
              productId: oldItem.productId,
              quantity: oldItem.quantity,
              size: oldItem.size,
              productName: oldItem.productName,
            },
          ]).catch(() => {});
          throw err;
        }

        rollback.replacedOrderItemsBefore?.push({
          orderId: targetOrder.id,
          previousTotal: targetOrder.total,
          previousSubtotal: targetOrder.subtotal ?? targetOrder.total,
          previousShippingCost: prevShipping,
          previousActualCourierCost: targetOrder.actualCourierCost,
          previousDiscountAmount: prevDiscount,
          previousCouponCode: targetOrder.couponCode ?? null,
          previousItems: targetOrder.items.map((it) => ({
            productId: it.productId,
            quantity: it.quantity,
            size: it.size,
            price: it.price,
            productName: it.productName,
            imageUrl: it.imageUrl,
          })),
          restoredItem: {
            productId: oldItem.productId,
            quantity: oldItem.quantity,
            size: oldItem.size,
            productName: oldItem.productName,
          },
          reservedItem: {
            productId: newProd.id,
            quantity: newQuantity,
            size: newSize,
            productName: newProd.name,
          },
        });

        await replaceOrderItemsAndTotals(targetOrder.id, nextTotal, nextItems, {
          subtotal: nextSubtotal,
          shippingCost: prevShipping,
          actualCourierCost: targetOrder.actualCourierCost ?? prevShipping,
          discountAmount: prevDiscount,
          couponCode: targetOrder.couponCode ?? null,
          paymentReceiptUrl: targetOrder.paymentReceiptUrl ?? null,
          paymentReference: targetOrder.paymentReference ?? null,
          itemCosts: nextCostMap,
        });

        appliedCount++;
        details.push(
          `تم استبدال «${oldItem.productName}» بـ «${newProd.name}» في الطلب #${targetOrder.id} وتحديث المخزون والإجمالي (${formatEgpPlain(nextTotal)})`
        );
      }
    } else if (act.type === "moderate_reviews") {
      const reviewMap = new Map(ctx.recentReviews.map((r) => [r.id, r]));
      for (const item of act.items) {
        const prev = reviewMap.get(item.reviewId);
        if (item.action === "delete") {
          await deleteProductReview(item.reviewId);
        } else {
          if (prev) rollback.reviewsBefore?.push({ id: prev.id, isApproved: prev.isApproved });
          await toggleReviewApproval(item.reviewId, item.action === "approve");
        }
        appliedCount++;
      }
      details.push(`تم تحديث حالة ${act.items.length} تقييم عملاء`);
    } else if (act.type === "update_customer_crm") {
      const contactKey = normalizePhoneKey(act.phone);
      const prevCust = ctx.topCustomers.find((c) => c.contactKey === contactKey);
      rollback.crmBefore?.push({
        contactKey,
        note: prevCust?.note || "",
        isBlocked: Boolean(prevCust?.isBlocked),
      });
      let nextNote = act.notes !== undefined ? act.notes : prevCust?.note || "";
      if (act.isVip === true && !nextNote.includes("VIP")) {
        nextNote = `⭐ VIP${nextNote ? ` • ${nextNote}` : ""}`;
      } else if (act.isVip === false) {
        nextNote = nextNote.replace(/⭐\s*VIP\s*•?\s*/g, "").trim();
      }
      await upsertCustomerCrmNote({
        contactKey,
        note: nextNote,
        isBlocked: act.isBlocked,
      });
      appliedCount++;
      details.push(`تم تحديث ملف العميل (${act.customerName || act.phone})`);
    } else if (act.type === "create_supplier") {
      const created = await createSupplier({
        name: act.name,
        phone: act.phone,
        notes: act.notes,
      });
      appliedCount++;
      details.push(`تم إضافة المورد «${created.name}»`);
    } else if (act.type === "record_supplier_payment") {
      await recordSupplierPayment(act.supplierId, act.amount);
      appliedCount++;
      details.push(`تم تسجيل دفعة للمورد #${act.supplierId} بقيمة ${formatEgpPlain(act.amount)}`);
    } else if (act.type === "create_purchase_invoice") {
      const sup = act.supplierId ? ctx.suppliers.find((s) => s.id === act.supplierId) : null;
      await createPurchaseInvoice({
        supplierId: sup?.id ?? null,
        supplierName: sup?.name || "مورد عام",
        invoiceNumber: act.invoiceNumber,
        invoiceDate: act.invoiceDate || new Date().toISOString().slice(0, 10),
        paidAmount: act.paidAmount ?? 0,
        notes: act.notes,
        items: act.items.map((it) => ({
          ...it,
          productName: ctx.productsById.get(it.productId)?.name,
        })),
      });
      appliedCount++;
      details.push(`تم تسجيل فاتورة المشتريات وتحديث المخزون والتكلفة`);
    } else if (act.type === "delete_expense") {
      const found = ctx.recentExpenses.find((e) => e.id === act.expenseId);
      if (found) {
        rollback.deletedExpensesBefore?.push({
          title: found.title,
          amount: found.amount,
          date: found.date,
          category: found.category,
        });
      }
      await deleteAccountingExpense(act.expenseId);
      appliedCount++;
      details.push(`تم حذف المصروف «${found?.title || act.title || act.expenseId}»`);
    } else if (act.type === "update_opening_capital") {
      rollback.openingCapitalBefore = ctx.openingCapital;
      await updateOpeningCapital(act.openingCapital);
      appliedCount++;
      details.push(`تم تحديث رأس المال الافتتاحي إلى ${formatEgpPlain(act.openingCapital)}`);
    } else if (act.type === "update_category_banners") {
      if (!homeConfigSaved) {
        homeConfigSaved = true;
        rollback.homeConfigBefore = ctx.settings["home_layout_config"] ?? null;
      }
      const nextOverrides: Record<string, string> = {
        ...(workingHomeConfig.categoryBannerOverrides || {}),
      };
      for (const [k, v] of Object.entries(act.overrides)) {
        if (!VALID_BANNER_IDS.has(k as AiCategoryBannerId)) continue;
        if (v === null || v === "") {
          delete nextOverrides[k];
        } else if (typeof v === "string" && v.trim()) {
          nextOverrides[k] = v.trim();
        }
      }
      workingHomeConfig = {
        ...workingHomeConfig,
        categoryBannerOverrides: nextOverrides,
      };
      homeConfigDirty = true;
      appliedCount++;
      details.push("تم تحديث بانرات أقسام الواجهة الرئيسية بنجاح");
    } else if (act.type === "send_telegram_alert") {
      const tg = await getTelegramConfig();
      if (!tg.configured) {
        throw new Error("بوت تليجرام غير مربوط بعد — أضف Bot Token و Chat ID في الإعدادات أولاً.");
      }
      const safeHtml = act.message
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      const sent = await sendTelegramMessage(tg.botToken, tg.chatId, `👑 <b>القائد الذكي SOLE AI</b>\n\n${safeHtml}`);
      if (!sent.ok) {
        throw new Error(sent.error || "تعذر إرسال رسالة تليجرام");
      }
      appliedCount++;
      details.push("تم إرسال التقرير فوراً إلى بوت تليجرام");
    }
  }

  if (homeConfigDirty) {
    await updateSetting("home_layout_config", JSON.stringify(workingHomeConfig));
  }

  const snapshot = await saveAiActionSnapshot({
    title: input.title,
    summary: details.join(" • ") || input.summary,
    actionsJson: JSON.stringify(input.actions),
    rollbackJson: JSON.stringify(rollback),
    affectedCount: Math.max(1, appliedCount),
  });

  return {
    snapshot: {
      id: snapshot.id,
      title: snapshot.title,
      summary: snapshot.summary,
      status: snapshot.status,
      affectedCount: snapshot.affectedCount,
      createdAt: snapshot.createdAt,
      rolledBackAt: snapshot.rolledBackAt,
    },
    appliedCount,
    details,
    createdOrders,
  };
}

/**
 * 1-Click Rollback: Restores every product, inventory item, coupon, expense, and homepage
 * campaign configuration back to its exact state prior to the approved AI action!
 */
export async function rollbackAiActionSnapshot(snapshotId: number): Promise<{
  success: true;
  restoredTitle: string;
}> {
  const rec = await getAiActionSnapshotById(snapshotId);
  if (!rec) {
    throw new Error("لم يتم العثور على سجل هذه العملية");
  }
  if (rec.status === "rolled_back") {
    throw new Error("تم التراجع عن هذه العملية مسبقاً");
  }

  const rollback = JSON.parse(rec.rollbackJson) as Partial<RollbackPayload>;

  if (Array.isArray(rollback.productsBefore)) {
    for (const p of rollback.productsBefore) {
      await updateProduct(p.id, {
        price: p.price,
        compareAtPrice: p.compareAtPrice,
      });
    }
  }

  if (Array.isArray(rollback.productFlagsBefore)) {
    for (const f of rollback.productFlagsBefore) {
      await updateProduct(f.id, {
        isBestSeller: Boolean(f.isBestSeller),
        isNew: Boolean(f.isNew),
      });
    }
  }

  if (Array.isArray(rollback.deletedCouponsBefore)) {
    for (const c of rollback.deletedCouponsBefore) {
      await createCoupon(c).catch(() => { });
    }
  }

  if (Array.isArray(rollback.ordersBefore)) {
    for (const o of rollback.ordersBefore) {
      await updateOrderStatus(o.id, o.status).catch(() => { });
    }
  }

  if (Array.isArray(rollback.inventoryBefore)) {
    for (const inv of rollback.inventoryBefore) {
      await setProductInventory(inv.id, {
        stock: inv.stock,
        costPrice: inv.costPrice,
        note: `تراجع فوري عن عملية القائد الذكي #${snapshotId}`,
      });
    }
  }

  if (rollback.homeConfigBefore !== undefined) {
    await updateSetting("home_layout_config", rollback.homeConfigBefore ?? "");
  }

  if (rollback.settingsBefore && typeof rollback.settingsBefore === "object") {
    for (const [key, val] of Object.entries(rollback.settingsBefore)) {
      await updateSetting(key, String(val ?? ""));
    }
  }

  if (Array.isArray(rollback.createdCouponIds)) {
    for (const cid of rollback.createdCouponIds) {
      await deleteCoupon(cid).catch(() => { });
    }
  }

  if (Array.isArray(rollback.toggledCouponsBefore)) {
    for (const c of rollback.toggledCouponsBefore) {
      await toggleCouponActive(c.id, c.isActive).catch(() => { });
    }
  }

  if (Array.isArray(rollback.createdExpenseIds)) {
    for (const expId of rollback.createdExpenseIds) {
      await deleteAccountingExpense(expId).catch(() => { });
    }
  }

  if (Array.isArray(rollback.deletedExpensesBefore)) {
    for (const exp of rollback.deletedExpensesBefore) {
      await addAccountingExpense(exp).catch(() => { });
    }
  }

  if (typeof rollback.openingCapitalBefore === "number") {
    await updateOpeningCapital(rollback.openingCapitalBefore).catch(() => { });
  }

  if (Array.isArray(rollback.createdProductIds)) {
    for (const pid of rollback.createdProductIds) {
      await deleteProduct(pid).catch(() => { });
    }
  }

  if (Array.isArray(rollback.productDetailsBefore)) {
    for (const p of rollback.productDetailsBefore) {
      await updateProduct(p.id, {
        name: p.name,
        brand: p.brand,
        category: p.category,
        description: p.description,
        imageUrl: p.imageUrl,
        colorway: p.colorway,
        nutritionFacts: p.nutritionFacts,
        ingredients: p.ingredients,
      }).catch(() => { });
      await saveProductExtras(p.id, {
        nicheImageUrl: p.nicheImageUrl,
        allowPackDiscount: p.allowPackDiscount,
      }).catch(() => { });
    }
  }

  if (Array.isArray(rollback.deletedProductsBefore)) {
    for (const p of rollback.deletedProductsBefore) {
      const recreated = await createProduct({
        name: p.name,
        brand: p.brand,
        slug: p.slug,
        category: p.category,
        description: p.description,
        price: p.price,
        compareAtPrice: p.compareAtPrice,
        imageUrl: p.imageUrl,
        colorway: p.colorway,
        nutritionFacts: p.nutritionFacts,
        ingredients: p.ingredients,
        isBestSeller: p.isBestSeller,
        isNew: p.isNew,
      }).catch(() => null);
      if (recreated) {
        await setProductInventory(recreated.id, {
          stock: p.stock,
          costPrice: p.costPrice,
          note: `استرجاع منتج بعد تراجع #${snapshotId}`,
        }).catch(() => { });
      }
    }
  }

  if (Array.isArray(rollback.orderDetailsBefore)) {
    for (const od of rollback.orderDetailsBefore) {
      await updateOrderDetails(od.id, {
        shippingName: od.shippingName,
        shippingPhone: od.shippingPhone,
        shippingCity: od.shippingCity,
        shippingAddress: od.shippingAddress,
        shippingNotes: od.shippingNotes,
      }).catch(() => { });
    }
  }

  if (Array.isArray(rollback.createdOrderIds)) {
    for (const oid of rollback.createdOrderIds) {
      await updateOrderStatus(oid, "cancelled").catch(() => { });
    }
  }

  if (Array.isArray(rollback.replacedOrderItemsBefore)) {
    for (const rep of rollback.replacedOrderItemsBefore) {
      await restoreStockForOrder([rep.reservedItem]).catch(() => { });
      await reserveStockForOrder([rep.restoredItem]).catch(() => { });
      await replaceOrderItemsAndTotals(
        rep.orderId,
        rep.previousTotal,
        rep.previousItems,
        {
          subtotal: rep.previousSubtotal,
          shippingCost: rep.previousShippingCost,
          actualCourierCost: rep.previousActualCourierCost ?? rep.previousShippingCost,
          discountAmount: rep.previousDiscountAmount,
          couponCode: rep.previousCouponCode ?? null,
        }
      ).catch(() => { });
    }
  }

  if (Array.isArray(rollback.reviewsBefore)) {
    for (const rv of rollback.reviewsBefore) {
      await toggleReviewApproval(rv.id, rv.isApproved).catch(() => { });
    }
  }

  if (Array.isArray(rollback.crmBefore)) {
    for (const c of rollback.crmBefore) {
      await upsertCustomerCrmNote({
        contactKey: c.contactKey,
        note: c.note,
        isBlocked: c.isBlocked,
      }).catch(() => { });
    }
  }

  await markAiActionSnapshotRolledBack(snapshotId);

  return {
    success: true,
    restoredTitle: rec.title,
  };
}

export async function getAiCommanderActionHistory(limit = 25): Promise<AiActionSnapshotSummary[]> {
  return listAiActionSnapshots(limit);
}

const ART_DIRECTOR_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
] as const;

const VALID_COMPOSITIONS = new Set<AiPosterComposition>([
  "hero_pedestal",
  "obsidian_arch",
  "diagonal_slash",
  "monolith_spotlight",
  "royal_frame",
  "cosmic_halo",
  "floating_kinetic",
  "twin_pillars",
]);
const VALID_STAGINGS = new Set<AiPosterStaging>([
  "trio_v",
  "solo_giant",
  "duo_power",
  "cascade_stagger",
]);
const VALID_BACKDROPS = new Set<AiPosterBackdropStyle>([
  "volcanic_rock",
  "liquid_gold",
  "neon_laser",
  "ice_crystal",
  "ramadan_nights",
  "luxury_minimal",
  "crimson_ember",
  "smoke_studio",
]);
const VALID_FX = new Set<AiPosterFx>([
  "fire_embers",
  "lightning_bolts",
  "gold_rings",
  "laser_beams",
  "crescent_lantern",
  "smoke_mist",
  "diamond_sparkles",
  "geometric_grid",
  "lens_flare",
  "basalt_cracks",
]);
const VALID_BADGE_STYLES = new Set<AiPosterBadgeStyle>([
  "metallic_seal",
  "ribbon_tag",
  "diamond_crest",
  "minimal_pill",
]);
const VALID_TYPO_LAYOUTS = new Set<AiPosterTypographyLayout>([
  "bottom_editorial",
  "top_bold_bottom_code",
  "split_cinematic",
]);

function normalizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return fallback;
}

function sanitizeAiSvgMarkup(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  let svg = raw.trim();
  if (!svg || svg.length > 6500) return undefined;
  // Unwrap <svg ...> wrapper if the model included it
  svg = svg
    .replace(/^<svg[^>]*>/i, "")
    .replace(/<\/svg>\s*$/i, "")
    .trim();
  // Strip any active/external/unsafe SVG elements or handlers
  if (
    /<(?:script|foreignObject|iframe|object|embed|image|use|text|style|animate|set)\b/i.test(svg) ||
    /\bon[a-z]+\s*=/i.test(svg) ||
    /javascript:|https?:\/\/|data:/i.test(svg)
  ) {
    return undefined;
  }
  // Ensure it actually contains at least one geometric vector shape
  if (!/<(?:path|circle|ellipse|rect|polygon|polyline|line)\b/i.test(svg)) {
    return undefined;
  }
  return svg;
}

async function generateAiArtDirectionBlueprint(params: {
  apiKey: string;
  theme: HomeCampaignThemeId;
  headline?: string;
  highlight?: string;
  discountBadge?: string;
  couponCode?: string;
  creativeDirection?: string;
  productNames: string[];
  variationSeed: number;
}): Promise<{ blueprint: AiPosterBlueprint; engine: string } | null> {
  const compositionPool: AiPosterComposition[] = [
    "obsidian_arch",
    "diagonal_slash",
    "monolith_spotlight",
    "royal_frame",
    "cosmic_halo",
    "floating_kinetic",
    "twin_pillars",
    "hero_pedestal",
  ];
  const suggestedComp = compositionPool[params.variationSeed % compositionPool.length];

  const prompt = [
    "You are the Executive Luxury Art Director for SOLE Nutrition (Egypt's flagship luxury sports nutrition brand, obsidian black & 24K gold identity).",
    "Invent a DRAMATICALLY ORIGINAL, innovative 4:5 (928x1152) commercial campaign poster blueprint that faithfully fulfills the owner's Arabic/English creative direction.",
    `Campaign theme: ${params.theme}`,
    `Current Arabic headline: ${params.headline || "عروض SOLE الحصرية"} ${params.highlight || ""}`.trim(),
    `Discount badge: ${params.discountBadge || "عرض حصري"}`,
    `Coupon code: ${params.couponCode || ""}`,
    `Real store products being staged on the poster: ${params.productNames.join(", ") || "SOLE Supplements"}`,
    `Variation number: #${params.variationSeed} — MUST be visually distinct from previous variations! Strongly consider composition "${suggestedComp}" unless the user's description explicitly calls for another layout.`,
    params.creativeDirection
      ? `OWNER'S EXACT CREATIVE REQUEST (TOP PRIORITY — OBEY EVERY COLOR, MOOD, ELEMENT, PRODUCT COUNT & TEXT REQUEST): "${params.creativeDirection}"`
      : "No extra user prompt — surprise the owner with a bold, museum-grade luxury campaign poster in SOLE's obsidian & gold aesthetic.",
    "",
    "Return ONLY valid JSON matching this exact schema (no markdown, no explanation):",
    "{",
    '  "conceptNameAr": "اسم فني عربي قصير ومبتكر للتصميم (3-5 كلمات، مثال: بركان البازلت الذهبي)",',
    '  "composition": "one of: hero_pedestal | obsidian_arch | diagonal_slash | monolith_spotlight | royal_frame | cosmic_halo | floating_kinetic | twin_pillars",',
    '  "staging": "one of: trio_v | solo_giant | duo_power | cascade_stagger (use solo_giant if owner asks for 1 bottle/minimal, duo_power for 2, trio_v or cascade_stagger for 3)",',
    '  "backdropStyle": "one of: volcanic_rock | liquid_gold | neon_laser | ice_crystal | ramadan_nights | luxury_minimal | crimson_ember | smoke_studio",',
    '  "fx": ["pick 2 to 4 from: fire_embers | lightning_bolts | gold_rings | laser_beams | crescent_lantern | smoke_mist | diamond_sparkles | geometric_grid | lens_flare | basalt_cracks"],',
    '  "badgeStyle": "one of: metallic_seal | ribbon_tag | diamond_crest | minimal_pill",',
    '  "typographyLayout": "one of: bottom_editorial | top_bold_bottom_code | split_cinematic",',
    '  "watermarkText": "SHORT 1-2 WORD UPPERCASE ENGLISH EDITORIAL WATERMARK (e.g. MOLTEN GOLD, BLACK FRIDAY, ICE POWER)",',
    '  "palette": {',
    '    "bgTop": "#hex dark rich top background (MUST match user requested colors while staying dark luxury!)",',
    '    "bgMid": "#hex deep mid background",',
    '    "bgBottom": "#hex deep obsidian bottom (#050608 or matching dark tint)",',
    '    "accentHex": "#hex bright luxury primary accent (e.g. #f5c542 gold, #38bdf8 ice blue, #ef4444 crimson, #10b981 emerald)",',
    '    "secondaryHex": "#hex secondary glow/highlight color",',
    '    "glowHex": "#hex volumetric spotlight core color",',
    '    "badgeFill": "#hex high-contrast badge background",',
    '    "badgeText": "#hex legible badge text (#ffffff or #110d02)"',
    "  },",
    '  "headlineOverride": "optional short Arabic headline ONLY if the owner requested new text inside the image, else empty string",',
    '  "subtitleOverride": "optional short Arabic tagline (max 45 chars) matching the concept, or empty string",',
    '  "badgeOverride": "optional short Arabic discount text ONLY if owner specified a different percentage/offer, else empty string",',
    '  "couponOverride": "optional coupon code ONLY if owner wrote a specific code, else empty string",',
    '  "customSvgMarkup": "Creative pure SVG backdrop elements ONLY (<g>, <defs>, <linearGradient>, <radialGradient>, <stop>, <path>, <circle>, <ellipse>, <rect>, <polygon>, <line>) sized for viewBox 0 0 928 1152. Draw bold sculptural geometric art, volumetric rays, arches, flames, lightning, crystals, or luxury frames matching the prompt (opacity 0.18-0.55 so real product jars pop in front). NO <svg>, NO <text>, NO <script>, NO external URLs. Max 3500 chars."',
    "}",
  ].join("\n");

  for (const model of ART_DIRECTOR_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 1.05,
            maxOutputTokens: 2048,
          },
        }),
        signal: AbortSignal.timeout(14_000),
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) break;
        continue;
      }

      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts;
      const rawText = Array.isArray(parts)
        ? parts
          .filter((p: any) => typeof p?.text === "string" && !p?.thought)
          .map((p: any) => p.text)
          .join("\n")
          .trim()
        : "";
      if (!rawText) continue;

      const cleaned = rawText
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const s = cleaned.indexOf("{");
      const e = cleaned.lastIndexOf("}");
      if (s < 0 || e <= s) continue;

      const parsed = JSON.parse(cleaned.slice(s, e + 1)) as Record<string, any>;
      const pal = (parsed.palette && typeof parsed.palette === "object" ? parsed.palette : {}) as Record<
        string,
        unknown
      >;

      const fxList = Array.isArray(parsed.fx)
        ? parsed.fx.filter((x: unknown): x is AiPosterFx => typeof x === "string" && VALID_FX.has(x as AiPosterFx)).slice(0, 4)
        : [];

      const blueprint: AiPosterBlueprint = {
        conceptNameAr:
          typeof parsed.conceptNameAr === "string" && parsed.conceptNameAr.trim()
            ? parsed.conceptNameAr.trim().slice(0, 50)
            : "تصميم SOLE المبتكر",
        composition: VALID_COMPOSITIONS.has(parsed.composition)
          ? parsed.composition
          : suggestedComp,
        staging: VALID_STAGINGS.has(parsed.staging) ? parsed.staging : "trio_v",
        backdropStyle: VALID_BACKDROPS.has(parsed.backdropStyle)
          ? parsed.backdropStyle
          : "volcanic_rock",
        fx: fxList.length > 0 ? fxList : ["gold_rings", "diamond_sparkles"],
        badgeStyle: VALID_BADGE_STYLES.has(parsed.badgeStyle)
          ? parsed.badgeStyle
          : "metallic_seal",
        typographyLayout: VALID_TYPO_LAYOUTS.has(parsed.typographyLayout)
          ? parsed.typographyLayout
          : "bottom_editorial",
        watermarkText:
          typeof parsed.watermarkText === "string" && parsed.watermarkText.trim()
            ? parsed.watermarkText.trim().toUpperCase().slice(0, 22)
            : "SOLE ELITE",
        palette: {
          bgTop: normalizeHex(pal.bgTop, "#1c1308"),
          bgMid: normalizeHex(pal.bgMid, "#0b0b0f"),
          bgBottom: normalizeHex(pal.bgBottom, "#050507"),
          accentHex: normalizeHex(pal.accentHex, "#f5c542"),
          secondaryHex: normalizeHex(pal.secondaryHex, "#fb923c"),
          glowHex: normalizeHex(pal.glowHex, "#f5c542"),
          badgeFill: normalizeHex(pal.badgeFill, "#f5c542"),
          badgeText: normalizeHex(pal.badgeText, "#120d02"),
        },
        headlineOverride:
          typeof parsed.headlineOverride === "string" && parsed.headlineOverride.trim()
            ? parsed.headlineOverride.trim().slice(0, 48)
            : undefined,
        subtitleOverride:
          typeof parsed.subtitleOverride === "string" && parsed.subtitleOverride.trim()
            ? parsed.subtitleOverride.trim().slice(0, 64)
            : undefined,
        badgeOverride:
          typeof parsed.badgeOverride === "string" && parsed.badgeOverride.trim()
            ? parsed.badgeOverride.trim().slice(0, 24)
            : undefined,
        couponOverride:
          typeof parsed.couponOverride === "string" && parsed.couponOverride.trim()
            ? parsed.couponOverride.trim().toUpperCase().slice(0, 20)
            : undefined,
        customSvgMarkup: sanitizeAiSvgMarkup(parsed.customSvgMarkup),
        variationSeed: params.variationSeed,
      };

      return { blueprint, engine: model };
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * 2-Tier Real Generative AI Campaign Poster & Editing Studio:
 * - Tier 1: Full-pixel generative creation & surgical conversational editing via `generateOrEditAiImage`
 *   (Gemini Nano Banana 2.1 multi-turn `previous_interaction_id` / Gemini 3 Pro Image / GPT Image 2 via Forge).
 * - Tier 2: Live Gemini AI Creative Art Director (`gemini-4-hydrogen` / `gemini-3.8-flash`) fallback
 *   when cloud pixel engines hit quota, returning clear diagnostic info (`pixelWarning`, `quotaBlocked`).
 */
export async function generateAiCampaignArtwork(input: {
  theme: HomeCampaignThemeId;
  headline?: string;
  highlight?: string;
  discountBadge?: string;
  couponCode?: string;
  creativeDirection?: string;
  productIds?: number[];
  productNames?: string[];
  variationSeed?: number;
  editMode?: "generate" | "edit";
  aspectRatio?: AiDesignAspectRatio;
  sourceImage?: InlineImageInput | null;
  styleReference?: InlineImageInput | null;
  previousInteractionId?: string | null;
}): Promise<
  | {
    generated: true;
    mode: "image";
    dataUrl: string;
    base64: string;
    mimeType: string;
    ext: "png" | "jpg" | "webp";
    engine: string;
    interactionId?: string | null;
  }
  | {
    generated: true;
    mode: "blueprint";
    blueprint: AiPosterBlueprint;
    engine: string;
    pixelWarning?: string;
    quotaBlocked?: boolean;
  }
  | {
    generated: false;
    reason: string;
    quotaBlocked?: boolean;
  }
> {
  const { apiKey } = await getGeminiApiKeyInfo();
  const variationSeed =
    typeof input.variationSeed === "number" ? input.variationSeed : Math.floor(Date.now() % 1000);
  const mode = input.editMode === "edit" ? "edit" : "generate";

  const pixelRes = await generateOrEditAiImage({
    mode,
    prompt:
      input.creativeDirection?.trim() ||
      `Luxury ${input.theme} commercial campaign poster for SOLE Nutrition featuring the selected products with dramatic cinematic lighting.`,
    aspectRatio: input.aspectRatio || "4:5",
    imageSize: "1K",
    theme: input.theme,
    headline: input.headline,
    highlight: input.highlight,
    discountBadge: input.discountBadge,
    couponCode: input.couponCode,
    productIds: input.productIds,
    sourceImage: input.sourceImage,
    styleReference: input.styleReference,
    previousInteractionId: input.previousInteractionId,
    variationSeed,
  });

  if (pixelRes.ok) {
    return {
      generated: true,
      mode: "image",
      dataUrl: pixelRes.image.dataUrl,
      base64: pixelRes.image.base64,
      mimeType: pixelRes.image.mimeType,
      ext: pixelRes.image.ext,
      engine: pixelRes.image.engine,
      interactionId: pixelRes.image.interactionId ?? null,
    };
  }

  // If the owner explicitly requested surgical pixel-editing on an existing image and pixel models failed,
  // don't overwrite their artwork with a generic 2D canvas unless they are generating a campaign poster.
  if (mode === "edit") {
    return {
      generated: false,
      reason: pixelRes.reason,
      quotaBlocked: pixelRes.quotaBlocked,
    };
  }

  // Tier 2: LIVE Gemini AI Creative Art Director + Bespoke SVG Scene Generator (Works on Free Tier!)
  if (apiKey) {
    const artDirected = await generateAiArtDirectionBlueprint({
      apiKey,
      theme: input.theme,
      headline: input.headline,
      highlight: input.highlight,
      discountBadge: input.discountBadge,
      couponCode: input.couponCode,
      creativeDirection: input.creativeDirection,
      productNames: (input.productNames || []).slice(0, 4),
      variationSeed,
    });
    if (artDirected) {
      return {
        generated: true,
        mode: "blueprint",
        blueprint: artDirected.blueprint,
        engine: artDirected.engine,
        pixelWarning: pixelRes.reason,
        quotaBlocked: pixelRes.quotaBlocked,
      };
    }
  }

  return {
    generated: false,
    reason: pixelRes.reason,
    quotaBlocked: pixelRes.quotaBlocked,
  };
}
