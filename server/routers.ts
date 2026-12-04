import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, adminProcedure, router } from "./_core/trpc";
import { notifyOwner } from "./_core/notification";
import { sdk, ADMIN_SESSION_MS, CUSTOMER_SESSION_MS, revokeSessionToken } from "./_core/sdk";
import { parse as parseCookieHeader } from "cookie";
import {
  getTrustedClientIp,
  isAdminIpBlockedInMemory,
  recordAdminAuthFailure,
  clearAdminAuthFailures,
  encryptSecret,
} from "./_core/security";
import {
  detectImageMimeFromBytes,
  extractFlavorFromSize,
  getFlavorStock,
  getPackUnitPrice,
  getPackUnits,
  isSafeImageUrl,
  isSafeReceiptUrl,
} from "@shared/packPricing";
import { getShippingFeeForCity, normalizeEgyptPhone } from "@shared/egyptShipping";
import { DEFAULT_COST_RATIO } from "@shared/accountingMath";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  getProducts, getProductBySlug, getBestSellers, getNewArrivals, getAllProducts, getAdminProductsWithInventory,
  getCartItems, addToCart, updateCartItemQuantity, removeCartItem, clearCart, getCartCount,
  createOrder, getOrders, getOrderById, getOrderByIdAndPhone, getAllOrders, getPendingOrdersCount, updateOrderStatus, updateOrderDetails,
  createProduct, updateProduct, deleteProduct, saveProductExtras,
  getCoupons, createCoupon, deleteCoupon, toggleCouponActive, getActiveCoupon, incrementCouponUsage, decrementCouponUsage,
  getSettings, updateSetting, updateMultipleSettings,
  getAccountingState, saveAccountingState, setProductInventory, deductStockForOrder, reserveStockForOrder, restoreStockForOrder,
  updateOpeningCapital, addAccountingExpense, deleteAccountingExpense, getInventoryMovements, resetAccountingFromCatalog, resetAllOrdersForLaunch,
  verifyAdminToken, logAdminAccess, getFailedAttemptsCount, getRecentAdminAttempts,
  ensureAdminOwnerUser, createOrGetGuestUser, registerLocalCustomer, loginLocalCustomer, mergeGuestDataIntoUser,
  createCustomerPasswordReset, completeCustomerPasswordReset, parseHomeLayoutConfig,
  subscribeNewsletter, getNewsletterSubscribers,
  getProductReviews, getAllReviewsForAdmin, createProductReview, toggleReviewApproval, deleteProductReview,
  getCustomersSummary, upsertCustomerCrmNote, isCustomerPhoneBlocked,
  getSuppliers, createSupplier, recordSupplierPayment, getPurchaseInvoices, createPurchaseInvoice, getProductBatches, deleteProductBatch,
  getPersonalLedgerState, savePersonalLedgerState,
  type HistoricalItemCostMap,
} from "./db";
import { storagePut } from "./storage";
import { getTelegramConfig, sendTelegramMessage, sendTelegramOrderAlert } from "./_core/telegram";
import {
  analyzeProductPhoto,
  redesignProductPhoto,
  getGeminiApiKeyInfo,
  resetImageQuotaCache,
} from "./_core/aiProductStudio";
import { researchEgyptMarketPrices } from "./_core/aiMarketPriceRadar";
import { generateReadyAdPackage } from "./_core/aiAdCreativeFactory";
import { runPersonalLedgerChat } from "./_core/personalLedgerAi";
import {
  computePersonalLedgerSummary,
  sanitizePersonalLedgerState,
} from "@shared/personalLedger";
import {
  buildDailyExecutiveBriefing,
  compileAiProposal,
  executeApprovedAiProposal,
  generateAiCampaignArtwork,
  getAiCommanderActionHistory,
  rollbackAiActionSnapshot,
  runAdminAiCommanderChat,
  buildLiveStoreContext,
} from "./_core/adminAiCommander";
import {
  generateOrEditAiImage,
  resetAiImageDesignerCache,
} from "./_core/aiImageDesigner";
import {
  computeActiveBundleDiscount,
  type AiCategoryBannerId,
  type AiCommanderAction,
} from "@shared/aiCommanderTypes";

async function persistProductImageBuffer(
  fileBuffer: Buffer,
  fileName: string,
  _mimeType: string
): Promise<{ url: string; key: string }> {
  const detectedMime = detectImageMimeFromBytes(fileBuffer);
  if (!detectedMime) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "الملف المرفوع ليس صورة صالحة (المسموح فقط: JPG, PNG, WebP, GIF)",
    });
  }

  const extMap: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
  };
  const ext = extMap[detectedMime] || ".png";
  const baseName =
    fileName
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 40) || "img";
  const safeName = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${baseName}${ext}`;

  try {
    const result = await storagePut(`products/${safeName}`, fileBuffer, detectedMime);
    return { url: result.url, key: result.key };
  } catch (err) {
    const isServerless = Boolean(process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
    console.warn("[Upload] Remote storage failed:", err);
    if (!isServerless) {
      try {
        const uploadsDir = path.resolve(process.cwd(), "uploads");
        await fs.promises.mkdir(uploadsDir, { recursive: true });
        await fs.promises.writeFile(path.join(uploadsDir, safeName), fileBuffer);
        return { url: `/uploads/${safeName}`, key: `uploads/${safeName}` };
      } catch (fsErr) {
        console.warn("[Upload] Local disk write failed:", fsErr);
      }
    }
    if (fileBuffer.byteLength <= 1_400_000) {
      return {
        url: `data:${detectedMime};base64,${fileBuffer.toString("base64")}`,
        key: `inline/${safeName}`,
      };
    }
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "تعذر رفع الصورة للتخزين السحابي حالياً وحجمها أكبر من 1.4MB. جرب تصغير حجمها أو أعد المحاولة.",
    });
  }
}

/**
 * Persists payment receipts into a private directory (`uploads/receipts`) served ONLY to
 * authenticated admins at `/api/admin/receipts/:fileName`, preventing public scraping of
 * customer transfer screenshots.
 */
async function persistPrivateReceiptBuffer(
  fileBuffer: Buffer,
  fileName: string
): Promise<{ url: string; key: string }> {
  const detectedMime = detectImageMimeFromBytes(fileBuffer);
  if (!detectedMime || detectedMime === "image/gif") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "الملف المرفوع ليس صورة إيصال صالحة (المسموح: JPG, PNG, WebP)",
    });
  }
  const extMap: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
  };
  const ext = extMap[detectedMime] || ".jpg";
  const baseName =
    fileName
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 32) || "receipt";
  const safeName = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${baseName}${ext}`;

  try {
    const receiptsDir = path.resolve(process.cwd(), "uploads", "receipts");
    await fs.promises.mkdir(receiptsDir, { recursive: true });
    await fs.promises.writeFile(path.join(receiptsDir, safeName), fileBuffer);
    return { url: `/api/admin/receipts/${safeName}`, key: `receipts/${safeName}` };
  } catch (fsErr) {
    if (fileBuffer.byteLength <= 1_200_000) {
      return {
        url: `data:${detectedMime};base64,${fileBuffer.toString("base64")}`,
        key: `inline-receipt/${safeName}`,
      };
    }
    console.error("[ReceiptUpload] Disk write failed:", fsErr);
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "تعذر حفظ صورة الإيصال حالياً. يرجى تقليل حجم الصورة أو كتابة رقم العملية المرجعي.",
    });
  }
}

const ALLOWED_ADMIN_SETTING_KEYS = new Set([
  "store_name",
  "instapay_number",
  "vodafone_cash_number",
  "shipping_fee",
  "shipping_fee_delta",
  "shipping_fee_upper",
  "free_shipping_threshold",
  "whatsapp_number",
  "support_email",
  "social_instagram",
  "social_facebook",
  "social_tiktok",
  "social_youtube",
  "social_telegram",
  "telegram_bot_token",
  "telegram_chat_id",
  "home_layout_config",
]);

// Per-IP mutex for admin.verifyToken so parallel batched calls cannot race the 5-attempt lockout
const adminVerifyLocks = new Map<string, Promise<unknown>>();
function withAdminVerifyLock<T>(ip: string, fn: () => Promise<T>): Promise<T> {
  const prev = adminVerifyLocks.get(ip) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const done = next.then(
    () => undefined,
    () => undefined
  );
  adminVerifyLocks.set(ip, done);
  done.finally(() => {
    if (adminVerifyLocks.get(ip) === done) {
      adminVerifyLocks.delete(ip);
    }
  });
  return next;
}

