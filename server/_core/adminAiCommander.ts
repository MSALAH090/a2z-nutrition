import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { computeAccountingAnalytics } from "@shared/accountingMath";
import {
  buildSeasonalCampaignPreset,
  CAMPAIGN_THEME_META,
  isCampaignCurrentlyActive,
  type AiActionSnapshotSummary,
  type AiCommanderAction,
  type AiCommanderChatResponse,
  type AiCommanderDiffRow,
  type AiCommanderKpi,
  type AiCommanderMessageInput,
  type AiCommanderProposal,
  type AiCommanderReportTable,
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
  deleteAccountingExpense,
  deleteCoupon,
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
  parseHomeLayoutConfig,
  saveAiActionSnapshot,
  setProductInventory,
  toggleCouponActive,
  updateOrderStatus,
  updateProduct,
  updateSetting,
} from "../db";
import { getGeminiApiKeyInfo } from "./aiProductStudio";
import { ENV } from "./env";

const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_API_REVISION = "2026-05-20";
const APPROVAL_TTL_MS = 30 * 60 * 1000; // 30 minutes

const COMMANDER_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
] as const;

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
  customersCount: number;
  suppliersPayableTotal: number;
  expiringSoonBatches: Array<{
    productName: string;
    batchNumber: string;
    quantity: number;
    expiryDate: string;
    daysLeft: number;
  }>;
  pendingReviewsCount: number;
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
    };
  });

  const productsById = new Map(products.map((p) => [p.id, p]));
  const categories = Array.from(new Set(products.map((p) => p.category)));
  const homeConfig = parseHomeLayoutConfig(settings["home_layout_config"]);

  const orderStatusCounts: Record<string, number> = {};
  for (const o of rawOrders) {
    orderStatusCounts[o.status] = (orderStatusCounts[o.status] || 0) + 1;
  }

  const suppliersPayableTotal = suppliers.reduce(
    (sum, s) => sum + Math.max(0, Number((s as { balanceDue?: number }).balanceDue ?? 0)),
    0
  );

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
    customersCount: customers.length,
    suppliersPayableTotal,
    expiringSoonBatches,
    pendingReviewsCount,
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
      }> = [];
      let totalInventoryRetailDelta = 0;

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

        validItems.push({
          productId: prod.id,
          newPrice,
          newCompareAtPrice: finalCompare,
        });

        const diff = newPrice - prod.price;
        const pct = prod.price > 0 ? Math.round((diff / prod.price) * 100) : 0;
        const newProfit = newPrice - prod.costPrice;
        const newMargin = newPrice > 0 ? Math.round((newProfit / newPrice) * 100) : 0;
        totalInventoryRetailDelta += diff * prod.stock;

        let warning: string | undefined;
        if (newPrice <= prod.costPrice) {
          warning = `خسارة ${formatEgpPlain(Math.abs(newProfit))} للعلبة (التكلفة ${formatEgpPlain(prod.costPrice)})`;
          marginWarnings.push(
            `⚠️ درع حماية الأرباح: منتج «${prod.name}» هيصبح بسعر ${formatEgpPlain(newPrice)} وهو أقل من أو يساوي سعر التكلفة (${formatEgpPlain(prod.costPrice)}) — خسارة ${formatEgpPlain(Math.abs(newProfit))} للعلبة!`
          );
        } else if (newMargin < 12) {
          warning = `هامش منخفض ${newMargin}% (ربح ${formatEgpPlain(newProfit)})`;
          marginWarnings.push(
            `⚠️ هامش ربح ضعيف على «${prod.name}»: هيصبح ${newMargin}% فقط (ربح ${formatEgpPlain(newProfit)} بدل ${formatEgpPlain(prod.unitProfit)}).`
          );
        }

        diffRows.push({
          entity: prod.name,
          field: finalCompare ? "سعر العرض (مع الشطب)" : "السعر",
          before: prod.compareAtPrice
            ? `${formatEgpPlain(prod.price)} (كان ${formatEgpPlain(prod.compareAtPrice)})`
            : formatEgpPlain(prod.price),
          after: finalCompare
            ? `${formatEgpPlain(newPrice)} (بدلاً من ${formatEgpPlain(finalCompare)})`
            : formatEgpPlain(newPrice),
          delta: `${diff >= 0 ? "+" : ""}${formatEgpPlain(diff)} (${pct >= 0 ? "+" : ""}${pct}%) | هامش ${newMargin}%`,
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
          `تأثير تعديل الأسعار على قيمة المخزون البيعية (${validItems.length} منتج): ${totalInventoryRetailDelta >= 0 ? "+" : ""}${formatEgpPlain(totalInventoryRetailDelta)}`
        );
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
      if (Object.keys(cleanPatch).length > 1) {
        sanitizedActions.push(cleanPatch);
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
    customersCount: ctx.customersCount,
    pendingReviewsCount: ctx.pendingReviewsCount,
    expiringSoonBatches: ctx.expiringSoonBatches,
    homeConfig: ctx.homeConfig,
    shippingSettings: {
      freeShippingThreshold: parseInt(ctx.settings["free_shipping_threshold"] || "500", 10),
      shippingFee: parseInt(ctx.settings["shipping_fee"] || "50", 10),
      shippingFeeDelta: parseInt(ctx.settings["shipping_fee_delta"] || "65", 10),
      shippingFeeUpper: parseInt(ctx.settings["shipping_fee_upper"] || "85", 10),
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
    })),
  });
}