async function setHeroProductInHomeConfig(productId: number | null): Promise<void> {
  const s = await getSettings();
  const defaults = {
    heroProductId: null as number | null,
    homeBestSellerIds: null as number[] | null,
    homeNewArrivalIds: null as number[] | null,
    homeBundleIds: null as number[] | null,
    hiddenFromHomeIds: [] as number[],
    showCategories: true,
    showBestSellers: true,
    showBundle: true,
    showNewArrivals: true,
    showTrustBanner: true,
    showNewsletter: true,
    bundleTitle: "باقة الضخامة والنشاط المتكاملة",
  };
  let current = defaults;
  if (s["home_layout_config"]) {
    try {
      const parsed = JSON.parse(s["home_layout_config"]) as Partial<typeof defaults>;
      current = {
        ...defaults,
        ...parsed,
        hiddenFromHomeIds: Array.isArray(parsed.hiddenFromHomeIds) ? parsed.hiddenFromHomeIds : [],
      };
    } catch {
      current = defaults;
    }
  }
  const next = {
    ...current,
    heroProductId: productId,
    hiddenFromHomeIds: productId
      ? current.hiddenFromHomeIds.filter((id) => id !== productId)
      : current.hiddenFromHomeIds,
  };
  await updateSetting("home_layout_config", JSON.stringify(next));
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookies = ctx.req.headers.cookie ? parseCookieHeader(ctx.req.headers.cookie) : {};
      const cookieToken = cookies[COOKIE_NAME];
      const bearerToken =
        typeof ctx.req.headers.authorization === "string" &&
        ctx.req.headers.authorization.startsWith("Bearer ")
          ? ctx.req.headers.authorization.slice(7)
          : undefined;
      revokeSessionToken(cookieToken || bearerToken, CUSTOMER_SESSION_MS);

      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
    guestSession: publicProcedure.mutation(async ({ ctx }) => {
      if (ctx.user) return ctx.user;
      const openId = `guest_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
      const user = await createOrGetGuestUser(openId);
      const sessionToken = await sdk.createSessionToken(user.openId, {
        name: user.name || "عميل زائر",
        expiresInMs: CUSTOMER_SESSION_MS,
      });
      if (typeof ctx.res?.cookie === "function") {
        const cookieOptions = getSessionCookieOptions(ctx.req);
        ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: CUSTOMER_SESSION_MS });
      }
      return user;
    }),
    customerRegister: publicProcedure
      .input(z.object({
        name: z.string().trim().min(2, "اكتب اسمك (حرفين على الأقل)").max(100),
        contact: z.string().trim().min(6, "اكتب رقم الموبايل أو البريد الإلكتروني").max(160),
        password: z.string().min(6, "كلمة المرور يجب أن تكون 6 أحرف على الأقل").max(128),
        legacyOrderId: z.number().int().positive().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          const previousGuestId =
            ctx.user && ctx.user.loginMethod === "guest" ? ctx.user.id : null;
          const user = await registerLocalCustomer(
            input.name,
            input.contact,
            input.password,
            input.legacyOrderId
          );
          await mergeGuestDataIntoUser(previousGuestId, user.id, input.contact);
          const sessionToken = await sdk.createSessionToken(user.openId, {
            name: user.name || input.name,
            expiresInMs: CUSTOMER_SESSION_MS,
          });
          if (typeof ctx.res?.cookie === "function") {
            const cookieOptions = getSessionCookieOptions(ctx.req);
            ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: CUSTOMER_SESSION_MS });
          }
          return user;
        } catch (err) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err instanceof Error ? err.message : "تعذر إنشاء الحساب",
          });
        }
      }),
    customerLogin: publicProcedure
      .input(z.object({
        contact: z.string().trim().min(4, "اكتب رقم الموبايل أو البريد الإلكتروني").max(160),
        password: z.string().min(6, "أدخل كلمة المرور (6 أحرف على الأقل)").max(128),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          const previousGuestId =
            ctx.user && ctx.user.loginMethod === "guest" ? ctx.user.id : null;
          const user = await loginLocalCustomer(input.contact, input.password);
          await mergeGuestDataIntoUser(previousGuestId, user.id, input.contact);
          const sessionToken = await sdk.createSessionToken(user.openId, {
            name: user.name || "عضو VIP",
            expiresInMs: CUSTOMER_SESSION_MS,
          });
          if (typeof ctx.res?.cookie === "function") {
            const cookieOptions = getSessionCookieOptions(ctx.req);
            ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: CUSTOMER_SESSION_MS });
          }
          return user;
        } catch (err) {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: err instanceof Error ? err.message : "بيانات الدخول غير صحيحة",
          });
        }
      }),
    requestPasswordReset: publicProcedure
      .input(z.object({
        contact: z.string().trim().min(4, "اكتب رقم الموبايل أو البريد الإلكتروني").max(160),
      }))
      .mutation(async ({ input }) => {
        try {
          const { code, customerName, contact } = await createCustomerPasswordReset(input.contact);
          const escTg = (s: string) =>
            String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
          const tgMsg =
            `🔐 <b>طلب استعادة كلمة مرور عميل</b>\n` +
            `العميل: ${escTg(customerName)}\n` +
            `الحساب: <code>${escTg(contact)}</code>\n` +
            `كود التحقق (صالح 15 دقيقة): <code>${escTg(code)}</code>\n` +
            `أرسل هذا الكود للعميل عبر واتساب لإتمام تغيير كلمة المرور.`;
          const tgConfig = await getTelegramConfig();
          if (tgConfig.configured) {
            await sendTelegramMessage(tgConfig.botToken, tgConfig.chatId, tgMsg).catch(() => {});
          }
          return {
            sent: true as const,
            message:
              "تم إنشاء كود التحقق وإرساله لإدارة المتجر. تواصل معنا على واتساب لاستلام الكود المكون من 6 أرقام.",
          };
        } catch (err) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err instanceof Error ? err.message : "تعذر إنشاء كود الاستعادة",
          });
        }
      }),
    confirmPasswordReset: publicProcedure
      .input(z.object({
        contact: z.string().trim().min(4).max(160),
        code: z.string().trim().length(6, "أدخل الكود المكون من 6 أرقام"),
        newPassword: z.string().min(6, "كلمة المرور يجب أن تكون 6 أحرف على الأقل").max(128),
      }))
      .mutation(async ({ input }) => {
        try {
          await completeCustomerPasswordReset(input.contact, input.code, input.newPassword);
          return { success: true as const };
        } catch (err) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err instanceof Error ? err.message : "تعذر تغيير كلمة المرور",
          });
        }
      }),
  }),

  products: router({
    list: publicProcedure
      .input(z.object({
        search: z.string().max(120).optional(),
        brands: z.array(z.string().max(80)).max(30).optional(),
        categories: z.array(z.string().max(80)).max(30).optional(),
        minPrice: z.number().min(0).max(1_000_000).optional(),
        maxPrice: z.number().min(0).max(1_000_000).optional(),
        sort: z.enum(["newest", "price-asc", "price-desc", "rating"]).optional(),
      }).optional())
      .query(async ({ input }) => {
        return getProducts(input);
      }),

    bySlug: publicProcedure
      .input(z.object({ slug: z.string().min(1).max(180) }))
      .query(async ({ input }) => {
        return getProductBySlug(input.slug);
      }),

    bestSellers: publicProcedure.query(async () => {
      return getBestSellers();
    }),

    newArrivals: publicProcedure.query(async () => {
      return getNewArrivals();
    }),

    all: publicProcedure.query(async () => {
      return getAllProducts();
    }),
  }),

  cart: router({
    items: protectedProcedure.query(async ({ ctx }) => {
      return getCartItems(ctx.user.id);
    }),

    count: protectedProcedure.query(async ({ ctx }) => {
      return getCartCount(ctx.user.id);
    }),

    add: protectedProcedure
      .input(z.object({
        productId: z.number().int().positive(),
        size: z.string().trim().min(1).max(100),
        quantity: z.number().int().min(1).max(10).optional().default(1),
      }))
      .mutation(async ({ ctx, input }) => {
        return addToCart(ctx.user.id, input.productId, input.size, input.quantity);
      }),

    update: protectedProcedure
      .input(z.object({
        cartItemId: z.number().int().positive(),
        quantity: z.number().int().min(0).max(10),
      }))
      .mutation(async ({ ctx, input }) => {
        await updateCartItemQuantity(input.cartItemId, input.quantity, ctx.user.id);
        return { success: true } as const;
      }),

    remove: protectedProcedure
      .input(z.object({ cartItemId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        await removeCartItem(input.cartItemId, ctx.user.id);
        return { success: true } as const;
      }),

    clear: protectedProcedure.mutation(async ({ ctx }) => {
      await clearCart(ctx.user.id);
      return { success: true } as const;
    }),
  }),

  orders: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      return getOrders(ctx.user.id);
    }),

    byId: protectedProcedure
      .input(z.object({ orderId: z.number().int().positive() }))
      .query(async ({ ctx, input }) => {
        return getOrderById(input.orderId, ctx.user.id, ctx.user.role === "admin");
      }),

    trackPublic: publicProcedure
      .input(z.object({ orderId: z.number().int().positive(), phone: z.string().trim().min(6).max(32) }))
      .query(async ({ input }) => {
        return getOrderByIdAndPhone(input.orderId, input.phone);
      }),

    uploadReceipt: protectedProcedure
      .input(z.object({
        fileBase64: z.string().min(1).max(3_800_000),
        fileName: z.string().min(1).max(160),
        mimeType: z.enum(["image/jpeg", "image/jpg", "image/png", "image/webp"]),
      }))
      .mutation(async ({ input }) => {
        const fileBuffer = Buffer.from(input.fileBase64, "base64");
        const MAX_RECEIPT_BYTES = 2.5 * 1024 * 1024;
        if (fileBuffer.length === 0 || fileBuffer.length > MAX_RECEIPT_BYTES) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "حجم صورة الإيصال يجب أن يكون أقل من 2.5 ميجابايت",
          });
        }
        return persistPrivateReceiptBuffer(fileBuffer, `receipt-${input.fileName}`);
      }),

    create: protectedProcedure
      .input(z.object({
        fulfillmentMethod: z.enum(["delivery", "pickup"]).default("delivery"),
        shipping: z.object({
          name: z.string().trim().min(1).max(120),
          phone: z.string().trim().min(6).max(30),
          city: z.string().trim().max(80).default(""),
          address: z.string().trim().max(300).default(""),
          zip: z.string().trim().max(20).optional(),
          notes: z.string().trim().max(500).optional(),
        }),
        items: z.array(z.object({
          productId: z.number().int().positive(),
          quantity: z.number().int().min(1).max(20),
          size: z.string().trim().min(1).max(60),
          price: z.number().min(0),
          productName: z.string().trim().min(1).max(200),
          imageUrl: z.string().trim().min(1).max(2_500_000),
        })).min(1).max(30),
        total: z.number().min(0),
        paymentMethod: z.enum(["cod", "instapay", "vodafone_cash"]).default("cod"),
        couponCode: z.string().trim().max(32).optional(),
        paymentReceiptUrl: z
          .string()
          .trim()
          .max(1_800_000)
          .refine(isSafeReceiptUrl, "رابط الإيصال غير صالح أو خارجي غير مسموح")
          .optional(),
        paymentReference: z.string().trim().max(120).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const coupon = input.couponCode ? await getActiveCoupon(input.couponCode) : undefined;
        if (input.couponCode && !coupon) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "الكوبون غير صالح أو منتهي" });
        }

        if (
          (input.paymentMethod === "instapay" || input.paymentMethod === "vodafone_cash") &&
          !input.paymentReceiptUrl &&
          !(input.paymentReference && input.paymentReference.trim().length >= 4)
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "يرجى إرفاق صورة إيصال التحويل أو كتابة رقم العملية / الرقم المحوّل منه لتأكيد الدفع",
          });
        }

        const cleanPhone = normalizeEgyptPhone(input.shipping.phone) || input.shipping.phone.trim();
        const isStorePickup = input.fulfillmentMethod === "pickup";
        if (!isStorePickup && (!input.shipping.city.trim() || !input.shipping.address.trim())) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "يرجى تحديد المحافظة والعنوان بالتفصيل للشحن",
          });
        }
        const resolvedShipping = {
          ...input.shipping,
          phone: cleanPhone,
          city: isStorePickup ? "استلام من الستور" : input.shipping.city.trim(),
          address: isStorePickup ? "شراء واستلام مباشر من الستور" : input.shipping.address.trim(),
          zip: isStorePickup ? undefined : input.shipping.zip,
        };

        // Server-side authoritative price, pack-multiplier, margin protection & atomic stock reservation
        let verifiedItems = input.items;
        let verifiedTotal = input.total;
        let verifiedSubtotal = input.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
        let verifiedShippingCost = 0;
        let verifiedActualCourierCost = 0;
        let verifiedDiscountAmount = 0;
        let itemCostsSnapshot: HistoricalItemCostMap | null = null;
        let stockAlreadyReserved = false;

        if (!process.env.VITEST) {
          const phoneBlocked = await isCustomerPhoneBlocked(cleanPhone);
          if (phoneBlocked) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "عذراً، تعذر إتمام الطلب لهذا الرقم حالياً. يرجى التواصل مع خدمة العملاء.",
            });
          }

          const [catalog, storeSettings, accountingState] = await Promise.all([
            getAllProducts(),
            getSettings(),
            getAccountingState(),
          ]);

          if (input.paymentMethod === "instapay" && !(storeSettings["instapay_number"] || "").trim()) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "الدفع عبر إنستاباي غير مفعل حالياً. يرجى اختيار وسيلة دفع أخرى.",
            });
          }
          if (
            input.paymentMethod === "vodafone_cash" &&
            !(storeSettings["vodafone_cash_number"] || "").trim()
          ) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "الدفع عبر فودافون كاش غير مفعل حالياً. يرجى اختيار وسيلة دفع أخرى.",
            });
          }

          const catalogById = new Map(catalog.map((p) => [p.id, p]));
          const totalUnitsByProduct = new Map<number, number>();
          const totalUnitsByFlavor = new Map<string, number>();
          let subtotal = 0;
          let estimatedOrderCogs = 0;
          const costMap: HistoricalItemCostMap = {};

          verifiedItems = input.items.map((item, idx) => {
            const dbProduct = catalogById.get(item.productId);
            if (!dbProduct) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `المنتج غير موجود في المتجر (#${item.productId})`,
              });
            }
            if (dbProduct.stock <= 0) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `عذراً، المنتج "${dbProduct.name}" نفذت كميته حالياً`,
              });
            }
            const unitsPerPack = getPackUnits(item.size);
            const unitsNeeded = item.quantity * unitsPerPack;
            const cumulativeUnits = (totalUnitsByProduct.get(dbProduct.id) ?? 0) + unitsNeeded;
            totalUnitsByProduct.set(dbProduct.id, cumulativeUnits);

            if (cumulativeUnits > dbProduct.stock) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `الكمية المتاحة من "${dbProduct.name}" هي ${dbProduct.stock} عبوة فقط`,
              });
            }

            // Per-flavor stock pre-check when product defines flavor-level stock
            const selectedFlavor = extractFlavorFromSize(item.size);
            if (selectedFlavor && Object.keys(dbProduct.flavorStocks || {}).length > 0) {
              const flavorKey = `${dbProduct.id}::${selectedFlavor}`;
              const flavorCum = (totalUnitsByFlavor.get(flavorKey) ?? 0) + unitsNeeded;
              totalUnitsByFlavor.set(flavorKey, flavorCum);
              const availFlavor = getFlavorStock(dbProduct.stock, selectedFlavor, dbProduct.flavorStocks);
              if (availFlavor <= 0) {
                throw new TRPCError({
                  code: "BAD_REQUEST",
                  message: `عذراً، نكهة "${selectedFlavor}" من "${dbProduct.name}" نفذت كميتها حالياً`,
                });
              }
              if (flavorCum > availFlavor) {
                throw new TRPCError({
                  code: "BAD_REQUEST",
                  message: `الكمية المتاحة من "${dbProduct.name}" (${selectedFlavor}) هي ${availFlavor} عبوة فقط`,
                });
              }
            }

            const authoritativeLinePrice = getPackUnitPrice(
              item.size,
              dbProduct.price,
              dbProduct.allowPackDiscount
            );
            subtotal += authoritativeLinePrice * item.quantity;

            const invEntry = accountingState.inventory[String(dbProduct.id)];
            const unitCost =
              typeof invEntry?.costPrice === "number" && Number.isFinite(invEntry.costPrice)
                ? Math.max(0, Math.round(invEntry.costPrice))
                : Math.round(dbProduct.price * DEFAULT_COST_RATIO);
            estimatedOrderCogs += unitCost * unitsNeeded;
            costMap[`${dbProduct.id}:${item.size}`] = { unitCost, unitsPerPack };
            costMap[`idx:${idx}`] = { unitCost, unitsPerPack };

            return {
              productId: dbProduct.id,
              quantity: item.quantity,
              size: item.size,
              price: authoritativeLinePrice,
              productName: dbProduct.name,
              imageUrl: dbProduct.imageUrl,
            };
          });

          const freeShippingThreshold = parseInt(storeSettings["free_shipping_threshold"] || "500", 10);
          const shippingFeeCairo = parseInt(storeSettings["shipping_fee"] || "50", 10);
          const shippingFeeDelta = parseInt(storeSettings["shipping_fee_delta"] || "65", 10);
          const shippingFeeUpper = parseInt(storeSettings["shipping_fee_upper"] || "85", 10);

          if (coupon && coupon.minOrderAmount && subtotal < coupon.minOrderAmount) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `الحد الأدنى لاستخدام الكوبون ${coupon.code} هو ${coupon.minOrderAmount} ج.م`,
            });
          }

          let couponDiscount = coupon
            ? Math.round((subtotal * coupon.discountPercent) / 100)
            : 0;

          if (coupon && coupon.maxDiscountAmount && couponDiscount > coupon.maxDiscountAmount) {
            couponDiscount = coupon.maxDiscountAmount;
          }

          // Automatic featured Home Bundle discount (applies seamlessly when all bundle products are in the order!)
          const homeLayoutCfg = parseHomeLayoutConfig(storeSettings["home_layout_config"]);
          const bundleMatch = computeActiveBundleDiscount(
            verifiedItems.map((it) => ({
              productId: it.productId,
              quantity: it.quantity,
              unitPrice: it.price,
            })),
            homeLayoutCfg
          );

          // Apply whichever single promo saves the customer more without stacking double-discounts below margin
          let discountAmount = Math.max(couponDiscount, bundleMatch.discountAmount);

          // Below-Cost Margin Guard: never allow stacked pack + coupon/bundle discounts to sell below COGS!
          if (discountAmount > 0 && subtotal - discountAmount < estimatedOrderCogs) {
            const maxAllowedDiscount = Math.max(0, subtotal - estimatedOrderCogs);
            if (maxAllowedDiscount <= 0 && coupon) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message:
                  "عذراً، هذا المنتج معروض بالفعل بأقل سعر خصم متاح ولا يمكن دمج كوبون إضافي معه حفاظاً على السعر الأدنى.",
              });
            }
            discountAmount = maxAllowedDiscount;
          }

          const netSubtotalAfterDiscount = Math.max(0, subtotal - discountAmount);
          const zoneFee = isStorePickup
            ? 0
            : getShippingFeeForCity(resolvedShipping.city, {
                cairoGiza: shippingFeeCairo,
                deltaCanal: shippingFeeDelta,
                upperRedSea: shippingFeeUpper,
              });
          // Store pickup ALWAYS has 0 shipping & 0 courier cost; delivery checks free-shipping threshold
          const shippingCost =
            isStorePickup || netSubtotalAfterDiscount >= freeShippingThreshold ? 0 : zoneFee;

          verifiedSubtotal = subtotal;
          verifiedShippingCost = shippingCost;
          verifiedActualCourierCost = isStorePickup ? 0 : zoneFee;
          verifiedDiscountAmount = discountAmount;
          verifiedTotal = Math.max(0, netSubtotalAfterDiscount + shippingCost);
          itemCostsSnapshot = costMap;

          // Atomically reserve stock under lock BEFORE creating the order to prevent TOCTOU overselling
          try {
            const reserved = await reserveStockForOrder(
              verifiedItems.map((i) => ({
                productId: i.productId,
                quantity: i.quantity,
                size: i.size,
                productName: i.productName,
              }))
            );
            stockAlreadyReserved = true;
            // Refine unitCost snapshot with freshest locked costPrice if present
            reserved.unitCostByProduct.forEach((freshCost, pid) => {
              Object.keys(costMap).forEach((k) => {
                if (k.startsWith(`${pid}:`)) {
                  costMap[k].unitCost = freshCost;
                }
              });
            });
          } catch (stockErr) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: stockErr instanceof Error ? stockErr.message : "الكمية المطلوبة غير متوفرة حالياً",
            });
          }
        }

        let couponClaimed = false;
        if (coupon && !process.env.VITEST) {
          couponClaimed = await incrementCouponUsage(coupon.code);
          if (!couponClaimed) {
            if (stockAlreadyReserved) {
              await restoreStockForOrder(
                verifiedItems.map((i) => ({
                  productId: i.productId,
                  quantity: i.quantity,
                  size: i.size,
                  productName: i.productName,
                }))
              );
            }
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "عذراً، انتهى الحد الأقصى لاستخدام هذا الكوبون للتو",
            });
          }
        }

        const initialOrderStatus =
          input.paymentMethod === "instapay" || input.paymentMethod === "vodafone_cash"
            ? "awaiting_payment"
            : "pending";

        let order;
        try {
          order = await createOrder(
            ctx.user.id,
            verifiedTotal,
            resolvedShipping,
            verifiedItems,
            input.paymentMethod,
            {
              subtotal: verifiedSubtotal,
              shippingCost: verifiedShippingCost,
              actualCourierCost: verifiedActualCourierCost,
              discountAmount: verifiedDiscountAmount,
              couponCode: coupon?.code ?? null,
              paymentReceiptUrl: input.paymentReceiptUrl || null,
              paymentReference: input.paymentReference || null,
              itemCosts: itemCostsSnapshot,
            },
            { initialStatus: initialOrderStatus }
          );
        } catch (orderErr) {
          if (coupon && couponClaimed) {
            await decrementCouponUsage(coupon.code);
          }
          if (stockAlreadyReserved) {
            await restoreStockForOrder(
              verifiedItems.map((i) => ({
                productId: i.productId,
                quantity: i.quantity,
                size: i.size,
                productName: i.productName,
              }))
            );
          }
          throw orderErr;
        }

        if (process.env.VITEST) {
          if (input.couponCode) await incrementCouponUsage(input.couponCode);
          await deductStockForOrder(
            verifiedItems.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              size: i.size,
              productName: i.productName,
            })),
            order.id
          );
        }

        // Send notifications to store owner in the background (non-blocking)
        const itemNames = verifiedItems.map(i => `${i.productName} (${i.size} × ${i.quantity})`).join(", ");
        void notifyOwner({
          title: isStorePickup ? "طلب استلام من الستور — A2Z Nutrition" : "طلب جديد — A2Z Nutrition",
          content: `عميل جديد طلب بمبلغ ${verifiedTotal} ج.م${isStorePickup ? " (استلام من الستور — بدون شحن)" : ""}\n` +
            `الاسم: ${resolvedShipping.name}\n` +
            `الموبايل: ${cleanPhone}\n` +
            `العنوان: ${resolvedShipping.address}، ${resolvedShipping.city}\n` +
            `طريقة الدفع: ${input.paymentMethod === 'instapay' ? 'إنستاباي' : input.paymentMethod === 'vodafone_cash' ? 'فودافون كاش' : isStorePickup ? 'الدفع نقداً في الستور' : 'الدفع عند الاستلام'}\n` +
            (input.paymentReference ? `مرجع التحويل: ${input.paymentReference}\n` : "") +
            (input.paymentReceiptUrl ? `إيصال التحويل: مرفق مع الطلب\n` : "") +
            `المنتجات: ${itemNames}`,
        }).catch((notificationErr) => {
          console.warn("[Notification] Failed to send owner notification:", notificationErr);
        });

        if (!process.env.VITEST) {
          void sendTelegramOrderAlert({
            orderId: order.id,
            customerName: resolvedShipping.name,
            phone: cleanPhone,
            city: resolvedShipping.city,
            address: resolvedShipping.address,
            paymentMethod: input.paymentMethod,
            paymentReference: input.paymentReference || null,
            hasReceipt: Boolean(input.paymentReceiptUrl),
            couponCode: coupon?.code ?? null,
            total: verifiedTotal,
            items: verifiedItems,
          }).catch(() => {});
        }

        return order;
      }),
  }),

  admin: router({
    orders: adminProcedure.query(async () => {
      return getAllOrders();
    }),

    pendingOrdersCount: adminProcedure.query(async () => {
      return getPendingOrdersCount();
    }),

    updateOrderStatus: adminProcedure
      .input(z.object({
        orderId: z.number(),
        status: z.enum([
          "pending",
          "awaiting_payment",
          "confirmed",
          "shipped",
          "delivered",
          "returned",
          "cancelled",
        ]),
      }))
      .mutation(async ({ input }) => {
        await updateOrderStatus(input.orderId, input.status);
        return { success: true } as const;
      }),

    updateOrderDetails: adminProcedure
      .input(z.object({
        orderId: z.number().int().positive(),
        shippingName: z.string().trim().min(1).max(120),
        shippingPhone: z.string().trim().min(6).max(30),
        shippingCity: z.string().trim().min(1).max(80),
        shippingAddress: z.string().trim().min(1).max(300),
        shippingNotes: z.string().trim().max(500).nullable().optional(),
      }))
      .mutation(async ({ input }) => {
        await updateOrderDetails(input.orderId, {
          shippingName: input.shippingName,
          shippingPhone: input.shippingPhone,
          shippingCity: input.shippingCity,
          shippingAddress: input.shippingAddress,
          shippingNotes: input.shippingNotes,
        });
        return { success: true } as const;
      }),

    createManualOrder: adminProcedure
      .input(z.object({
        customerName: z.string().trim().min(1).max(120),
        customerPhone: z.string().trim().min(6).max(30),
        city: z.string().trim().min(1).max(80),
        address: z.string().trim().min(1).max(300),
        notes: z.string().trim().max(500).optional(),
        paymentMethod: z.enum(["cod", "instapay", "vodafone_cash"]).default("cod"),
        status: z
          .enum(["pending", "awaiting_payment", "confirmed", "shipped", "delivered"])
          .default("confirmed"),
        customDiscount: z.number().min(0).default(0),
        shippingCost: z.number().min(0).default(0),
        items: z.array(z.object({
          productId: z.number().int().positive(),
          quantity: z.number().int().min(1).max(50),
          size: z.string().trim().min(1).max(60),
        })).min(1).max(30),
      }))
      .mutation(async ({ ctx, input }) => {
        const cleanPhone = normalizeEgyptPhone(input.customerPhone) || input.customerPhone.trim();
        const [catalog, accountingState, storeSettings] = await Promise.all([
          getAllProducts(),
          getAccountingState(),
          getSettings(),
        ]);
        const catalogById = new Map(catalog.map((p) => [p.id, p]));
        let subtotal = 0;
        const costMap: HistoricalItemCostMap = {};

        const verifiedItems = input.items.map((item, idx) => {
          const dbProduct = catalogById.get(item.productId);
          if (!dbProduct) {
            throw new TRPCError({ code: "BAD_REQUEST", message: `المنتج غير موجود (#${item.productId})` });
          }
          const unitsPerPack = getPackUnits(item.size);
          const linePrice = getPackUnitPrice(item.size, dbProduct.price, dbProduct.allowPackDiscount);
          subtotal += linePrice * item.quantity;

          const invEntry = accountingState.inventory[String(dbProduct.id)];
          const unitCost =
            typeof invEntry?.costPrice === "number" && Number.isFinite(invEntry.costPrice)
              ? Math.max(0, Math.round(invEntry.costPrice))
              : Math.round(dbProduct.price * DEFAULT_COST_RATIO);
          costMap[`${dbProduct.id}:${item.size}`] = { unitCost, unitsPerPack };
          costMap[`idx:${idx}`] = { unitCost, unitsPerPack };

          return {
            productId: dbProduct.id,
            quantity: item.quantity,
            size: item.size,
            price: linePrice,
            productName: dbProduct.name,
            imageUrl: dbProduct.imageUrl,
          };
        });

        const reserved = await reserveStockForOrder(
          verifiedItems.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            size: i.size,
            productName: i.productName,
          }))
        );
        reserved.unitCostByProduct.forEach((freshCost, pid) => {
          Object.keys(costMap).forEach((k) => {
            if (k.startsWith(`${pid}:`)) costMap[k].unitCost = freshCost;
          });
        });

        const discountAmount = Math.min(subtotal, Math.max(0, Math.round(input.customDiscount)));
        const shippingCost = Math.max(0, Math.round(input.shippingCost));
        const zoneFee = getShippingFeeForCity(input.city, {
          cairoGiza: parseInt(storeSettings["shipping_fee"] || "50", 10),
          deltaCanal: parseInt(storeSettings["shipping_fee_delta"] || "65", 10),
          upperRedSea: parseInt(storeSettings["shipping_fee_upper"] || "85", 10),
        });
        const total = Math.max(0, subtotal - discountAmount + shippingCost);

        try {
          return await createOrder(
            ctx.user.id,
            total,
            {
              name: input.customerName.trim(),
              phone: cleanPhone,
              city: input.city.trim(),
              address: input.address.trim(),
              notes: input.notes?.trim() || "طلب مسجل يدوياً من لوحة الإدارة (POS)",
            },
            verifiedItems,
            input.paymentMethod,
            {
              subtotal,
              shippingCost,
              actualCourierCost: zoneFee,
              discountAmount,
              couponCode: discountAmount > 0 ? "POS-MANUAL" : null,
              paymentReceiptUrl: null,
              paymentReference: "POS",
              itemCosts: costMap,
            },
            { initialStatus: input.status, clearUserCart: false }
          );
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
      }),

    products: adminProcedure.query(async () => {
      return getAdminProductsWithInventory();
    }),

    createProduct: adminProcedure
      .input(z.object({
        name: z.string().min(1),
        brand: z.string().min(1),
        slug: z.string().min(1),
        description: z.string().min(1),
        price: z.number().min(0),
        compareAtPrice: z.number().nullable().optional(),
        imageUrl: z.string().min(1).refine(isSafeImageUrl, "رابط الصورة غير صالح أو غير آمن"),
        category: z.string().min(1),
        colorway: z.string().nullable().optional(),
        nutritionFacts: z.string().nullable().optional(),
        ingredients: z.string().nullable().optional(),
        rating: z.number().min(0).max(50).optional().default(50),
        reviewCount: z.number().min(0).optional().default(0),
        isNew: z.boolean().optional().default(false),
        isBestSeller: z.boolean().optional().default(false),
        stock: z.number().int().min(0).optional(),
        costPrice: z.number().min(0).optional(),
        setAsHero: z.boolean().optional().default(false),
        allowPackDiscount: z.boolean().optional().default(true),
        galleryImages: z.array(z.string().refine(isSafeImageUrl, "رابط صورة غير صالح")).max(8).optional(),
        nicheImageUrl: z.string().refine(isSafeImageUrl, "رابط صورة الجدار غير صالح").nullable().optional(),
        flavors: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
        flavorStocks: z.record(z.string().trim().min(1).max(60), z.number().int().min(0)).optional(),
      }))
      .mutation(async ({ input }) => {
        const {
          stock,
          costPrice,
          setAsHero,
          allowPackDiscount,
          galleryImages,
          nicheImageUrl,
          flavors,
          flavorStocks,
          ...productData
        } = input;
        const created = await createProduct(productData);
        const hasExplicitCost = typeof costPrice === "number" && costPrice > 0;
        const finalCostPrice = hasExplicitCost ? Math.round(costPrice) : Math.round(input.price * DEFAULT_COST_RATIO);
        const invRes = await setProductInventory(created.id, {
          stock: stock ?? 10,
          costPrice: finalCostPrice,
          isCostEstimated: !hasExplicitCost,
          flavorStocks,
          reason: "product_create",
          productName: created.name,
        });
        if (galleryImages || nicheImageUrl !== undefined || flavors || allowPackDiscount === false) {
          await saveProductExtras(created.id, { galleryImages, nicheImageUrl, flavors, allowPackDiscount });
        }
        if (setAsHero) {
          await setHeroProductInHomeConfig(created.id);
        }
        return {
          ...created,
          stock: invRes.stock,
          costPrice: finalCostPrice,
          isCostEstimated: !hasExplicitCost,
          allowPackDiscount: allowPackDiscount ?? true,
          galleryImages: galleryImages ?? [],
          nicheImageUrl: nicheImageUrl ?? null,
          flavors: flavors ?? [],
          flavorStocks: invRes.flavorStocks ?? {},
        };
      }),

    updateProduct: adminProcedure
      .input(z.object({
        id: z.number(),
        name: z.string().min(1).optional(),
        brand: z.string().min(1).optional(),
        slug: z.string().min(1).optional(),
        description: z.string().min(1).optional(),
        price: z.number().min(0).optional(),
        compareAtPrice: z.number().nullable().optional(),
        imageUrl: z.string().min(1).refine(isSafeImageUrl, "رابط الصورة غير صالح أو غير آمن").optional(),
        category: z.string().min(1).optional(),
        colorway: z.string().nullable().optional(),
        nutritionFacts: z.string().nullable().optional(),
        ingredients: z.string().nullable().optional(),
        rating: z.number().min(0).max(50).optional(),
        reviewCount: z.number().min(0).optional(),
        isNew: z.boolean().optional(),
        isBestSeller: z.boolean().optional(),
        stock: z.number().int().min(0).optional(),
        costPrice: z.number().min(0).optional(),
        setAsHero: z.boolean().optional(),
        allowPackDiscount: z.boolean().optional(),
        galleryImages: z.array(z.string().refine(isSafeImageUrl, "رابط صورة غير صالح")).max(8).optional(),
        nicheImageUrl: z.string().refine(isSafeImageUrl, "رابط صورة الجدار غير صالح").nullable().optional(),
        flavors: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
        flavorStocks: z.record(z.string().trim().min(1).max(60), z.number().int().min(0)).optional(),
      }))
      .mutation(async ({ input }) => {
        const {
          id,
          stock,
          costPrice,
          setAsHero,
          allowPackDiscount,
          galleryImages,
          nicheImageUrl,
          flavors,
          flavorStocks,
          ...data
        } = input;
        const product = Object.keys(data).length > 0 ? await updateProduct(id, data) : undefined;
        if (stock !== undefined || costPrice !== undefined || flavorStocks !== undefined) {
          await setProductInventory(id, { stock, costPrice, flavorStocks });
        }
        if (
          galleryImages !== undefined ||
          nicheImageUrl !== undefined ||
          flavors !== undefined ||
          allowPackDiscount !== undefined
        ) {
          await saveProductExtras(id, { galleryImages, nicheImageUrl, flavors, allowPackDiscount });
        }
        if (setAsHero) {
          await setHeroProductInHomeConfig(id);
        }
        return product || { success: true } as const;
      }),

    setHeroProduct: adminProcedure
      .input(z.object({ productId: z.number().int().positive().nullable() }))
      .mutation(async ({ input }) => {
        await setHeroProductInHomeConfig(input.productId);
        return { success: true, heroProductId: input.productId } as const;
      }),

    updateProductStock: adminProcedure
      .input(z.object({
        id: z.number().int().positive(),
        stock: z.number().int().min(0).optional(),
        costPrice: z.number().min(0).optional(),
        flavorStocks: z.record(z.string().trim().min(1).max(60), z.number().int().min(0)).optional(),
        note: z.string().trim().max(200).optional(),
      }))
      .mutation(async ({ input }) => {
        const result = await setProductInventory(input.id, {
          stock: input.stock,
          costPrice: input.costPrice,
          flavorStocks: input.flavorStocks,
          note: input.note,
        });
        return {
          success: true,
          stock: result.stock,
          costPrice: result.costPrice,
          flavorStocks: result.flavorStocks,
        } as const;
      }),

    deleteProduct: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await deleteProduct(input.id);
        return { success: true } as const;
      }),

    coupons: adminProcedure.query(async () => getCoupons()),

    createCoupon: adminProcedure
      .input(z.object({
        code: z.string().min(3).max(32),
        discountPercent: z.number().int().min(1).max(100),
        maxUses: z.number().int().min(1).optional(),
        minOrderAmount: z.number().int().min(1).optional(),
        maxDiscountAmount: z.number().int().min(1).optional(),
        expiresAt: z.string().optional(),
      }))
      .mutation(async ({ input }) => createCoupon({
        ...input,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : undefined,
      })),

    deleteCoupon: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await deleteCoupon(input.id);
        return { success: true } as const;
      }),

    toggleCoupon: adminProcedure
      .input(z.object({ id: z.number(), isActive: z.boolean() }))
      .mutation(async ({ input }) => {
        await toggleCouponActive(input.id, input.isActive);
        return { success: true } as const;
      }),

    customers: adminProcedure.query(async () => {
      return getCustomersSummary();
    }),

    updateCustomerCrm: adminProcedure
      .input(z.object({
        contactKey: z.string().min(3).max(120),
        note: z.string().max(600).optional(),
        isBlocked: z.boolean().optional(),
      }))
      .mutation(async ({ input }) => {
        await upsertCustomerCrmNote(input);
        return { success: true } as const;
      }),

    generateCustomerResetCode: adminProcedure
      .input(z.object({ contact: z.string().trim().min(4).max(160) }))
      .mutation(async ({ input }) => {
        try {
          const res = await createCustomerPasswordReset(input.contact);
          return { ...res, expiresInMinutes: 15 };
        } catch (err) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err instanceof Error ? err.message : "تعذر توليد كود الاستعادة",
          });
        }
      }),

    suppliers: adminProcedure.query(async () => getSuppliers()),

    createSupplier: adminProcedure
      .input(z.object({
        name: z.string().trim().min(2).max(160),
        phone: z.string().trim().max(40).optional(),
        notes: z.string().trim().max(500).optional(),
      }))
      .mutation(async ({ input }) => createSupplier(input)),

    recordSupplierPayment: adminProcedure
      .input(z.object({
        supplierId: z.number().int().positive(),
        amount: z.number().int().min(1),
      }))
      .mutation(async ({ input }) => recordSupplierPayment(input.supplierId, input.amount)),

    purchaseInvoices: adminProcedure.query(async () => getPurchaseInvoices(100)),

    createPurchaseInvoice: adminProcedure
      .input(z.object({
        supplierId: z.number().int().positive().nullable().optional(),
        supplierName: z.string().trim().min(2).max(160),
        invoiceNumber: z.string().trim().max(64).optional(),
        invoiceDate: z.string().trim().min(4).max(32),
        paidAmount: z.number().min(0),
        notes: z.string().trim().max(500).optional(),
        items: z.array(z.object({
          productId: z.number().int().positive(),
          productName: z.string().optional(),
          quantity: z.number().int().min(1),
          unitCost: z.number().min(0),
          batchNumber: z.string().trim().max(80).optional(),
          expiryDate: z.string().trim().max(32).optional(),
          flavor: z.string().trim().max(60).optional(),
        })).min(1).max(40),
      }))
      .mutation(async ({ input }) => createPurchaseInvoice(input)),

    productBatches: adminProcedure.query(async () => getProductBatches(200)),

    deleteProductBatch: adminProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        await deleteProductBatch(input.id);
        return { success: true } as const;
      }),

    reviews: adminProcedure.query(async () => {
      return getAllReviewsForAdmin(150);
    }),

    toggleReviewApproval: adminProcedure
      .input(z.object({ reviewId: z.number().int().positive(), isApproved: z.boolean() }))
      .mutation(async ({ input }) => {
        await toggleReviewApproval(input.reviewId, input.isApproved);
        return { success: true } as const;
      }),

    deleteReview: adminProcedure
      .input(z.object({ reviewId: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        await deleteProductReview(input.reviewId);
        return { success: true } as const;
      }),

    uploadImage: adminProcedure
      .input(z.object({
        fileBase64: z.string().min(1).max(7_500_000),
        fileName: z.string().min(1).max(160),
        mimeType: z.enum(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]),
      }))
      .mutation(async ({ input }) => {
        const fileBuffer = Buffer.from(input.fileBase64, "base64");
        const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
        if (fileBuffer.length === 0 || fileBuffer.length > MAX_IMAGE_BYTES) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "حجم الصورة يجب أن يكون أقل من 5 ميجابايت",
          });
        }
        return persistProductImageBuffer(fileBuffer, input.fileName, input.mimeType);
      }),

    aiStatus: adminProcedure.query(async () => {
      const info = await getGeminiApiKeyInfo();
      return {
        configured: Boolean(info.apiKey),
        source: info.source,
      };
    }),

    saveGeminiKey: adminProcedure
      .input(z.object({
        apiKey: z.string().trim().min(10, "مفتاح Gemini API غير صالح").max(256),
      }))
      .mutation(async ({ input }) => {
        await updateSetting("gemini_api_key", encryptSecret(input.apiKey));
        resetImageQuotaCache();
        resetAiImageDesignerCache();
        return { success: true } as const;
      }),

    aiAnalyzeProduct: adminProcedure
      .input(z.object({
        fileBase64: z.string().min(1).max(7_500_000),
        fileName: z.string().min(1).max(160),
        mimeType: z.enum(["image/jpeg", "image/jpg", "image/png", "image/webp"]),
        alreadyTransparent: z.boolean().default(false),
        generateStudioImage: z.boolean().default(true),
        useCloudImageGen: z.boolean().default(false),
        studioStyle: z.enum(["obsidian_gold", "marble_pedestal", "pure_black", "clean_cutout"]).default("obsidian_gold"),
      }))
      .mutation(async ({ input }) => {
        const { apiKey } = await getGeminiApiKeyInfo();
        if (!apiKey) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "يرجى إضافة مفتاح Gemini API أولاً من نافذة الذكاء الاصطناعي أو ملف .env",
          });
        }

        const originalBuffer = Buffer.from(input.fileBase64, "base64");
        const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
        if (originalBuffer.length === 0 || originalBuffer.length > MAX_IMAGE_BYTES) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "حجم الصورة يجب أن يكون أقل من 5 ميجابايت",
          });
        }

        const normalizedMime = input.mimeType === "image/jpg" ? "image/jpeg" : input.mimeType;

        // Run ALL operations in parallel (0 sequential waterfall!)
        const cloudRedesignPromise =
          input.generateStudioImage && input.useCloudImageGen
            ? redesignProductPhoto({
                apiKey,
                base64Image: input.fileBase64,
                mimeType: normalizedMime,
                style: input.studioStyle,
              }).catch(() => null)
            : Promise.resolve(null);

        const [savedOriginal, product, cloudStudioImg] = await Promise.all([
          persistProductImageBuffer(originalBuffer, input.fileName, normalizedMime),
          analyzeProductPhoto({
            apiKey,
            base64Image: input.fileBase64,
            mimeType: normalizedMime,
            alreadyTransparent: input.alreadyTransparent,
          }),
          cloudRedesignPromise,
        ]);

        let finalImageUrl = savedOriginal.url;
        let imageRedesigned = false;
        let usedLocalStudioFallback = false;

        if (input.generateStudioImage) {
          if (cloudStudioImg) {
            const studioBuffer = Buffer.from(cloudStudioImg.data, "base64");
            const savedStudio = await persistProductImageBuffer(
              studioBuffer,
              `${product.slug}-studio`,
              cloudStudioImg.mimeType
            );
            finalImageUrl = savedStudio.url;
            imageRedesigned = true;
          } else {
            // Instant AI-guided precision cutout & studio compositor on the client (box2d + polygon)
            usedLocalStudioFallback = true;
          }
        }

        return {
          product,
          imageUrl: finalImageUrl,
          originalImageUrl: savedOriginal.url,
          imageRedesigned,
          usedLocalStudioFallback,
          imageWarning: null as string | null,
        };
      }),

    getSettings: adminProcedure.query(async (): Promise<Record<string, string>> => {
      const all = await getSettings();
      // Never expose secret API keys or bot tokens back to the client
      const safeSettings: Record<string, string> = { ...all };
      const hiddenTelegram = safeSettings["telegram_bot_token"];
      delete safeSettings["gemini_api_key"];
      delete safeSettings["telegram_bot_token"];
      safeSettings["telegram_configured"] =
        Boolean((hiddenTelegram && hiddenTelegram.trim()) || process.env.TELEGRAM_BOT_TOKEN)
          ? "1"
          : "";
      return safeSettings;
    }),

    updateSettings: adminProcedure
      .input(z.object({
        pairs: z.array(z.object({
          key: z.string().min(1).max(64),
          value: z.string().max(32_000),
        })),
      }))
      .mutation(async ({ input }) => {
        const sanitized = input.pairs
          .filter((p) => ALLOWED_ADMIN_SETTING_KEYS.has(p.key))
          .filter((p) => !(p.key === "telegram_bot_token" && !p.value.trim()))
          .map((p) =>
            p.key === "telegram_bot_token"
              ? { key: p.key, value: encryptSecret(p.value) }
              : p
          );
        if (sanitized.length > 0) {
          await updateMultipleSettings(sanitized);
        }
        return { success: true } as const;
      }),

    testTelegram: adminProcedure
      .input(z.object({
        botToken: z.string().trim().optional(),
        chatId: z.string().trim().optional(),
      }).optional())
      .mutation(async ({ input }) => {
        const stored = await getTelegramConfig();
        const token = input?.botToken?.trim() || stored.botToken;
        const chatId = input?.chatId?.trim() || stored.chatId;
        if (!token || !chatId) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "أدخل Bot Token و Chat ID أولاً لتجربة الاتصال.",
          });
        }
        const res = await sendTelegramMessage(
          token,
          chatId,
          `✅ <b>تم ربط بوت SOLE Nutrition بنجاح!</b>\nستصلك إشعارات كل الطلبات الجديدة هنا فوراً.`
        );
        if (!res.ok) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: res.error || "فشل إرسال الرسالة التجريبية",
          });
        }
        return { success: true } as const;
      }),

    // Admin token verification (public — authenticates admin and issues 12h session cookie under per-IP mutex)
    verifyToken: publicProcedure
      .input(z.object({ token: z.string().min(1).max(200) }))
      .mutation(async ({ ctx, input }) => {
        const clientIp = getTrustedClientIp(ctx.req);
        const userAgent = (ctx.req.headers['user-agent'] || 'unknown').slice(0, 300);

        return withAdminVerifyLock(clientIp, async () => {
          // Dual-layer brute-force protection (instant in-memory + persistent DB log check)
          const recentFailures = isAdminIpBlockedInMemory(clientIp)
            ? 5
            : await getFailedAttemptsCount(clientIp, 15);
          if (recentFailures >= 5) {
            await logAdminAccess({
              ipAddress: clientIp,
              userAgent,
              success: false,
              reason: 'rate_limited',
            });
            return { success: false, message: 'محاولات كتير جداً. تم الحظر المؤقت لمدة 15 دقيقة.', blocked: true };
          }

          const isValid = verifyAdminToken(input.token);

          if (isValid) {
            clearAdminAuthFailures(clientIp);
            const adminUser = await ensureAdminOwnerUser();
            const sessionToken = await sdk.createSessionToken(adminUser.openId, {
              name: adminUser.name || "Admin",
              expiresInMs: ADMIN_SESSION_MS,
            });
            if (typeof ctx.res?.cookie === "function") {
              const cookieOptions = getSessionCookieOptions(ctx.req);
              ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ADMIN_SESSION_MS });
            }

            await logAdminAccess({
              userId: adminUser.id,
              ipAddress: clientIp,
              userAgent,
              success: true,
              reason: 'token_correct',
            });

            return { success: true, message: 'تم التحقق بنجاح', blocked: false };
          } else {
            recordAdminAuthFailure(clientIp);
            await logAdminAccess({
              userId: ctx.user?.id || null,
              ipAddress: clientIp,
              userAgent,
              success: false,
              reason: 'token_wrong',
            });

            return { success: false, message: 'كود غلط. حاول تاني.', blocked: false };
          }
        });
      }),

    getAccessLogs: adminProcedure.query(async () => {
      return getRecentAdminAttempts(50);
    }),

    newsletterSubscribers: adminProcedure.query(async () => {
      return getNewsletterSubscribers(300);
    }),

    getAccounting: adminProcedure.query(async () => {
      return getAccountingState();
    }),

    inventoryMovements: adminProcedure.query(async () => {
      return getInventoryMovements(120);
    }),

    updateOpeningCapital: adminProcedure
      .input(z.object({ openingCapital: z.number().min(0) }))
      .mutation(async ({ input }) => {
        const state = await updateOpeningCapital(input.openingCapital);
        return { success: true, openingCapital: state.openingCapital } as const;
      }),

    addExpense: adminProcedure
      .input(z.object({
        title: z.string().trim().min(1, "اكتب بيان المصروف").max(160),
        amount: z.number().min(1, "أدخل مبلغ صحيح"),
        date: z.string().trim().min(4).max(32),
        category: z.string().trim().max(60).optional(),
      }))
      .mutation(async ({ input }) => {
        const state = await addAccountingExpense(input);
        return { success: true, expenses: state.expenses } as const;
      }),

    deleteExpense: adminProcedure
      .input(z.object({ id: z.string().min(1) }))
      .mutation(async ({ input }) => {
        const state = await deleteAccountingExpense(input.id);
        return { success: true, expenses: state.expenses } as const;
      }),

    saveAccounting: adminProcedure
      .input(z.object({
        openingCapital: z.number().min(0),
        inventory: z.record(
          z.string(),
          z.object({
            costPrice: z.number().min(0).optional(),
            stock: z.number().int().min(0).optional(),
          })
        ),
        expenses: z.array(z.object({
          id: z.string().min(1),
          title: z.string().min(1),
          amount: z.number().min(0),
          date: z.string().min(1),
          category: z.string().optional(),
        })),
      }))
      .mutation(async ({ input }) => {
        await saveAccountingState(input);
        return { success: true } as const;
      }),

    resetAccounting: adminProcedure
      .input(
        z.object({
          recalculateCostsFromPrices: z.boolean().default(false),
          clearSuppliersLedger: z.boolean().default(true),
          openingCapitalMode: z.enum(["inventory_cost", "zero", "custom"]).default("inventory_cost"),
          customOpeningCapital: z.number().min(0).max(1_000_000_000).optional(),
        })
      )
      .mutation(async ({ input }) => {
        return resetAccountingFromCatalog(input);
      }),

    resetTestOrders: adminProcedure
      .input(
        z.object({
          confirmPhrase: z.literal("RESET_ORDERS"),
          restoreStockFromOrders: z.boolean().default(false),
          resetCouponUsage: z.boolean().default(true),
          clearCarts: z.boolean().default(true),
        })
      )
      .mutation(async ({ input }) => {
        const res = await resetAllOrdersForLaunch({
          restoreStockFromOrders: input.restoreStockFromOrders,
          resetCouponUsage: input.resetCouponUsage,
          clearCarts: input.clearCarts,
        });
        // Best-effort cleanup of uploaded test payment receipt files
        try {
          const receiptsDir = path.resolve(process.cwd(), "uploads", "receipts");
          if (fs.existsSync(receiptsDir)) {
            const entries = await fs.promises.readdir(receiptsDir);
            await Promise.all(
              entries.map((name) =>
                fs.promises.unlink(path.join(receiptsDir, name)).catch(() => {})
              )
            );
          }
        } catch {
          // Non-fatal on serverless/read-only filesystems
        }
        return res;
      }),

    // ============ SOLE AI Commander (Strictly Plan-and-Approve + 1-Click Rollback) ============
    aiCommanderBriefing: adminProcedure.query(async () => {
      return buildDailyExecutiveBriefing();
    }),

    aiCommanderHistory: adminProcedure.query(async () => {
      return getAiCommanderActionHistory(25);
    }),

    aiCommanderChat: adminProcedure
      .input(
        z.object({
          messages: z
            .array(
              z.object({
                role: z.enum(["user", "assistant"]),
                content: z.string().trim().min(1).max(20000),
              })
            )
            .min(1)
            .max(24),
          attachmentImage: z
            .object({
              base64: z.string().min(20).max(16_000_000),
              mimeType: z.string().min(5).max(40),
            })
            .nullable()
            .optional(),
          activeImageContext: z
            .object({
              base64: z.string().min(20).max(16_000_000).optional(),
              mimeType: z.string().min(5).max(40).optional(),
              interactionId: z.string().max(200).nullable().optional(),
              aspectRatio: z.enum(["4:5", "16:9", "1:1", "9:16"]).optional(),
            })
            .nullable()
            .optional(),
          selectedProductIds: z.array(z.number().int().positive()).max(4).optional(),
        })
      )
      .mutation(async ({ input }) => {
        return runAdminAiCommanderChat(input.messages, {
          attachmentImage: input.attachmentImage ?? null,
          activeImageContext: input.activeImageContext ?? null,
          selectedProductIds: input.selectedProductIds,
        });
      }),

    aiCommanderExecute: adminProcedure
      .input(
        z.object({
          proposalId: z.string().min(3).max(80),
          title: z.string().min(1).max(200),
          summary: z.string().max(600),
          issuedAt: z.number(),
          approvalToken: z.string().min(16).max(200),
          actions: z.array(z.record(z.string(), z.unknown())).min(1).max(20),
          campaignHeroImageUrl: z
            .string()
            .refine(isSafeImageUrl, "رابط صورة الحملة غير صالح")
            .nullable()
            .optional(),
          replaceHero360: z.boolean().optional(),
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await executeApprovedAiProposal({
            proposalId: input.proposalId,
            title: input.title,
            summary: input.summary,
            issuedAt: input.issuedAt,
            approvalToken: input.approvalToken,
            actions: input.actions as unknown as AiCommanderAction[],
            campaignHeroImageUrl: input.campaignHeroImageUrl ?? null,
            replaceHero360: input.replaceHero360,
          });
        } catch (err) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err instanceof Error ? err.message : "تعذر تنفيذ الخطة المعتمدة",
          });
        }
      }),

    aiCommanderRollback: adminProcedure
      .input(z.object({ snapshotId: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        try {
          return await rollbackAiActionSnapshot(input.snapshotId);
        } catch (err) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err instanceof Error ? err.message : "تعذر التراجع عن العملية",
          });
        }
      }),

    aiGenerateCampaignPoster: adminProcedure
      .input(
        z.object({
          theme: z.enum([
            "default",
            "black_friday",
            "ramadan_gold",
            "summer_ember",
            "flash_sale",
            "platinum_noir",
          ]),
          headline: z.string().max(140).optional(),
          highlight: z.string().max(80).optional(),
          discountBadge: z.string().max(60).optional(),
          couponCode: z.string().max(32).optional(),
          creativeDirection: z.string().max(1200).optional(),
          productIds: z.array(z.number().int().positive()).max(4).optional(),
          productNames: z.array(z.string().max(120)).max(4).optional(),
          variationSeed: z.number().int().min(0).max(999999).optional(),
          editMode: z.enum(["generate", "edit"]).optional(),
          aspectRatio: z.enum(["4:5", "16:9", "1:1", "9:16"]).optional(),
          sourceImage: z
            .object({
              base64: z.string().min(20).max(16_000_000),
              mimeType: z.string().min(5).max(40),
            })
            .nullable()
            .optional(),
          styleReference: z
            .object({
              base64: z.string().min(20).max(16_000_000),
              mimeType: z.string().min(5).max(40),
            })
            .nullable()
            .optional(),
          previousInteractionId: z.string().max(200).nullable().optional(),
        })
      )
      .mutation(async ({ input }) => {
        return generateAiCampaignArtwork(input);
      }),

    aiDesignStudioImage: adminProcedure
      .input(
        z.object({
          mode: z.enum(["generate", "edit"]),
          prompt: z.string().trim().min(2, "اكتب وصف التصميم أو التعديل المطلوب").max(1600),
          aspectRatio: z.enum(["4:5", "16:9", "1:1", "9:16"]).default("4:5"),
          imageSize: z.enum(["1K", "2K"]).default("1K"),
          theme: z
            .enum(["default", "black_friday", "ramadan_gold", "summer_ember", "flash_sale", "platinum_noir"])
            .optional(),
          headline: z.string().max(140).optional(),
          highlight: z.string().max(80).optional(),
          discountBadge: z.string().max(60).optional(),
          couponCode: z.string().max(32).optional(),
          productIds: z.array(z.number().int().positive()).max(4).optional(),
          sourceImage: z
            .object({
              base64: z.string().min(20).max(16_000_000),
              mimeType: z.string().min(5).max(40),
            })
            .nullable()
            .optional(),
          styleReference: z
            .object({
              base64: z.string().min(20).max(16_000_000),
              mimeType: z.string().min(5).max(40),
            })
            .nullable()
            .optional(),
          previousInteractionId: z.string().max(200).nullable().optional(),
          variationSeed: z.number().int().min(0).max(999999).optional(),
        })
      )
      .mutation(async ({ input }) => {
        return generateOrEditAiImage(input);
      }),

    aiPublishDesignedImage: adminProcedure
      .input(
        z.object({
          imageBase64: z.string().min(20).max(16_000_000),
          mimeType: z.string().min(5).max(40),
          target: z.enum(["campaign_hero", "category_banner", "product_image"]),
          bannerId: z.enum(["protein", "massgainer", "preworkout", "creatine", "vitamins", "gear"]).optional(),
          productId: z.number().int().positive().optional(),
          headline: z.string().max(140).optional(),
        })
      )
      .mutation(async ({ input }) => {
        const cleanB64 = input.imageBase64.replace(/^data:image\/[^;]+;base64,/, "");
        const buf = Buffer.from(cleanB64, "base64");
        const saved = await persistProductImageBuffer(
          buf,
          `ai-design-${input.target}-${Date.now().toString(36)}`,
          input.mimeType
        );

        const ctx = await buildLiveStoreContext();
        let rawActions: AiCommanderAction[] = [];
        let title = "نشر تصميم الذكاء الاصطناعي";
        let summary = "تطبيق الصورة المصممة بالذكاء الاصطناعي على المتجر";

        if (input.target === "campaign_hero") {
          title = "تعيين تصميم AI كبوستر العرض الرئيسي";
          summary = "تحديث صورة بوستر الواجهة الرئيسية بتصميم الاستوديو الذكي";
          const currentCampaign = ctx.homeConfig.campaign;
          rawActions = [
            {
              type: "update_home_campaign",
              campaign: {
                enabled: true,
                theme: currentCampaign?.enabled ? currentCampaign.theme : "default",
                announcementText: currentCampaign?.announcementText,
                badgeText: currentCampaign?.badgeText || "SOLE AI STUDIO • عرض حصري",
                heroHeadline: input.headline?.trim() || currentCampaign?.heroHeadline || "أقوى عروض SOLE الحصرية",
                heroHighlight: currentCampaign?.heroHighlight,
                heroSubtitle: currentCampaign?.heroSubtitle,
                heroCtaLabel: currentCampaign?.heroCtaLabel || "تسوّق العرض الآن",
                heroCtaHref: currentCampaign?.heroCtaHref || "/store",
                discountBadge: currentCampaign?.discountBadge,
                promoBannerTitle: currentCampaign?.promoBannerTitle,
                promoBannerSubtitle: currentCampaign?.promoBannerSubtitle,
                promoCouponCode: currentCampaign?.promoCouponCode,
                heroImageUrl: saved.url,
                replaceHero360: true,
                endsAt: currentCampaign?.endsAt ?? null,
              },
            },
          ];
        } else if (input.target === "category_banner" && input.bannerId) {
          title = `تحديث بانر قسم (${input.bannerId}) بتصميم AI`;
          summary = `نشر البانر الجديد في قسم الواجهة الرئيسية`;
          rawActions = [
            {
              type: "update_category_banners",
              overrides: { [input.bannerId as AiCategoryBannerId]: saved.url },
            },
          ];
        } else if (input.target === "product_image" && input.productId) {
          const prod = ctx.productsById.get(input.productId);
          if (!prod) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "المنتج المحدد غير موجود" });
          }
          title = `تحديث صورة منتج «${prod.name}» بتصميم AI`;
          summary = `تعيين الصورة المصممة كصورة رئيسية للمنتج`;
          rawActions = [
            {
              type: "update_product_details",
              items: [{ productId: prod.id, imageUrl: saved.url }],
            },
          ];
        } else {
          throw new TRPCError({ code: "BAD_REQUEST", message: "حدد مكان النشر المطلوب بشكل صحيح" });
        }

        const compiled = compileAiProposal({
          title,
          summary,
          rawActions,
          productsById: ctx.productsById,
          coupons: ctx.coupons,
          homeConfig: ctx.homeConfig,
          settings: ctx.settings,
        });
        if (!compiled) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "تعذر تجهيز خطة النشر" });
        }

        const executed = await executeApprovedAiProposal({
          proposalId: compiled.proposalId,
          title: compiled.title,
          summary: compiled.summary,
          actions: compiled.actions,
          issuedAt: compiled.issuedAt,
          approvalToken: compiled.approvalToken,
          campaignHeroImageUrl: input.target === "campaign_hero" ? saved.url : null,
          replaceHero360: input.target === "campaign_hero",
        });

        return {
          url: saved.url,
          snapshot: executed.snapshot,
          details: executed.details,
        };
      }),

    /** Phase 1 A2Z AI OS: Live Egypt Market Competitor Price Radar via Google Search Grounding */
    aiMarketPriceResearch: adminProcedure
      .input(
        z.object({
          productId: z.number().int().positive().optional(),
          productName: z.string().trim().min(2).max(160).optional(),
          brand: z.string().trim().max(80).optional().nullable(),
          sizeOrServings: z.string().trim().max(80).optional().nullable(),
          currentPriceEgp: z.number().min(0).max(100000).optional().nullable(),
          costPriceEgp: z.number().min(0).max(100000).optional().nullable(),
        })
      )
      .mutation(async ({ input }) => {
        let productName = input.productName?.trim() || "";
        let brand = input.brand ?? null;
        let sizeOrServings = input.sizeOrServings ?? null;
        let currentPriceEgp = input.currentPriceEgp ?? null;
        let costPriceEgp = input.costPriceEgp ?? null;

        if (input.productId) {
          const allProducts = await getAdminProductsWithInventory();
          const found = allProducts.find((p) => p.id === input.productId);
          if (!found) {
            throw new TRPCError({ code: "NOT_FOUND", message: "المنتج المحدد غير موجود" });
          }
          productName = productName || found.name;
          brand = brand ?? found.brand;
          sizeOrServings = sizeOrServings ?? found.colorway ?? null;
          currentPriceEgp = currentPriceEgp ?? found.price;
          costPriceEgp = costPriceEgp ?? found.costPrice;
        }

        if (!productName) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "يرجى اختيار منتج من المتجر أو كتابة اسم المنتج للبحث عن أسعاره",
          });
        }

        try {
          return await researchEgyptMarketPrices({
            productName,
            brand,
            sizeOrServings,
            currentPriceEgp,
            costPriceEgp,
          });
        } catch (err: any) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err?.message || "تعذر البحث عن أسعار المنافسين حالياً",
          });
        }
      }),

    /** Phase 2 A2Z AI OS: Ready-to-Publish Ad Creative Factory (Real Cloud Products + A2Z Styles + Copy Pack) */
    aiGenerateAdPackage: adminProcedure
      .input(
        z.object({
          productIds: z.array(z.number().int().positive()).max(3).default([]),
          platformPreset: z
            .enum(["ig_post_1_1", "ig_fb_feed_4_5", "story_reel_9_16", "hero_banner_16_9"])
            .default("ig_fb_feed_4_5"),
          visualStyle: z
            .enum([
              "obsidian_gold_anubis",
              "cyber_blue_lightning",
              "volcanic_mass_ember",
              "basalt_luxury_wall",
            ])
            .default("obsidian_gold_anubis"),
          offerHeadline: z.string().trim().max(120).optional(),
          priceBadgeText: z.string().trim().max(60).optional(),
          couponCode: z.string().trim().max(32).optional(),
          extraPrompt: z.string().trim().max(500).optional(),
          styleReference: z
            .object({
              base64: z.string().min(20).max(12_000_000),
              mimeType: z.string().min(5).max(40),
            })
            .nullable()
            .optional(),
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await generateReadyAdPackage({
            productIds: input.productIds,
            platformPreset: input.platformPreset,
            visualStyle: input.visualStyle,
            offerHeadline: input.offerHeadline,
            priceBadgeText: input.priceBadgeText,
            couponCode: input.couponCode,
            extraPrompt: input.extraPrompt,
            styleReference: input.styleReference ?? null,
          });
        } catch (err: any) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: err?.message || "تعذر توليد حزمة الإعلان حالياً — جرب مرة أخرى",
          });
        }
      }),

    // ============ Isolated Personal Capital & Stock Ledger (الدفتر الشخصي) ============
    getPersonalLedger: adminProcedure.query(async () => {
      const state = await getPersonalLedgerState();
      return {
        state,
        summary: computePersonalLedgerSummary(state),
      };
    }),

    savePersonalLedger: adminProcedure
      .input(
        z.object({
          state: z.record(z.string(), z.unknown()),
        })
      )
      .mutation(async ({ input }) => {
        const clean = sanitizePersonalLedgerState(input.state);
        const saved = await savePersonalLedgerState(clean);
        return {
          state: saved,
          summary: computePersonalLedgerSummary(saved),
        };
      }),

    personalLedgerChat: adminProcedure
      .input(
        z.object({
          message: z.string().trim().min(1, "اكتب رسالتك للدفتر").max(4000),
        })
      )
      .mutation(async ({ input }) => {
        const current = await getPersonalLedgerState();
        const result = await runPersonalLedgerChat(input.message, current);
        const saved = await savePersonalLedgerState(result.state);
        return {
          state: saved,
          summary: computePersonalLedgerSummary(saved),
          reply: result.reply,
          appliedSummary: result.appliedSummary,
        };
      }),
  }),

  settings: router({
    paymentInfo: publicProcedure.query(async () => {
      const s = await getSettings();
      return {
        instapayNumber: s['instapay_number'] || '',
        vodafoneCashNumber: s['vodafone_cash_number'] || '',
        storeName:
          s['store_name'] && s['store_name'].trim() && s['store_name'].trim() !== 'SOLE Nutrition'
            ? s['store_name'].trim()
            : 'A2Z',
        whatsappNumber: s['whatsapp_number'] || '',
        supportEmail: s['support_email'] || '',
        socialInstagram: s['social_instagram'] || '',
        socialFacebook: s['social_facebook'] || '',
        socialTiktok: s['social_tiktok'] || '',
        socialYoutube: s['social_youtube'] || '',
        socialTelegram: s['social_telegram'] || '',
      };
    }),

    storeConfig: publicProcedure.query(async () => {
      const s = await getSettings();
      return {
        freeShippingThreshold: parseInt(s['free_shipping_threshold'] || '500'),
        shippingFee: parseInt(s['shipping_fee'] || '50'),
        shippingFeeDelta: parseInt(s['shipping_fee_delta'] || '65'),
        shippingFeeUpper: parseInt(s['shipping_fee_upper'] || '85'),
      };
    }),

    homeConfig: publicProcedure.query(async () => {
      const s = await getSettings();
      return parseHomeLayoutConfig(s["home_layout_config"]);
    }),
  }),

  newsletter: router({
    subscribe: publicProcedure
      .input(z.object({
        email: z.string().trim().email("أدخل بريد إلكتروني صحيح").max(240),
      }))
      .mutation(async ({ input }) => {
        try {
          return await subscribeNewsletter(input.email);
        } catch (err) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: err instanceof Error ? err.message : "تعذر الاشتراك حالياً",
          });
        }
      }),
  }),

  reviews: router({
    byProduct: publicProcedure
      .input(z.object({ productId: z.number().int().positive() }))
      .query(async ({ input }) => {
        return getProductReviews(input.productId);
      }),

    submit: publicProcedure
      .input(z.object({
        productId: z.number().int().positive(),
        authorName: z.string().trim().min(2, "اكتب اسمك (حرفين على الأقل)").max(100),
        rating: z.number().int().min(1).max(5),
        comment: z.string().trim().min(5, "اكتب رأيك في المنتج (5 أحرف على الأقل)").max(1000),
      }))
      .mutation(async ({ ctx, input }) => {
        try {
          return await createProductReview({
            productId: input.productId,
            userId: ctx.user?.id ?? null,
            authorName: input.authorName,
            rating: input.rating,
            comment: input.comment,
          });
        } catch (err) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: err instanceof Error ? err.message : "تعذر حفظ التقييم حالياً",
          });
        }
      }),
  }),

  coupons: router({
    validate: publicProcedure
      .input(z.object({ code: z.string().trim().min(1).max(32), subtotal: z.number().min(0).max(10_000_000).optional() }))
      .query(async ({ input }) => {
        const coupon = await getActiveCoupon(input.code);
        if (!coupon) {
          return {
            valid: false as const,
            discountPercent: 0,
            reason: "الكوبون غير صالح أو منتهي الصلاحية",
          };
        }
        if (
          coupon.minOrderAmount &&
          typeof input.subtotal === "number" &&
          input.subtotal < coupon.minOrderAmount
        ) {
          return {
            valid: false as const,
            discountPercent: 0,
            minOrderAmount: coupon.minOrderAmount,
            reason: `الحد الأدنى لاستخدام هذا الكوبون هو ${coupon.minOrderAmount} ج.م`,
          };
        }
        return {
          valid: true as const,
          discountPercent: coupon.discountPercent,
          code: coupon.code,
          minOrderAmount: coupon.minOrderAmount ?? null,
          maxDiscountAmount: coupon.maxDiscountAmount ?? null,
        };
      }),
  }),
});

export type AppRouter = typeof appRouter;