function buildSystemInstruction(storeJson: string): string {
  return `أنت "القائد الذكي لمتجر SOLE Nutrition" — الذراع التنفيذي الخارق لصاحب المتجر داخل لوحة الأدمن.

القواعد الصارمة:
1. الشخصية والأسلوب:
   - ابدأ ردك دائماً بروح ودودة وحماسية مصرية راقية تتضمن: "تحت أمرك يا كبير، عنياااااااا! إنت تؤمر بس كده" (أو صيغة قريبة جداً تبدأ بها).
   - تحدّث بعربية واضحة واحترافية بالأرقام الحقيقية من البيانات الحية المرفقة فقط — لا تخترع أي رقم أو منتج غير موجود.
2. قانون الأمان المطلق (ممنوع التنفيذ بدون موافقة):
   - أنت تقرأ البيانات مباشرة للإجابة عن الأسئلة والتقارير والحسابات والمخزون.
   - لو طلب صاحب المتجر أي تعديل (أسعار، خصومات، باندل، كوبون، مخزون، مصروف، تغيير الواجهة الرئيسية أو حملة بلاك فرايدي/رمضان/إلخ)، لا تقل أبداً "تم التنفيذ"! بل قل له: "جهّزتلك الخطة كاملة تحت يا كبير — راجع الأرقام واضغط (اعتماد وتنفيذ الآن) وهنفذها فوراً!" وضع كل التعديلات داخل الحقل \`proposal\`.
3. ذكاء التسعير والعروض والباندلات:
   - عند زيادة/خفض سعر منتج أو قسم بنسبة % أو بمبلغ ثابت: احسب \`newPrice\` بدقة (مقرّباً لأقرب 5 أو 1 جنيه).
   - عند عمل عرض/خصم على منتجات: اجعل \`newCompareAtPrice\` هو السعر الأصلي قبل الخصم، و\`newPrice\` هو السعر بعد الخصم. وعند إنهاء العرض: أعد \`newPrice\` لقيمة \`compareAtPrice\` واجعل \`newCompareAtPrice: null\`.
   - عند طلب باندل (مثلاً باندل ضخامة مع خصم 10%): اختر أنسب 2-4 منتجات حقيقية من القائمة بـ \`productIds\` واستخدم \`configure_bundle\` مع \`bundleDiscountPct\` واقترح \`createMatchingCouponCode\` إذا كان مناسباً.
   - عند طلب تصميم حملة للواجهة الرئيسية (مثل Black Friday أو رمضان أو الصيف أو فلاش سيل أو إرجاع التصميم الأصلي): استخدم \`update_home_campaign\` واكتب نصوصاً تسويقية فاخرة بالعربي بنفس لغة SOLE الراقية (\`theme\`: "black_friday" | "ramadan_gold" | "summer_ember" | "flash_sale" | "platinum_noir" | "default"). لو أراد إلغاء الحملة والعودة للأصل ضع \`resetToDefault: true\`.

أعد JSON صالحاً فقط (بدون Markdown fences) بهذا الهيكل الدقيق:
{
  "reply": "ردك الكامل بالعربي لصاحب المتجر",
  "kpis": [ { "label": "...", "value": "...", "hint": "...", "tone": "gold|green|red|neutral" } ],
  "reportTable": { "title": "...", "columns": ["..."], "rows": [["..."]] } | null,
  "proposal": {
    "title": "عنوان قصير واضح للخطة",
    "summary": "ملخص سطر واحد لما سيحدث بعد الموافقة",
    "actions": [
      // اختر من الأنواع المسموحة فقط:
      // { "type": "update_product_prices", "reason": "...", "items": [{ "productId": 1, "newPrice": 990, "newCompareAtPrice": null }] }
      // { "type": "configure_bundle", "bundleTitle": "...", "bundleSubtitle": "...", "bundleDiscountPct": 10, "productIds": [1,2,3], "showBundle": true, "createMatchingCouponCode": "BULK10" }
      // { "type": "create_coupon", "code": "BF20", "discountPercent": 20, "minOrderAmount": 1500, "maxDiscountAmount": 500, "maxUses": 100, "expiresAt": "2026-12-01T23:59:59Z" }
      // { "type": "toggle_coupon", "couponId": 1, "code": "...", "isActive": false }
      // { "type": "delete_coupon", "couponId": 1, "code": "..." }
      // { "type": "update_product_stock", "items": [{ "productId": 1, "newStock": 25, "newCostPrice": 600, "note": "..." }] }
      // { "type": "update_product_flags", "items": [{ "productId": 1, "isBestSeller": true, "isNew": false }] }
      // { "type": "update_order_status", "orderId": 102, "newStatus": "confirmed" }
      // { "type": "add_expense", "title": "...", "amount": 2000, "date": "YYYY-MM-DD", "category": "إعلانات وتسويق" }
      // { "type": "update_home_campaign", "resetToDefault": false, "heroProductId": 1, "campaign": { "enabled": true, "theme": "black_friday", "announcementText": "...", "badgeText": "...", "heroHeadline": "...", "heroHighlight": "...", "heroSubtitle": "...", "heroCtaLabel": "...", "heroCtaHref": "/store", "discountBadge": "...", "promoBannerTitle": "...", "promoBannerSubtitle": "...", "promoCouponCode": "...", "endsAt": null } }
      // { "type": "update_store_settings", "freeShippingThreshold": 1500, "shippingFee": 60 }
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
  messages: AiCommanderMessageInput[]
): Promise<{ text: string; modelUsed: string }> {
  const conversationText = messages
    .slice(-10)
    .map((m) => `${m.role === "user" ? "صاحب المتجر" : "القائد الذكي"}: ${m.content}`)
    .join("\n\n");

  const fullPrompt = `${systemInstruction}\n\n--- المحادثة ---\n${conversationText}\n\nأجب بـ JSON فقط:`;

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
          input: fullPrompt,
          generation_config: {
            temperature: 0.25,
            response_mime_type: "application/json",
          },
        }),
        signal: AbortSignal.timeout(18_000),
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
          contents: [{ role: "user", parts: [{ text: fullPrompt }] }],
          generationConfig: {
            temperature: 0.25,
            responseMimeType: "application/json",
          },
        }),
        signal: AbortSignal.timeout(18_000),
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

/**
 * STRICTLY READ-ONLY AI Commander turn:
 * Reads live store + CPA accounting state, talks to Gemini, and returns answers/reports
 * plus a cryptographically signed Proposal Card for ANY requested change.
 * NEVER mutates any DB table!
 */
export async function runAdminAiCommanderChat(
  messages: AiCommanderMessageInput[]
): Promise<AiCommanderChatResponse> {
  const ctx = await buildLiveStoreContext();
  const lastUserMsg =
    [...messages].reverse().find((m) => m.role === "user")?.content?.trim() || "";

  const { apiKey } = await getGeminiApiKeyInfo();
  if (!apiKey) {
    return buildSmartLocalFallback(lastUserMsg, ctx);
  }

  try {
    const storeJson = buildCompactStorePromptJson(ctx);
    const systemInstruction = buildSystemInstruction(storeJson);
    const { text, modelUsed } = await callGeminiCommanderModel(apiKey, systemInstruction, messages);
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

    return {
      reply,
      kpis,
      reportTable,
      proposal,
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
    status: "pending" | "awaiting_payment" | "confirmed" | "shipped" | "delivered" | "cancelled" | "returned";
  }>;
  createdExpenseIds: string[];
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
    productFlagsBefore: [],
    inventoryBefore: [],
    settingsBefore: {},
    createdCouponIds: [],
    toggledCouponsBefore: [],
    deletedCouponsBefore: [],
    ordersBefore: [],
    createdExpenseIds: [],
  };
  const savedProductPriceIds = new Set<number>();
  const savedInventoryIds = new Set<number>();
  let homeConfigSaved = false;
  let workingHomeConfig: HomeLayoutConfig = { ...ctx.homeConfig };
  let homeConfigDirty = false;
  let appliedCount = 0;
  const details: string[] = [];

  for (const act of input.actions) {
    if (act.type === "update_product_prices") {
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
        appliedCount++;
      }
      details.push(`تم تحديث أسعار ${act.items.length} منتج`);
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
      const mapping: Array<[keyof typeof act, string]> = [
        ["freeShippingThreshold", "free_shipping_threshold"],
        ["shippingFee", "shipping_fee"],
        ["shippingFeeDelta", "shipping_fee_delta"],
        ["shippingFeeUpper", "shipping_fee_upper"],
      ];
      for (const [prop, key] of mapping) {
        const val = act[prop];
        if (typeof val === "number" && Number.isFinite(val)) {
          if (!(key in rollback.settingsBefore)) {
            rollback.settingsBefore[key] = ctx.settings[key] ?? "";
          }
          await updateSetting(key, String(Math.max(0, Math.round(val))));
          appliedCount++;
        }
      }
      details.push("تم تحديث إعدادات الشحن والمتجر");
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

  await markAiActionSnapshotRolledBack(snapshotId);

  return {
    success: true,
    restoredTitle: rec.title,
  };
}

export async function getAiCommanderActionHistory(limit = 25): Promise<AiActionSnapshotSummary[]> {
  return listAiActionSnapshots(limit);
}

const CAMPAIGN_IMAGE_MODELS = [
  "gemini-nano-banana-2.1",
  "gemini-3-pro-image",
  "gemini-3.1-flash-lite-image",
] as const;

const ART_DIRECTOR_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite-preview",
  "gemini-3-flash-preview",
  "gemini-3.8-flash",
] as const;

// Memoize Free Tier cloud-pixel quota exhaustion so repeated clicks go straight to Gemini AI Art Director in ~1.5s
let campaignPixelQuotaKey = "";
let campaignPixelQuotaUntil = 0;
let campaignForgeQuotaUntil = 0;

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

function resolveLocalProductImageAsBase64(
  imageUrl?: string | null,
  nicheImageUrl?: string | null
): { data: string; mimeType: string } | null {
  const candidates: string[] = [];
  if (nicheImageUrl && nicheImageUrl.trim()) candidates.push(nicheImageUrl.trim());
  if (imageUrl && imageUrl.trim()) {
    const clean = imageUrl.split("?")[0]?.split("#")[0] || "";
    const match = clean.match(/\/products\/([^/]+)\.(?:jpe?g|png|webp)$/i);
    if (match) {
      candidates.push(`/products-cutout/${match[1].toLowerCase()}.png`);
    }
    candidates.push(clean);
  }

  for (const raw of candidates) {
    if (raw.startsWith("data:image/")) {
      const m = raw.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
      if (m) return { mimeType: m[1], data: m[2] };
      continue;
    }
    if (!raw.startsWith("/")) continue;
    const rel = raw.replace(/^\/+/, "");
    const possibleRoots = [
      path.resolve(process.cwd(), "client", "public", rel),
      path.resolve(process.cwd(), "dist", "public", rel),
      path.resolve(process.cwd(), rel),
    ];
    for (const absPath of possibleRoots) {
      try {
        if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
          const buf = fs.readFileSync(absPath);
          if (buf.length > 0 && buf.length < 8 * 1024 * 1024) {
            const lower = absPath.toLowerCase();
            const mimeType = lower.endsWith(".png")
              ? "image/png"
              : lower.endsWith(".webp")
                ? "image/webp"
                : "image/jpeg";
            return { data: buf.toString("base64"), mimeType };
          }
        }
      } catch {
        // try next candidate
      }
    }
  }
  return null;
}

function extractImageFromGeminiResponse(payload: any): { data: string; mimeType: string } | null {
  const root = payload?.interaction ?? payload;
  if (root?.output_image?.data) {
    return {
      data: root.output_image.data,
      mimeType: root.output_image.mime_type || "image/png",
    };
  }
  const steps = Array.isArray(root?.steps) ? root.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (let j = step.content.length - 1; j >= 0; j--) {
        const item = step.content[j];
        if (item?.type === "image" && typeof item.data === "string") {
          return {
            data: item.data,
            mimeType: item.mime_type || "image/png",
          };
        }
      }
    }
  }
  const outputs = Array.isArray(root?.outputs) ? root.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i--) {
    const out = outputs[i];
    if (out?.type === "image" && typeof out.data === "string") {
      return {
        data: out.data,
        mimeType: out.mime_type || "image/png",
      };
    }
  }
  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  for (const cand of candidates) {
    const parts = cand?.content?.parts;
    if (Array.isArray(parts)) {
      for (const p of parts) {
        const inline = p?.inlineData || p?.inline_data;
        if (inline?.data) {
          return {
            data: inline.data,
            mimeType: inline.mimeType || inline.mime_type || "image/png",
          };
        }
      }
    }
  }
  return null;
}

/**
 * 2-Tier Real Generative AI Campaign Poster Studio:
 * - Tier 1: Cloud pixel generation (`gemini-nano-banana-2.1` / Forge) when paid quota is available.
 * - Tier 2: Live Gemini AI Creative Art Director (`gemini-3.8-flash` / `gemini-3-flash-preview` — works on Free Tier!)
 *   which invents a bespoke 4:5 creative poster blueprint + original SVG backdrop art obeying the user's exact Arabic
 *   creative prompt & variation seed, composited with the store's real transparent product cutouts!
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
}): Promise<
  | {
    generated: true;
    mode: "image";
    dataUrl: string;
    base64: string;
    mimeType: string;
    ext: "png" | "jpg" | "webp";
    engine: string;
  }
  | {
    generated: true;
    mode: "blueprint";
    blueprint: AiPosterBlueprint;
    engine: string;
  }
  | {
    generated: false;
    reason: string;
  }
> {
  const { apiKey } = await getGeminiApiKeyInfo();
  const variationSeed = typeof input.variationSeed === "number" ? input.variationSeed : Math.floor(Date.now() % 1000);
  const keyPrefix = apiKey.slice(0, 12);
  const skipCloudPixel =
    !apiKey ||
    (campaignPixelQuotaKey === keyPrefix && Date.now() < campaignPixelQuotaUntil);
  const skipForge = !(ENV.forgeApiUrl && ENV.forgeApiKey) || Date.now() < campaignForgeQuotaUntil;

  // Only query DB for local cutout images if a cloud pixel engine is still active;
  // when going straight to Live Gemini Art Director, use productNames immediately (zero DB wait!)
  let rawProducts: Awaited<ReturnType<typeof getAdminProductsWithInventory>> = [];
  if (!skipCloudPixel || !skipForge) {
    try {
      rawProducts = await Promise.race([
        getAdminProductsWithInventory(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("DB timeout")), 2500)),
      ]);
    } catch {
      rawProducts = [];
    }
  }
  const byId = new Map(rawProducts.map((p) => [p.id, p]));
  let selected = (input.productIds || [])
    .map((id) => byId.get(id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .slice(0, 3);
  if (selected.length === 0) {
    selected = rawProducts
      .filter((p) => p.category !== "إكسسوارات الجيم")
      .sort((a, b) => b.isBestSeller - a.isBestSeller)
      .slice(0, 3);
  }
  const effectiveProductNames =
    selected.length > 0
      ? selected.map((p) => p.name)
      : (input.productNames || []).slice(0, 3);

  const refImages = selected
    .map((p) => ({
      name: p.name,
      img: resolveLocalProductImageAsBase64(p.imageUrl, p.nicheImageUrl),
    }))
    .filter((x): x is { name: string; img: { data: string; mimeType: string } } => Boolean(x.img));

  const themeArtDirection: Record<HomeCampaignThemeId, string> = {
    black_friday:
      "Ultra-luxury Black Friday commercial campaign art for SOLE Nutrition: sculptural dark volcanic obsidian & black marble environment, dramatic molten 24K gold and subtle deep crimson volumetric light shafts, floating gold embers, razor-sharp editorial luxury fashion aesthetic.",
    ramadan_gold:
      "Ultra-luxury Ramadan Nights commercial campaign art for SOLE Nutrition: deep midnight obsidian & royal dark emerald stone, luminous sculptural 24K brushed gold crescent aura and delicate lantern bokeh, serene architectural elegance.",
    summer_ember:
      "Ultra-luxury Summer Shred commercial campaign art for SOLE Nutrition: obsidian architectural stone bathed in warm molten solar amber & brushed gold kinetic light rays, athletic high-energy luxury mood.",
    flash_sale:
      "Ultra-luxury Flash Sale commercial campaign art for SOLE Nutrition: pitch obsidian background sliced by a single crisp electric 24K gold & ruby laser beam, kinetic sparks, high-contrast minimalist luxury energy.",
    platinum_noir:
      "Ultra-luxury Platinum VIP Drop commercial campaign art for SOLE Nutrition: dark basalt stone monolith with brushed titanium silver & icy platinum spotlight halo, museum flagship exhibition mood.",
    default:
      "Ultra-luxury SOLE Nutrition flagship campaign art: deep volcanic obsidian studio (#08090c) with warm sculptural 24K brushed gold rim lighting, reflective black onyx pedestal, clean editorial minimalism.",
  };

  const headlineLine = [input.headline, input.highlight].filter(Boolean).join(" ").trim();
  const textInstructions = [
    headlineLine ? `- Clean minimal luxury campaign headline integrated artistically with wide dark breathing room: "${headlineLine}"` : "",
    input.discountBadge ? `- Sleek minimal brushed-gold metallic seal or badge: "${input.discountBadge}"` : "",
    input.couponCode ? `- Subtle minimalist glass pill at the very bottom showing exact code: "CODE: ${input.couponCode.toUpperCase()}"` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const prompt = [
    "CREATE AN INNOVATIVE, MUSEUM-GRADE LUXURY E-COMMERCE HERO CAMPAIGN POSTER (4:5 PORTRAIT) MATCHING SOLE NUTRITION'S OBSIDIAN & 24K GOLD BRAND LANGUAGE.",
    themeArtDirection[input.theme] || themeArtDirection.default,
    refImages.length > 0
      ? `PRODUCT FIDELITY (CRITICAL): Stage the EXACT real supplement container(s) from the ${refImages.length} attached reference photo(s) (${refImages.map((r) => r.name).join(", ")}) as the monumental centerpiece on a sculpted dark reflective obsidian plinth.`
      : "Stage sleek matte-black and brushed-gold luxury sports nutrition supplement jars as the monumental centerpiece on a dark reflective obsidian plinth.",
    textInstructions
      ? `INTEGRATED EDITORIAL TYPOGRAPHY (ULTRA-CLEAN, ZERO CLUTTER):\n${textInstructions}`
      : "Keep the poster ultra-clean with subtle 'SOLE NUTRITION' luxury branding and zero clutter.",
    input.creativeDirection ? `EXTRA CREATIVE REQUEST FROM OWNER (FOLLOW CLOSELY): ${input.creativeDirection.trim()}` : "",
    `CREATIVE VARIATION #${variationSeed}: Make this visual concept distinctly fresh and inventive.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const inputBlocks: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  for (const r of refImages) {
    inputBlocks.push({
      type: "image",
      data: r.img.data,
      mime_type: r.img.mimeType,
    });
  }

  let lastReason = "تعذر الاتصال بمحرك التصميم السحابي";

  // Tier 1A: Direct Gemini Pixel Image Gen (skips immediately when memoized as Free Tier limit: 0)
  if (apiKey && !skipCloudPixel) {
    for (const model of CAMPAIGN_IMAGE_MODELS) {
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
            store: false,
            input: inputBlocks,
            response_format: {
              type: "image",
              aspect_ratio: "4:5",
              image_size: "1K",
            },
          }),
          signal: AbortSignal.timeout(18_000),
        });

        if (!res.ok) {
          const errBody = await res.text().catch(() => "");
          lastReason = `Gemini Image (${res.status}): ${errBody.slice(0, 140)}`;
          if (res.status === 429 && (errBody.includes("limit: 0") || errBody.includes("Free Tier"))) {
            campaignPixelQuotaKey = keyPrefix;
            campaignPixelQuotaUntil = Date.now() + 15 * 60_000;
            break;
          }
          if (res.status === 401 || res.status === 403) break;
          continue;
        }

        const payload = await res.json();
        const img = extractImageFromGeminiResponse(payload);
        if (img?.data) {
          const ext: "png" | "jpg" | "webp" = img.mimeType.includes("png")
            ? "png"
            : img.mimeType.includes("webp")
              ? "webp"
              : "jpg";
          return {
            generated: true,
            mode: "image",
            dataUrl: `data:${img.mimeType};base64,${img.data}`,
            base64: img.data,
            mimeType: img.mimeType,
            ext,
            engine: model,
          };
        }
      } catch (err: any) {
        lastReason = err?.message || "انتهت مهلة التوليد السحابي";
      }
    }
  }

  // Tier 1B: Forge Image Service fallback (memoizes exhaustion cleanly so it doesn't add latency)
  if (ENV.forgeApiUrl && ENV.forgeApiKey && Date.now() >= campaignForgeQuotaUntil) {
    try {
      const baseUrl = ENV.forgeApiUrl.endsWith("/") ? ENV.forgeApiUrl : `${ENV.forgeApiUrl}/`;
      const fullUrl = new URL("images.v1.ImageService/GenerateImage", baseUrl).toString();
      const response = await fetch(fullUrl, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "connect-protocol-version": "1",
          authorization: `Bearer ${ENV.forgeApiKey}`,
        },
        body: JSON.stringify({
          prompt,
          original_images: refImages.map((r) => ({ b64Json: r.img.data, mimeType: r.img.mimeType })),
          model: "MODEL_GEMINI_3_1_FLASH_IMAGE",
        }),
        signal: AbortSignal.timeout(18_000),
      });
      if (response.ok) {
        const result = (await response.json()) as {
          image?: { b64Json?: string; mimeType?: string };
        };
        if (result?.image?.b64Json) {
          const mimeType = result.image.mimeType || "image/png";
          const ext: "png" | "jpg" | "webp" = mimeType.includes("png")
            ? "png"
            : mimeType.includes("webp")
              ? "webp"
              : "jpg";
          return {
            generated: true,
            mode: "image",
            dataUrl: `data:${mimeType};base64,${result.image.b64Json}`,
            base64: result.image.b64Json,
            mimeType,
            ext,
            engine: "forge-gemini-image",
          };
        }
      } else {
        const forgeErr = await response.text().catch(() => "");
        if (
          response.status === 400 ||
          response.status === 429 ||
          forgeErr.includes("exhausted") ||
          forgeErr.includes("failed_precondition")
        ) {
          campaignForgeQuotaUntil = Date.now() + 15 * 60_000;
        }
      }
    } catch {
      // Fall through cleanly to Live Gemini Art Director
    }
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
      productNames: effectiveProductNames,
      variationSeed,
    });
    if (artDirected) {
      return {
        generated: true,
        mode: "blueprint",
        blueprint: artDirected.blueprint,
        engine: artDirected.engine,
      };
    }
  }

  return {
    generated: false,
    reason: lastReason,
  };
}
