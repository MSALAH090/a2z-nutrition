import crypto from "node:crypto";
import { eq, and, desc, asc, sql, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import {
  InsertUser, users, products, cartItems, orders, orderItems, settings, adminAccessLogs, coupons,
  type User, type Product, type CartItem, type Order, type OrderItem, type AdminAccessLog, type Coupon,
} from "../drizzle/schema";
import { extractFlavorFromSize, getFlavorStock, getPackUnits, isSafeImageUrl } from "@shared/packPricing";
import { computeWeightedAverageCost, type AccountingCapitalBaseline } from "@shared/accountingMath";
import { normalizeEgyptPhone } from "@shared/egyptShipping";
import { ENV } from './_core/env';
import { hashPassword, verifyPassword } from './_core/security';

let _db: ReturnType<typeof drizzle> | null = null;
let _pool: mysql.Pool | null = null;
let _coreSchemaReady: Promise<void> | null = null;

// Stale-While-Revalidate (SWR) in-memory caches to eliminate transatlantic DB round-trips (0ms reads)
const USER_CACHE_TTL_MS = 2 * 60_000;
const PRODUCTS_FRESH_TTL_MS = 60_000;
const PRODUCTS_STALE_TTL_MS = 60 * 60_000;
const SETTINGS_FRESH_TTL_MS = 60_000;
const SETTINGS_STALE_TTL_MS = 60 * 60_000;

export type ProductWithStock = Product & {
  stock: number;
  galleryImages: string[];
  nicheImageUrl: string | null;
  flavors: string[];
  flavorStocks: Record<string, number>;
  allowPackDiscount: boolean;
};
export type AdminProductWithInventory = ProductWithStock & {
  costPrice: number;
  isCostEstimated: boolean;
};

import {
  type HomeCampaignConfig,
  type HomeCampaignThemeId,
  type HomeLayoutConfig,
  type AiActionSnapshotSummary,
} from "../shared/aiCommanderTypes";

export type { HomeLayoutConfig, HomeCampaignConfig };

const VALID_CAMPAIGN_THEMES = new Set<HomeCampaignThemeId>([
  "default",
  "black_friday",
  "ramadan_gold",
  "summer_ember",
  "flash_sale",
  "platinum_noir",
]);

function sanitizeSafeHref(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim().slice(0, 140);
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !/[\r\n]/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return parsed.toString();
  } catch {
    // Reject javascript:, data:, protocol-relative //, etc.
  }
  return undefined;
}

function sanitizeHomeCampaign(raw: unknown): HomeCampaignConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const themeRaw = typeof obj.theme === "string" ? (obj.theme as HomeCampaignThemeId) : "default";
  const theme = VALID_CAMPAIGN_THEMES.has(themeRaw) ? themeRaw : "default";
  const cleanStr = (v: unknown, maxLen: number): string | undefined =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, maxLen) : undefined;
  const rawHeroImg =
    typeof obj.heroImageUrl === "string" && obj.heroImageUrl.trim()
      ? obj.heroImageUrl.trim().slice(0, 2_500_000)
      : null;
  return {
    enabled: Boolean(obj.enabled),
    theme,
    announcementText: cleanStr(obj.announcementText, 180),
    badgeText: cleanStr(obj.badgeText, 80),
    heroHeadline: cleanStr(obj.heroHeadline, 120),
    heroHighlight: cleanStr(obj.heroHighlight, 80),
    heroSubtitle: cleanStr(obj.heroSubtitle, 260),
    heroCtaLabel: cleanStr(obj.heroCtaLabel, 50),
    heroCtaHref: sanitizeSafeHref(obj.heroCtaHref),
    discountBadge: cleanStr(obj.discountBadge, 50),
    promoBannerTitle: cleanStr(obj.promoBannerTitle, 120),
    promoBannerSubtitle: cleanStr(obj.promoBannerSubtitle, 240),
    promoCouponCode: cleanStr(obj.promoCouponCode, 32)?.toUpperCase(),
    heroImageUrl: rawHeroImg && isSafeImageUrl(rawHeroImg) ? rawHeroImg : null,
    replaceHero360: obj.replaceHero360 !== undefined ? Boolean(obj.replaceHero360) : true,
    featuredProductIds: Array.isArray(obj.featuredProductIds)
      ? obj.featuredProductIds
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n > 0)
          .slice(0, 4)
      : undefined,
    endsAt: typeof obj.endsAt === "string" && obj.endsAt.trim() ? obj.endsAt.trim() : null,
  };
}

export function parseHomeLayoutConfig(raw?: string | null): HomeLayoutConfig {
  const defaults: HomeLayoutConfig = {
    heroProductId: null,
    homeBestSellerIds: null,
    homeNewArrivalIds: null,
    homeBundleIds: null,
    hiddenFromHomeIds: [],
    showCategories: true,
    showBestSellers: true,
    showBundle: true,
    showNewArrivals: true,
    showTrustBanner: true,
    showNewsletter: true,
    bundleTitle: "باقة الضخامة والنشاط المتكاملة",
    bundleSubtitle: "",
    bundleDiscountPct: 0,
    campaign: null,
    categoryBannerOverrides: {},
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<HomeLayoutConfig>;
    const rawDisc = Number(parsed.bundleDiscountPct ?? 0);
    const bundleDiscountPct = Number.isFinite(rawDisc)
      ? Math.max(0, Math.min(60, Math.round(rawDisc)))
      : 0;
    const allowedBannerIds = new Set(["protein", "massgainer", "preworkout", "creatine", "vitamins", "gear"]);
    const categoryBannerOverrides: Record<string, string> = {};
    if (parsed.categoryBannerOverrides && typeof parsed.categoryBannerOverrides === "object") {
      for (const [k, v] of Object.entries(parsed.categoryBannerOverrides)) {
        if (allowedBannerIds.has(k) && typeof v === "string" && isSafeImageUrl(v.trim())) {
          categoryBannerOverrides[k] = v.trim();
        }
      }
    }
    return {
      ...defaults,
      ...parsed,
      hiddenFromHomeIds: Array.isArray(parsed.hiddenFromHomeIds) ? parsed.hiddenFromHomeIds : [],
      bundleSubtitle:
        typeof parsed.bundleSubtitle === "string" ? parsed.bundleSubtitle.slice(0, 200) : "",
      bundleDiscountPct,
      campaign: sanitizeHomeCampaign(parsed.campaign),
      categoryBannerOverrides,
    };
  } catch {
    return defaults;
  }
}

type StoreChangeEvent = {
  scope: "products" | "settings";
  version: number;
  ts: number;
};

let storeChangeVersion = Date.now();
const storeChangeListeners = new Set<(ev: StoreChangeEvent) => void>();

export function getStoreVersion(): number {
  return storeChangeVersion;
}

export function subscribeStoreChanges(listener: (ev: StoreChangeEvent) => void): () => void {
  storeChangeListeners.add(listener);
  return () => {
    storeChangeListeners.delete(listener);
  };
}

function emitStoreChange(scope: "products" | "settings"): void {
  storeChangeVersion = Date.now();
  const ev: StoreChangeEvent = { scope, version: storeChangeVersion, ts: storeChangeVersion };
  storeChangeListeners.forEach((listener) => {
    try {
      listener(ev);
    } catch {
      // ignore closed listener errors
    }
  });
}

const userCache = new Map<string, { user: User; expiresAt: number }>();
let productsCache: { data: ProductWithStock[]; freshUntil: number; staleUntil: number } | null = null;
let productsInFlight: Promise<ProductWithStock[]> | null = null;
let settingsCache: { data: Record<string, string>; freshUntil: number; staleUntil: number } | null = null;
let settingsInFlight: Promise<Record<string, string>> | null = null;

export function invalidateProductsCache() {
  productsCache = null;
  productsInFlight = null;
  emitStoreChange("products");
}

export function invalidateSettingsCache() {
  settingsCache = null;
  settingsInFlight = null;
  emitStoreChange("settings");
}

function buildMysqlPoolOptions(databaseUrl: string): mysql.PoolOptions {
  const url = new URL(databaseUrl);
  const sslParam = url.searchParams.get("ssl");
  let ssl: mysql.SslOptions | string | undefined;
  if (sslParam) {
    try {
      ssl = JSON.parse(sslParam) as mysql.SslOptions;
    } catch {
      ssl = sslParam;
    }
  }
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    ...(ssl ? { ssl } : {}),
    connectionLimit: 10,
    waitForConnections: true,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
  };
}

async function ensureCoreDatabaseSchema(pool: mysql.Pool): Promise<void> {
  if (process.env.VITEST) return;
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        openId VARCHAR(64) NOT NULL UNIQUE,
        name TEXT NULL,
        email VARCHAR(320) NULL,
        loginMethod VARCHAR(64) NULL,
        role ENUM('user','admin') NOT NULL DEFAULT 'user',
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        lastSignedIn TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS products (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name TEXT NOT NULL,
        brand TEXT NOT NULL,
        slug VARCHAR(191) NOT NULL,
        description TEXT NOT NULL,
        price INT NOT NULL,
        compareAtPrice INT NULL,
        imageUrl MEDIUMTEXT NOT NULL,
        category TEXT NOT NULL,
        colorway TEXT NULL,
        nutritionFacts TEXT NULL,
        ingredients TEXT NULL,
        rating INT NOT NULL DEFAULT 50,
        reviewCount INT NOT NULL DEFAULT 0,
        isNew INT NOT NULL DEFAULT 0,
        isBestSeller INT NOT NULL DEFAULT 0,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS cart_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        userId INT NOT NULL,
        productId INT NOT NULL,
        quantity INT NOT NULL DEFAULT 1,
        size TEXT NOT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cart_user (userId)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS orders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        userId INT NOT NULL,
        status ENUM('pending','awaiting_payment','confirmed','shipped','delivered','returned','cancelled') NOT NULL DEFAULT 'pending',
        total INT NOT NULL,
        shippingName TEXT NOT NULL,
        shippingPhone TEXT NOT NULL,
        shippingCity TEXT NOT NULL,
        shippingAddress TEXT NOT NULL,
        shippingZip TEXT NULL,
        shippingNotes TEXT NULL,
        paymentMethod VARCHAR(32) NOT NULL DEFAULT 'cod',
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_orders_user (userId),
        INDEX idx_orders_created (createdAt)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS order_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        orderId INT NOT NULL,
        productId INT NOT NULL,
        quantity INT NOT NULL DEFAULT 1,
        size TEXT NOT NULL,
        price INT NOT NULL,
        productName TEXT NOT NULL,
        imageUrl MEDIUMTEXT NOT NULL,
        INDEX idx_order_items_order (orderId)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS settings (
        \`key\` VARCHAR(64) NOT NULL UNIQUE,
        \`value\` LONGTEXT NOT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS coupons (
        id INT AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(32) NOT NULL UNIQUE,
        discountPercent INT NOT NULL,
        maxUses INT NULL,
        usedCount INT NOT NULL DEFAULT 0,
        minOrderAmount INT NULL,
        maxDiscountAmount INT NULL,
        isActive INT NOT NULL DEFAULT 1,
        expiresAt TIMESTAMP NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS product_inventory (
        productId INT NOT NULL PRIMARY KEY,
        stock INT NOT NULL DEFAULT 10,
        costPrice INT NOT NULL DEFAULT 0,
        isCostEstimated TINYINT NOT NULL DEFAULT 0,
        flavorStocksJson TEXT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS accounting_expenses (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        amount INT NOT NULL,
        expenseDate VARCHAR(32) NOT NULL,
        category VARCHAR(100) NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_acc_exp_date (expenseDate)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS admin_access_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        userId INT NULL,
        ipAddress VARCHAR(64) NULL,
        userAgent TEXT NULL,
        success INT NOT NULL DEFAULT 0,
        reason VARCHAR(64) NOT NULL DEFAULT '',
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS suppliers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        phone VARCHAR(40) NULL,
        notes TEXT NULL,
        balanceDue INT NOT NULL DEFAULT 0,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS purchase_invoices (
        id INT AUTO_INCREMENT PRIMARY KEY,
        supplierId INT NULL,
        supplierName VARCHAR(160) NOT NULL,
        invoiceNumber VARCHAR(64) NULL,
        totalAmount INT NOT NULL DEFAULT 0,
        paidAmount INT NOT NULL DEFAULT 0,
        status ENUM('paid', 'partial', 'unpaid') NOT NULL DEFAULT 'paid',
        invoiceDate VARCHAR(32) NOT NULL,
        notes TEXT NULL,
        itemsJson TEXT NOT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_purch_date (invoiceDate)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS product_batches (
        id INT AUTO_INCREMENT PRIMARY KEY,
        productId INT NOT NULL,
        productName VARCHAR(200) NOT NULL,
        batchNumber VARCHAR(80) NOT NULL,
        expiryDate VARCHAR(32) NOT NULL,
        quantity INT NOT NULL DEFAULT 0,
        unitCost INT NOT NULL DEFAULT 0,
        supplierId INT NULL,
        purchaseInvoiceId INT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_batch_expiry (expiryDate),
        INDEX idx_batch_product (productId)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS customer_password_resets (
        openId VARCHAR(128) NOT NULL PRIMARY KEY,
        codeHash VARCHAR(128) NOT NULL,
        expiresAt TIMESTAMP NOT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    // Safe non-destructive column upgrades for existing databases (eliminates 64KB TEXT ceiling & adds coupon caps + order statuses)
    await pool.execute(`ALTER TABLE orders MODIFY COLUMN status ENUM('pending', 'awaiting_payment', 'confirmed', 'shipped', 'delivered', 'returned', 'cancelled') NOT NULL DEFAULT 'pending'`).catch(() => {});
    await pool.execute(`ALTER TABLE settings MODIFY COLUMN \`value\` LONGTEXT NOT NULL`).catch(() => {});
    await pool.execute(`ALTER TABLE products MODIFY COLUMN imageUrl MEDIUMTEXT NOT NULL`).catch(() => {});
    await pool.execute(`ALTER TABLE order_items MODIFY COLUMN imageUrl MEDIUMTEXT NOT NULL`).catch(() => {});
    await pool.execute(`ALTER TABLE coupons ADD COLUMN minOrderAmount INT NULL`).catch(() => {});
    await pool.execute(`ALTER TABLE coupons ADD COLUMN maxDiscountAmount INT NULL`).catch(() => {});
  } catch (err) {
    console.warn("[Database] Core schema auto-init warning:", err);
  }
}

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _pool = mysql.createPool(buildMysqlPoolOptions(process.env.DATABASE_URL));
      _db = drizzle(_pool) as unknown as ReturnType<typeof drizzle>;
      _coreSchemaReady = ensureCoreDatabaseSchema(_pool);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  if (_coreSchemaReady) {
    await _coreSchemaReady;
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
    userCache.delete(user.openId);
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function touchUserLastSignedIn(openId: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const now = new Date();
  await db.update(users).set({ lastSignedIn: now }).where(eq(users.openId, openId));
  const cached = userCache.get(openId);
  if (cached) {
    cached.user = { ...cached.user, lastSignedIn: now };
  }
}

export async function getUserByOpenId(openId: string) {
  const cached = userCache.get(openId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  if (result.length > 0) {
    if (userCache.size > 2000) {
      const now = Date.now();
      userCache.forEach((v, k) => {
        if (v.expiresAt <= now) userCache.delete(k);
      });
    }
    userCache.set(openId, { user: result[0], expiresAt: Date.now() + USER_CACHE_TTL_MS });
    return result[0];
  }
  return undefined;
}

export async function ensureAdminOwnerUser() {
  const openId = ENV.ownerOpenId || "sole-admin-owner";
  const name = process.env.OWNER_NAME || "صاحب المتجر";
  await upsertUser({
    openId,
    name,
    loginMethod: "admin_token",
    role: "admin",
    lastSignedIn: new Date(),
  });
  const user = await getUserByOpenId(openId);
  if (!user) throw new Error("Failed to initialize admin user");
  return user;
}

export async function createOrGetGuestUser(openId: string, name: string = "عميل زائر") {
  await upsertUser({
    openId,
    name,
    loginMethod: "guest",
    role: "user",
    lastSignedIn: new Date(),
  });
  const user = await getUserByOpenId(openId);
  if (!user) throw new Error("Failed to initialize guest user");
  return user;
}

let credentialsTableReady = false;
let financialsTableReady = false;
let newsletterTableReady = false;

async function ensureCustomerCredentialsTable(): Promise<boolean> {
  if (credentialsTableReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS customer_credentials (
        openId VARCHAR(64) NOT NULL PRIMARY KEY,
        passwordHash VARCHAR(255) NOT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    credentialsTableReady = true;
    return true;
  } catch (err) {
    console.warn("[Auth] Failed to ensure customer_credentials table:", err);
    return false;
  }
}

async function ensureOrderFinancialsTable(): Promise<boolean> {
  if (financialsTableReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS order_financials (
        orderId INT NOT NULL PRIMARY KEY,
        subtotal INT NOT NULL,
        shippingCost INT NOT NULL DEFAULT 0,
        actualCourierCost INT NOT NULL DEFAULT 0,
        discountAmount INT NOT NULL DEFAULT 0,
        couponCode VARCHAR(32) NULL,
        paymentReceiptUrl MEDIUMTEXT NULL,
        paymentReference VARCHAR(120) NULL,
        itemCostsJson TEXT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // Upgrade existing table cleanly
    await _pool.execute(`ALTER TABLE order_financials ADD COLUMN paymentReceiptUrl MEDIUMTEXT NULL`).catch(() => {});
    await _pool.execute(`ALTER TABLE order_financials MODIFY COLUMN paymentReceiptUrl MEDIUMTEXT NULL`).catch(() => {});
    await _pool.execute(`ALTER TABLE order_financials ADD COLUMN paymentReference VARCHAR(120) NULL`).catch(() => {});
    await _pool.execute(`ALTER TABLE order_financials ADD COLUMN actualCourierCost INT NOT NULL DEFAULT 0`).catch(() => {});
    await _pool.execute(`ALTER TABLE order_financials ADD COLUMN itemCostsJson TEXT NULL`).catch(() => {});
    financialsTableReady = true;
    return true;
  } catch (err) {
    console.warn("[Orders] Failed to ensure order_financials table:", err);
    return false;
  }
}

async function ensureNewsletterTable(): Promise<boolean> {
  if (newsletterTableReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS newsletter_subscribers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL UNIQUE,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    newsletterTableReady = true;
    return true;
  } catch (err) {
    console.warn("[Newsletter] Failed to ensure newsletter_subscribers table:", err);
    return false;
  }
}

export async function subscribeNewsletter(email: string): Promise<{ subscribed: boolean; alreadySubscribed: boolean }> {
  const normalized = email.trim().toLowerCase().slice(0, 240);
  const ready = await ensureNewsletterTable();
  if (!ready || !_pool) {
    throw new Error("تعذر الاتصال بقاعدة البيانات حالياً");
  }
  const [existing] = await _pool.execute(
    `SELECT id FROM newsletter_subscribers WHERE email = ? LIMIT 1`,
    [normalized]
  );
  if (Array.isArray(existing) && existing.length > 0) {
    return { subscribed: true, alreadySubscribed: true };
  }
  await _pool.execute(
    `INSERT IGNORE INTO newsletter_subscribers (email) VALUES (?)`,
    [normalized]
  );
  return { subscribed: true, alreadySubscribed: false };
}

export async function getNewsletterSubscribers(limit = 200): Promise<{ id: number; email: string; createdAt: Date }[]> {
  try {
    const ready = await ensureNewsletterTable();
    if (!ready || !_pool) return [];
    const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
    const [rows] = await _pool.query(
      `SELECT id, email, createdAt FROM newsletter_subscribers ORDER BY createdAt DESC LIMIT ${safeLimit}`
    );
    if (!Array.isArray(rows)) return [];
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      id: Number(r.id),
      email: String(r.email ?? ""),
      createdAt: r.createdAt instanceof Date ? r.createdAt : new Date(String(r.createdAt ?? Date.now())),
    }));
  } catch (err) {
    console.warn("[Newsletter] Failed to fetch subscribers:", err);
    return [];
  }
}

export type HistoricalItemCostMap = Record<
  string,
  { unitCost: number; unitsPerPack: number }
>;

export type OrderFinancials = {
  subtotal: number;
  shippingCost: number;
  actualCourierCost?: number;
  discountAmount: number;
  couponCode: string | null;
  paymentReceiptUrl?: string | null;
  paymentReference?: string | null;
  itemCosts?: HistoricalItemCostMap | null;
};

async function saveOrderFinancials(orderId: number, financials: OrderFinancials): Promise<void> {
  try {
    const ready = await ensureOrderFinancialsTable();
    if (!ready || !_pool) return;
    await _pool.execute(
      `INSERT INTO order_financials (orderId, subtotal, shippingCost, actualCourierCost, discountAmount, couponCode, paymentReceiptUrl, paymentReference, itemCostsJson)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         subtotal = VALUES(subtotal),
         shippingCost = VALUES(shippingCost),
         actualCourierCost = VALUES(actualCourierCost),
         discountAmount = VALUES(discountAmount),
         couponCode = VALUES(couponCode),
         paymentReceiptUrl = VALUES(paymentReceiptUrl),
         paymentReference = VALUES(paymentReference),
         itemCostsJson = VALUES(itemCostsJson)`,
      [
        orderId,
        Math.max(0, Math.round(financials.subtotal)),
        Math.max(0, Math.round(financials.shippingCost)),
        Math.max(0, Math.round(financials.actualCourierCost ?? financials.shippingCost)),
        Math.max(0, Math.round(financials.discountAmount)),
        financials.couponCode ? financials.couponCode.slice(0, 32) : null,
        financials.paymentReceiptUrl ? financials.paymentReceiptUrl.slice(0, 1_800_000) : null,
        financials.paymentReference ? financials.paymentReference.slice(0, 120) : null,
        financials.itemCosts ? JSON.stringify(financials.itemCosts) : null,
      ]
    );
  } catch (err) {
    console.warn("[Orders] Failed to persist order financials:", err);
  }
}

function parseItemCostsJson(raw: unknown): HistoricalItemCostMap | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as HistoricalItemCostMap;
    }
  } catch {
    // ignore malformed json
  }
  return null;
}

async function loadOrderFinancialsMap(orderIds: number[]): Promise<Map<number, OrderFinancials>> {
  const map = new Map<number, OrderFinancials>();
  if (orderIds.length === 0) return map;
  try {
    const ready = await ensureOrderFinancialsTable();
    if (!ready || !_pool) return map;
    const placeholders = orderIds.map(() => "?").join(",");
    const [rows] = await _pool.query(
      `SELECT orderId, subtotal, shippingCost, actualCourierCost, discountAmount, couponCode, paymentReceiptUrl, paymentReference, itemCostsJson
       FROM order_financials
       WHERE orderId IN (${placeholders})`,
      orderIds
    );
    if (Array.isArray(rows)) {
      for (const row of rows as Array<Record<string, unknown>>) {
        const id = Number(row.orderId);
        if (!Number.isFinite(id)) continue;
        map.set(id, {
          subtotal: Number(row.subtotal ?? 0),
          shippingCost: Number(row.shippingCost ?? 0),
          actualCourierCost: Number(row.actualCourierCost ?? row.shippingCost ?? 0),
          discountAmount: Number(row.discountAmount ?? 0),
          couponCode: typeof row.couponCode === "string" && row.couponCode ? row.couponCode : null,
          paymentReceiptUrl:
            typeof row.paymentReceiptUrl === "string" && row.paymentReceiptUrl
              ? row.paymentReceiptUrl
              : null,
          paymentReference:
            typeof row.paymentReference === "string" && row.paymentReference
              ? row.paymentReference
              : null,
          itemCosts: parseItemCostsJson(row.itemCostsJson),
        });
      }
    }
  } catch (err) {
    console.warn("[Orders] Failed to load order financials:", err);
  }
  return map;
}

function deriveFallbackFinancials(orderTotal: number, items: OrderItem[]): OrderFinancials {
  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const diff = orderTotal - subtotal;
  const shippingCost = diff > 0 ? diff : 0;
  return {
    subtotal,
    shippingCost,
    actualCourierCost: shippingCost,
    discountAmount: diff < 0 ? Math.abs(diff) : 0,
    couponCode: null,
    paymentReceiptUrl: null,
    paymentReference: null,
    itemCosts: null,
  };
}

function enrichOrderItemsWithCosts(
  items: OrderItem[],
  itemCosts?: HistoricalItemCostMap | null
): EnrichedOrderItem[] {
  if (!itemCosts) return items;
  return items.map((item, idx) => {
    const snap = itemCosts[`${item.productId}:${item.size}`] ?? itemCosts[String(item.productId)] ?? itemCosts[`idx:${idx}`];
    if (!snap) return item;
    return {
      ...item,
      unitCost: snap.unitCost,
      unitsPerPack: snap.unitsPerPack,
    };
  });
}

function normalizeCustomerOpenId(contact: string): { openId: string; normalized: string; isEmail: boolean } {
  const rawTrimmed = contact.trim().toLowerCase().replace(/\s+/g, "");
  const isEmail = rawTrimmed.includes("@");
  const normalized = isEmail ? rawTrimmed : normalizeEgyptPhone(rawTrimmed) || rawTrimmed;
  const openId = `local_${normalized.slice(0, 56)}`;
  return { openId, normalized, isEmail };
}

async function getStoredPasswordHash(openId: string): Promise<string | null> {
  const ready = await ensureCustomerCredentialsTable();
  if (!ready || !_pool) return null;
  const [rows] = await _pool.execute(
    `SELECT passwordHash FROM customer_credentials WHERE openId = ? LIMIT 1`,
    [openId]
  );
  if (Array.isArray(rows) && rows.length > 0) {
    const hash = (rows[0] as Record<string, unknown>).passwordHash;
    return typeof hash === "string" ? hash : null;
  }
  return null;
}

async function saveStoredPasswordHash(openId: string, passwordHash: string): Promise<void> {
  const ready = await ensureCustomerCredentialsTable();
  if (!ready || !_pool) throw new Error("Database not available");
  await _pool.execute(
    `INSERT INTO customer_credentials (openId, passwordHash)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE passwordHash = VALUES(passwordHash)`,
    [openId, passwordHash]
  );
}

export async function registerLocalCustomer(
  name: string,
  contact: string,
  password: string,
  legacyOrderId?: number
) {
  const { openId, normalized, isEmail } = normalizeCustomerOpenId(contact);
  if (openId === ENV.ownerOpenId) {
    throw new Error("معرّف غير مسموح به");
  }
  const existing = await getUserByOpenId(openId);
  if (existing?.role === "admin") {
    throw new Error("لا يمكن استخدام حساب الأدمن من صفحة العملاء");
  }

  const existingHash = await getStoredPasswordHash(openId);
  if (existingHash) {
    throw new Error("هذا الحساب مسجل بالفعل. يرجى تسجيل الدخول بكلمة المرور.");
  }

  // Prevent account takeover of legacy passwordless accounts that already have orders
  if (existing) {
    const existingOrders = await getOrders(existing.id);
    if (existingOrders.length > 0) {
      const ownsOrder =
        typeof legacyOrderId === "number" &&
        existingOrders.some((o) => o.id === legacyOrderId);
      if (!ownsOrder) {
        throw new Error(
          "هذا الرقم أو البريد مرتبط بحساب قديم له طلبات سابقة. أدخل رقم أحد طلباتك السابقة لتأكيد ملكية الحساب وتعيين كلمة مرور."
        );
      }
    }
  }

  await upsertUser({
    openId,
    name: name.trim().slice(0, 100),
    email: isEmail ? normalized.slice(0, 200) : null,
    loginMethod: "local",
    role: "user",
    lastSignedIn: new Date(),
  });
  await saveStoredPasswordHash(openId, hashPassword(password));
  const user = await getUserByOpenId(openId);
  if (!user) throw new Error("تعذر إنشاء الحساب");
  return user;
}

export async function loginLocalCustomer(contact: string, password: string) {
  const { openId } = normalizeCustomerOpenId(contact);
  if (openId === ENV.ownerOpenId) {
    throw new Error("بيانات الدخول غير صحيحة");
  }
  const existing = await getUserByOpenId(openId);
  if (!existing || existing.role === "admin") {
    throw new Error("رقم الموبايل/البريد أو كلمة المرور غير صحيحة");
  }

  const storedHash = await getStoredPasswordHash(openId);
  if (!storedHash) {
    throw new Error(
      "هذا الحساب قديم ولم يتم تعيين كلمة مرور له بعد. اختر (حساب جديد) لتأمينه بكلمة مرور."
    );
  }

  if (!verifyPassword(password, storedHash)) {
    throw new Error("رقم الموبايل/البريد أو كلمة المرور غير صحيحة");
  }

  void touchUserLastSignedIn(openId).catch(() => {});
  return existing;
}

/**
 * Seamlessly migrates a visitor's guest cart items and any prior guest orders
 * matching their guest userId or phone number into their authenticated customer account.
 */
export async function mergeGuestDataIntoUser(
  guestUserId: number | null | undefined,
  targetUserId: number,
  contact?: string
): Promise<void> {
  const db = await getDb();
  if (!db || !targetUserId) return;

  try {
    if (guestUserId && guestUserId > 0 && guestUserId !== targetUserId) {
      const guestCart = await db
        .select()
        .from(cartItems)
        .where(eq(cartItems.userId, guestUserId));

      for (const item of guestCart) {
        const existing = await db
          .select()
          .from(cartItems)
          .where(
            and(
              eq(cartItems.userId, targetUserId),
              eq(cartItems.productId, item.productId),
              eq(cartItems.size, item.size)
            )
          )
          .limit(1);

        if (existing.length > 0) {
          const mergedQty = Math.min(10, existing[0].quantity + item.quantity);
          await db
            .update(cartItems)
            .set({ quantity: mergedQty })
            .where(eq(cartItems.id, existing[0].id));
          await db.delete(cartItems).where(eq(cartItems.id, item.id));
        } else {
          await db
            .update(cartItems)
            .set({ userId: targetUserId })
            .where(eq(cartItems.id, item.id));
        }
      }

      // Link any orders placed during this guest session to the authenticated customer
      await db
        .update(orders)
        .set({ userId: targetUserId })
        .where(eq(orders.userId, guestUserId));
    }

    // Also link past guest orders matching normalized Egyptian phone if contact is a phone number
    if (contact && !contact.includes("@")) {
      const normPhone = normalizeEgyptPhone(contact);
      if (normPhone && normPhone.length >= 10 && _pool) {
        const [guestOrderRows] = await _pool.execute(
          `SELECT o.id, o.shippingPhone
           FROM orders o
           INNER JOIN users u ON u.id = o.userId
           WHERE u.loginMethod = 'guest'`
        );
        if (Array.isArray(guestOrderRows)) {
          const matchingIds = (guestOrderRows as Array<Record<string, unknown>>)
            .filter((r) => normalizeEgyptPhone(String(r.shippingPhone ?? "")) === normPhone)
            .map((r) => Number(r.id))
            .filter((id) => Number.isFinite(id) && id > 0);

          if (matchingIds.length > 0) {
            await db
              .update(orders)
              .set({ userId: targetUserId })
              .where(inArray(orders.id, matchingIds));
          }
        }
      }
    }
  } catch (err) {
    console.warn("[Auth] Guest cart/order merge warning:", err);
  }
}

// ============ Products ============

export type ProductFilters = {
  search?: string;
  brands?: string[];
  categories?: string[];
  minPrice?: number;
  maxPrice?: number;
  sort?: "newest" | "price-asc" | "price-desc" | "rating";
};

function fetchProductsFromDb(): Promise<ProductWithStock[]> {
  if (productsInFlight) return productsInFlight;

  productsInFlight = (async () => {
    const db = await getDb();
    if (!db) return productsCache?.data ?? [];
    const [rows, accounting, extrasMap] = await Promise.all([
      db.select().from(products).orderBy(desc(products.createdAt)),
      getAccountingState(),
      loadAllProductExtrasMap(),
    ]);
    const enriched: ProductWithStock[] = rows.map((row) => {
      const inv = accounting.inventory[String(row.id)];
      const flavorStocks = inv?.flavorStocks ?? {};
      const stock = typeof inv?.stock === "number" ? Math.max(0, Math.floor(inv.stock)) : 10;
      const extras = extrasMap.get(row.id);
      return {
        ...row,
        stock,
        galleryImages: extras?.galleryImages ?? [],
        nicheImageUrl: extras?.nicheImageUrl ?? null,
        flavors: extras?.flavors ?? [],
        flavorStocks,
        allowPackDiscount: extras?.allowPackDiscount ?? true,
      };
    });
    const now = Date.now();
    productsCache = {
      data: enriched,
      freshUntil: now + PRODUCTS_FRESH_TTL_MS,
      staleUntil: now + PRODUCTS_STALE_TTL_MS,
    };
    return enriched;
  })().finally(() => {
    productsInFlight = null;
  });

  return productsInFlight;
}

export async function getAllProducts(): Promise<ProductWithStock[]> {
  const now = Date.now();
  if (productsCache && now < productsCache.freshUntil) {
    return productsCache.data;
  }
  if (productsCache && now < productsCache.staleUntil && !process.env.VITEST) {
    void fetchProductsFromDb().catch(() => {});
    return productsCache.data;
  }
  return fetchProductsFromDb();
}

export async function getAdminProductsWithInventory(): Promise<AdminProductWithInventory[]> {
  const [list, accounting] = await Promise.all([getAllProducts(), getAccountingState()]);
  return list.map((p) => {
    const inv = accounting.inventory[String(p.id)];
    const hasExplicitCost = typeof inv?.costPrice === "number" && Number.isFinite(inv.costPrice);
    const costPrice = hasExplicitCost ? Math.max(0, inv!.costPrice!) : Math.round(p.price * 0.65);
    const isCostEstimated = hasExplicitCost ? Boolean(inv?.isCostEstimated) : true;
    return { ...p, costPrice, isCostEstimated };
  });
}

export async function getProducts(filters?: ProductFilters): Promise<ProductWithStock[]> {
  let list = await getAllProducts();

  if (filters?.search) {
    const q = filters.search.trim().toLowerCase();
    if (q) {
      list = list.filter((p) =>
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.colorway ? p.colorway.toLowerCase().includes(q) : false)
      );
    }
  }
  if (filters?.brands && filters.brands.length > 0) {
    const brandSet = new Set(filters.brands);
    list = list.filter((p) => brandSet.has(p.brand));
  }
  if (filters?.categories && filters.categories.length > 0) {
    const catSet = new Set(filters.categories);
    list = list.filter((p) => catSet.has(p.category));
  }
  if (filters?.minPrice !== undefined) {
    const min = filters.minPrice;
    list = list.filter((p) => p.price >= min);
  }
  if (filters?.maxPrice !== undefined) {
    const max = filters.maxPrice;
    list = list.filter((p) => p.price <= max);
  }

  const sorted = [...list];
  switch (filters?.sort) {
    case "newest":
      sorted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      break;
    case "price-asc":
      sorted.sort((a, b) => a.price - b.price);
      break;
    case "price-desc":
      sorted.sort((a, b) => b.price - a.price);
      break;
    case "rating":
      sorted.sort((a, b) => b.rating - a.rating);
      break;
    default:
      sorted.sort(
        (a, b) =>
          b.isBestSeller - a.isBestSeller ||
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      break;
  }

  return sorted;
}

export async function getProductBySlug(slug: string): Promise<ProductWithStock | undefined> {
  const all = await getAllProducts();
  const cached = all.find((p) => p.slug === slug);
  if (cached) return cached;

  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(products).where(eq(products.slug, slug)).limit(1);
  if (result.length === 0) return undefined;
  const [accounting, extrasMap] = await Promise.all([
    getAccountingState(),
    loadAllProductExtrasMap(),
  ]);
  const inv = accounting.inventory[String(result[0].id)];
  const extras = extrasMap.get(result[0].id);
  return {
    ...result[0],
    stock: typeof inv?.stock === "number" ? Math.max(0, Math.floor(inv.stock)) : 10,
    galleryImages: extras?.galleryImages ?? [],
    nicheImageUrl: extras?.nicheImageUrl ?? null,
    flavors: extras?.flavors ?? [],
    flavorStocks: inv?.flavorStocks ?? {},
    allowPackDiscount: extras?.allowPackDiscount ?? true,
  };
}

export async function getProductById(id: number): Promise<ProductWithStock | undefined> {
  const all = await getAllProducts();
  const cached = all.find((p) => p.id === id);
  if (cached) return cached;

  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(products).where(eq(products.id, id)).limit(1);
  if (result.length === 0) return undefined;
  const [accounting, extrasMap] = await Promise.all([
    getAccountingState(),
    loadAllProductExtrasMap(),
  ]);
  const inv = accounting.inventory[String(result[0].id)];
  const extras = extrasMap.get(result[0].id);
  return {
    ...result[0],
    stock: typeof inv?.stock === "number" ? Math.max(0, Math.floor(inv.stock)) : 10,
    galleryImages: extras?.galleryImages ?? [],
    nicheImageUrl: extras?.nicheImageUrl ?? null,
    flavors: extras?.flavors ?? [],
    flavorStocks: inv?.flavorStocks ?? {},
    allowPackDiscount: extras?.allowPackDiscount ?? true,
  };
}

export async function getBestSellers(): Promise<ProductWithStock[]> {
  const all = await getAllProducts();
  return all.filter((p) => p.isBestSeller === 1);
}

export async function getNewArrivals(): Promise<ProductWithStock[]> {
  const all = await getAllProducts();
  return all.filter((p) => p.isNew === 1);
}

// ============ Cart ============

export async function getCartItems(userId: number): Promise<(CartItem & { product: Product })[]> {
  const db = await getDb();
  if (!db) return [];

  const rows = await db
    .select({
      cartItem: cartItems,
      product: products,
    })
    .from(cartItems)
    .innerJoin(products, eq(cartItems.productId, products.id))
    .where(eq(cartItems.userId, userId));

  return rows.map((row) => ({
    ...row.cartItem,
    product: row.product,
  }));
}

export async function addToCart(userId: number, productId: number, size: string, quantity: number = 1): Promise<CartItem> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  // Check if item already exists with same size
  const existing = await db.select().from(cartItems).where(
    and(eq(cartItems.userId, userId), eq(cartItems.productId, productId), eq(cartItems.size, size))
  ).limit(1);

  if (existing.length > 0) {
    const updated = await db.update(cartItems)
      .set({ quantity: sql`${cartItems.quantity} + ${quantity}` })
      .where(eq(cartItems.id, existing[0].id));
    const after = await db.select().from(cartItems).where(eq(cartItems.id, existing[0].id)).limit(1);
    return after[0];
  }

  const result = await db.insert(cartItems).values({ userId, productId, size, quantity }).$returningId();
  const inserted = await db.select().from(cartItems).where(eq(cartItems.id, result[0].id)).limit(1);
  return inserted[0];
}

export async function updateCartItemQuantity(cartItemId: number, quantity: number, userId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;

  // Verify ownership
  const existing = await db.select().from(cartItems)
    .where(and(eq(cartItems.id, cartItemId), eq(cartItems.userId, userId)))
    .limit(1);
  if (existing.length === 0) throw new Error("Cart item not found or not owned by user");

  if (quantity <= 0) {
    await db.delete(cartItems).where(eq(cartItems.id, cartItemId));
  } else {
    await db.update(cartItems).set({ quantity }).where(eq(cartItems.id, cartItemId));
  }
}

export async function removeCartItem(cartItemId: number, userId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;

  // Verify ownership
  const existing = await db.select().from(cartItems)
    .where(and(eq(cartItems.id, cartItemId), eq(cartItems.userId, userId)))
    .limit(1);
  if (existing.length === 0) throw new Error("Cart item not found or not owned by user");

  await db.delete(cartItems).where(eq(cartItems.id, cartItemId));
}

export async function clearCart(userId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.delete(cartItems).where(eq(cartItems.userId, userId));
}

export async function getCartCount(userId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const result = await db.select({ count: sql<number>`SUM(${cartItems.quantity})` })
    .from(cartItems)
    .where(eq(cartItems.userId, userId));

  return result[0]?.count || 0;
}

// ============ Orders ============

export type EnrichedOrderItem = OrderItem & {
  unitCost?: number | null;
  unitsPerPack?: number | null;
};

export type OrderWithDetails = Order & {
  items: EnrichedOrderItem[];
  subtotal: number;
  shippingCost: number;
  actualCourierCost?: number;
  discountAmount: number;
  couponCode: string | null;
  paymentReceiptUrl?: string | null;
  paymentReference?: string | null;
};

export async function createOrder(
  userId: number,
  total: number,
  shipping: { name: string; phone: string; city: string; address: string; zip?: string; notes?: string },
  items: { productId: number; quantity: number; size: string; price: number; productName: string; imageUrl: string }[],
  paymentMethod: string = "cod",
  financials?: OrderFinancials,
  options?: { initialStatus?: Order["status"]; clearUserCart?: boolean }
): Promise<OrderWithDetails> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const orderResult = await db.insert(orders).values({
    userId,
    status: options?.initialStatus ?? "pending",
    total,
    shippingName: shipping.name,
    shippingPhone: shipping.phone,
    shippingCity: shipping.city,
    shippingAddress: shipping.address,
    shippingZip: shipping.zip || null,
    shippingNotes: shipping.notes || null,
    paymentMethod,
  }).$returningId();

  const orderId = orderResult[0].id;

  if (items.length > 0) {
    await db.insert(orderItems).values(
      items.map((item) => ({
        orderId,
        productId: item.productId,
        quantity: item.quantity,
        size: item.size,
        price: item.price,
        productName: item.productName,
        imageUrl: item.imageUrl,
      }))
    );
  }

  const resolvedFinancials: OrderFinancials =
    financials ??
    deriveFallbackFinancials(
      total,
      items.map((i, idx) => ({ id: idx, orderId, ...i }))
    );

  const postTasks: Promise<unknown>[] = [
    db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
    db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
    saveOrderFinancials(orderId, resolvedFinancials),
  ];
  if (options?.clearUserCart !== false) {
    postTasks.push(clearCart(userId));
  }
  const [orderRows, insertedItems] = (await Promise.all(postTasks)) as [Order[], OrderItem[], ...unknown[]];

  return {
    ...orderRows[0],
    items: enrichOrderItemsWithCosts(insertedItems, resolvedFinancials.itemCosts),
    ...resolvedFinancials,
  };
}

export async function getOrders(userId: number): Promise<OrderWithDetails[]> {
  const db = await getDb();
  if (!db) return [];

  const orderList = await db.select().from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt));

  if (orderList.length === 0) return [];

  const orderIds = orderList.map((o) => o.id);
  const [allItems, financialsMap] = await Promise.all([
    db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
    loadOrderFinancialsMap(orderIds),
  ]);
  const itemsByOrderId = new Map<number, OrderItem[]>();
  for (const item of allItems) {
    const bucket = itemsByOrderId.get(item.orderId);
    if (bucket) {
      bucket.push(item);
    } else {
      itemsByOrderId.set(item.orderId, [item]);
    }
  }

  return orderList.map((order) => {
    const items = itemsByOrderId.get(order.id) ?? [];
    const fin = financialsMap.get(order.id) ?? deriveFallbackFinancials(order.total, items);
    return {
      ...order,
      items: enrichOrderItemsWithCosts(items, fin.itemCosts),
      ...fin,
    };
  });
}

// ============ Admin Orders ============

export async function getPendingOrdersCount(): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const result = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(orders)
    .where(inArray(orders.status, ["pending", "awaiting_payment"]));
  return Number(result[0]?.count ?? 0);
}

export async function getAllOrders(): Promise<(OrderWithDetails & { userName: string | null })[]> {
  const db = await getDb();
  if (!db) return [];

  const orderList = await db.select()
    .from(orders)
    .leftJoin(users, eq(orders.userId, users.id))
    .orderBy(desc(orders.createdAt));

  if (orderList.length === 0) return [];

  const orderIds = orderList.map((row) => row.orders.id);
  const [allItems, financialsMap] = await Promise.all([
    db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
    loadOrderFinancialsMap(orderIds),
  ]);
  const itemsByOrderId = new Map<number, OrderItem[]>();
  for (const item of allItems) {
    const bucket = itemsByOrderId.get(item.orderId);
    if (bucket) {
      bucket.push(item);
    } else {
      itemsByOrderId.set(item.orderId, [item]);
    }
  }

  return orderList.map((row) => {
    const items = itemsByOrderId.get(row.orders.id) ?? [];
    const fin = financialsMap.get(row.orders.id) ?? deriveFallbackFinancials(row.orders.total, items);
    return {
      ...row.orders,
      items: enrichOrderItemsWithCosts(items, fin.itemCosts),
      ...fin,
      userName: row.users?.name ?? null,
    };
  });
}

export async function updateOrderStatus(orderId: number, status: Order["status"]): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  const existingRows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (existingRows.length === 0) return false;
  const previousStatus = existingRows[0].status;

  await db.update(orders)
    .set({ status })
    .where(eq(orders.id, orderId));

  // Automatically restore inventory & coupon usage when cancelling or returning an active order,
  // or re-deduct if an admin reactivates a previously cancelled/returned order.
  const isRestoredStatus = (s: Order["status"]) => s === "cancelled" || s === "returned";
  const wasRestored = isRestoredStatus(previousStatus);
  const nowRestored = isRestoredStatus(status);
  if (previousStatus !== status && wasRestored !== nowRestored) {
    const [items, finMap] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
      loadOrderFinancialsMap([orderId]),
    ]);
    const couponCode = finMap.get(orderId)?.couponCode;
    if (items.length > 0) {
      const stockPayload = items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        size: i.size,
        productName: i.productName,
      }));
      if (nowRestored) {
        await restoreStockForOrder(stockPayload, orderId);
        if (couponCode) await decrementCouponUsage(couponCode);
      } else {
        await deductStockForOrder(stockPayload, orderId);
        if (couponCode) await incrementCouponUsage(couponCode);
      }
    }
  }

  return true;
}

export async function updateOrderDetails(
  orderId: number,
  patch: {
    shippingName: string;
    shippingPhone: string;
    shippingCity: string;
    shippingAddress: string;
    shippingNotes?: string | null;
  }
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const cleanPhone = normalizeEgyptPhone(patch.shippingPhone) || patch.shippingPhone.trim();
  await db
    .update(orders)
    .set({
      shippingName: patch.shippingName.trim(),
      shippingPhone: cleanPhone,
      shippingCity: patch.shippingCity.trim(),
      shippingAddress: patch.shippingAddress.trim(),
      shippingNotes: patch.shippingNotes?.trim() || null,
    })
    .where(eq(orders.id, orderId));
  return true;
}

export async function replaceOrderItemsAndTotals(
  orderId: number,
  nextTotal: number,
  nextItems: Array<{
    productId: number;
    quantity: number;
    size: string;
    price: number;
    productName: string;
    imageUrl: string;
  }>,
  nextFinancials: OrderFinancials
): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  await db
    .update(orders)
    .set({ total: Math.max(0, Math.round(nextTotal)) })
    .where(eq(orders.id, orderId));
  await db.delete(orderItems).where(eq(orderItems.orderId, orderId));
  if (nextItems.length > 0) {
    await db.insert(orderItems).values(
      nextItems.map((item) => ({
        orderId,
        productId: item.productId,
        quantity: item.quantity,
        size: item.size,
        price: item.price,
        productName: item.productName,
        imageUrl: item.imageUrl,
      }))
    );
  }
  await saveOrderFinancials(orderId, nextFinancials);
  return true;
}

export async function getOrderById(
  orderId: number,
  userId: number,
  isAdmin: boolean = false
): Promise<OrderWithDetails | undefined> {
  const db = await getDb();
  if (!db) return undefined;

  const condition = isAdmin
    ? eq(orders.id, orderId)
    : and(eq(orders.id, orderId), eq(orders.userId, userId));

  const orderList = await db.select().from(orders)
    .where(condition)
    .limit(1);

  if (orderList.length === 0) return undefined;

  const [items, finMap] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, orderList[0].id)),
    loadOrderFinancialsMap([orderList[0].id]),
  ]);
  const fin = finMap.get(orderList[0].id) ?? deriveFallbackFinancials(orderList[0].total, items);
  return {
    ...orderList[0],
    items: enrichOrderItemsWithCosts(items, fin.itemCosts),
    ...fin,
  };
}

export async function getOrderByIdAndPhone(
  orderId: number,
  phone: string
): Promise<OrderWithDetails | undefined> {
  const db = await getDb();
  if (!db) return undefined;

  const normalizedPhone = normalizeEgyptPhone(phone);
  if (!normalizedPhone) return undefined;

  const orderList = await db.select().from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (orderList.length === 0) return undefined;
  const order = orderList[0];
  if (normalizeEgyptPhone(order.shippingPhone) !== normalizedPhone) {
    return undefined;
  }

  const [items, finMap] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
    loadOrderFinancialsMap([order.id]),
  ]);
  const fin = finMap.get(order.id) ?? deriveFallbackFinancials(order.total, items);
  // Omit raw banking receipt image URL on unauthenticated public tracking for privacy
  return {
    ...order,
    items: enrichOrderItemsWithCosts(items, fin.itemCosts),
    ...fin,
    paymentReceiptUrl: null,
  };
}

// ============ Admin Products ============

export type CreateProductInput = {
  name: string;
  brand: string;
  slug: string;
  description: string;
  price: number;
  compareAtPrice?: number | null;
  imageUrl: string;
  category: string;
  colorway?: string | null;
  nutritionFacts?: string | null;
  ingredients?: string | null;
  rating?: number;
  reviewCount?: number;
  isNew?: boolean;
  isBestSeller?: boolean;
};

export type UpdateProductInput = Partial<CreateProductInput>;

export async function createProduct(input: CreateProductInput): Promise<Product> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  let slug = input.slug.trim();
  const existingWithSlug = await getProductBySlug(slug);
  if (existingWithSlug) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const result = await db.insert(products).values({
    name: input.name,
    brand: input.brand,
    slug,
    description: input.description,
    price: input.price,
    compareAtPrice: input.compareAtPrice ?? null,
    imageUrl: input.imageUrl,
    category: input.category,
    colorway: input.colorway || null,
    nutritionFacts: input.nutritionFacts || null,
    ingredients: input.ingredients || null,
    rating: input.rating ?? 50,
    reviewCount: input.reviewCount ?? 0,
    isNew: input.isNew ? 1 : 0,
    isBestSeller: input.isBestSeller ? 1 : 0,
  }).$returningId();

  const inserted = await db.select().from(products).where(eq(products.id, result[0].id)).limit(1);
  invalidateProductsCache();
  return inserted[0];
}

export async function updateProduct(id: number, input: UpdateProductInput): Promise<Product | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const updateData: Record<string, unknown> = {};
  if (input.name !== undefined) updateData.name = input.name;
  if (input.brand !== undefined) updateData.brand = input.brand;
  if (input.slug !== undefined) {
    let nextSlug = input.slug.trim();
    const conflict = await getProductBySlug(nextSlug);
    if (conflict && conflict.id !== id) {
      nextSlug = `${nextSlug}-${id}`;
    }
    updateData.slug = nextSlug;
  }
  if (input.description !== undefined) updateData.description = input.description;
  if (input.price !== undefined) updateData.price = input.price;
  if (input.compareAtPrice !== undefined) updateData.compareAtPrice = input.compareAtPrice;
  if (input.imageUrl !== undefined) updateData.imageUrl = input.imageUrl;
  if (input.category !== undefined) updateData.category = input.category;
  if (input.colorway !== undefined) updateData.colorway = input.colorway;
  if (input.nutritionFacts !== undefined) updateData.nutritionFacts = input.nutritionFacts;
  if (input.ingredients !== undefined) updateData.ingredients = input.ingredients;
  if (input.rating !== undefined) updateData.rating = input.rating;
  if (input.reviewCount !== undefined) updateData.reviewCount = input.reviewCount;
  if (input.isNew !== undefined) updateData.isNew = input.isNew ? 1 : 0;
  if (input.isBestSeller !== undefined) updateData.isBestSeller = input.isBestSeller ? 1 : 0;

  if (Object.keys(updateData).length === 0) return undefined;

  await db.update(products).set(updateData).where(eq(products.id, id));
  invalidateProductsCache();

  const updated = await db.select().from(products).where(eq(products.id, id)).limit(1);
  return updated.length > 0 ? updated[0] : undefined;
}

export async function deleteProduct(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  await db.delete(products).where(eq(products.id, id));
  // Clean up orphaned relational inventory & extras so deleted products never skew capital valuation
  await withInventoryLock(async () => {
    const ready = await ensureRelationalAccountingReady();
    if (ready && _pool) {
      await _pool.execute(`DELETE FROM product_inventory WHERE productId = ?`, [id]).catch(() => {});
      await _pool.execute(`DELETE FROM product_extras WHERE productId = ?`, [id]).catch(() => {});
    }
  });
  invalidateProductsCache();
  return true;
}

// ============ Coupons ============

export async function getCoupons(): Promise<Coupon[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(coupons).orderBy(desc(coupons.createdAt));
}

export async function createCoupon(input: {
  code: string;
  discountPercent: number;
  maxUses?: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
  expiresAt?: Date;
}): Promise<Coupon> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(coupons).values({
    code: input.code.trim().toUpperCase(),
    discountPercent: input.discountPercent,
    maxUses: input.maxUses ?? null,
    minOrderAmount: input.minOrderAmount ?? null,
    maxDiscountAmount: input.maxDiscountAmount ?? null,
    expiresAt: input.expiresAt ?? null,
  }).$returningId();
  const inserted = await db.select().from(coupons).where(eq(coupons.id, result[0].id)).limit(1);
  return inserted[0];
}

export async function deleteCoupon(id: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  await db.delete(coupons).where(eq(coupons.id, id));
  return true;
}

export async function toggleCouponActive(id: number, isActive: boolean): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  await db
    .update(coupons)
    .set({ isActive: isActive ? 1 : 0 })
    .where(eq(coupons.id, id));
  return true;
}

export async function getActiveCoupon(code: string): Promise<Coupon | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(coupons)
    .where(and(eq(coupons.code, code.trim().toUpperCase()), eq(coupons.isActive, 1)))
    .limit(1);
  const coupon = rows[0];
  if (!coupon) return undefined;
  if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) return undefined;
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) return undefined;
  return coupon;
}

export async function incrementCouponUsage(code: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return true;
  const [res] = await db.update(coupons)
    .set({ usedCount: sql`${coupons.usedCount} + 1` })
    .where(and(
      eq(coupons.code, code.trim().toUpperCase()),
      eq(coupons.isActive, 1),
      sql`(${coupons.maxUses} IS NULL OR ${coupons.usedCount} < ${coupons.maxUses})`,
    ));
  const affected = (res as { affectedRows?: number } | undefined)?.affectedRows;
  return affected === undefined ? true : affected > 0;
}

export async function decrementCouponUsage(code: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db
    .update(coupons)
    .set({ usedCount: sql`GREATEST(0, ${coupons.usedCount} - 1)` })
    .where(eq(coupons.code, code.trim().toUpperCase()))
    .catch(() => {});
}

// ============ Admin Security ============

/**
 * Constant-time admin token verification to prevent timing side-channel attacks.
 * Admin secret is injected at runtime and must never be committed to source control.
 */
export function verifyAdminToken(token: string): boolean {
  const adminSecret = process.env.ADMIN_SECRET_TOKEN;
  if (!adminSecret || !token) return false;
  const a = crypto.createHash("sha256").update(token, "utf8").digest();
  const b = crypto.createHash("sha256").update(adminSecret, "utf8").digest();
  return crypto.timingSafeEqual(a, b);
}

export async function logAdminAccess(params: {
  userId?: number | null;
  ipAddress?: string;
  userAgent?: string;
  success: boolean;
  reason: string;
}): Promise<void> {
  const db = await getDb();
  if (!db) return;

  try {
    await db.insert(adminAccessLogs).values({
      userId: params.userId || null,
      ipAddress: params.ipAddress || null,
      userAgent: params.userAgent || null,
      success: params.success ? 1 : 0,
      reason: params.reason,
    });
  } catch (error) {
    console.warn("[Admin] Failed to log access attempt:", error);
  }
}

export async function getRecentAdminAttempts(limit: number = 50): Promise<AdminAccessLog[]> {
  const db = await getDb();
  if (!db) return [];

  return db.select().from(adminAccessLogs)
    .orderBy(desc(adminAccessLogs.createdAt))
    .limit(limit);
}

/** Check if there have been too many failed attempts from this IP in the last 15 minutes */
export async function getFailedAttemptsCount(ipAddress: string, minutes: number = 15): Promise<number> {
  const db = await getDb();
  if (!db) return 0;

  const cutoff = new Date(Date.now() - minutes * 60 * 1000);

  const result = await db.select({ count: sql<number>`COUNT(*)` })
    .from(adminAccessLogs)
    .where(
      and(
        eq(adminAccessLogs.ipAddress, ipAddress),
        eq(adminAccessLogs.success, 0),
        sql`${adminAccessLogs.createdAt} > ${cutoff}`,
      )
    );

  return result[0]?.count || 0;
}

// ============ Settings ============

function fetchSettingsFromDb(): Promise<Record<string, string>> {
  if (settingsInFlight) return settingsInFlight;

  settingsInFlight = (async () => {
    const db = await getDb();
    if (!db) return settingsCache?.data ?? {};
    const rows = await db.select().from(settings);
    const result: Record<string, string> = {};
    for (const row of rows) {
      result[row.key] = row.value;
    }
    const now = Date.now();
    settingsCache = {
      data: result,
      freshUntil: now + SETTINGS_FRESH_TTL_MS,
      staleUntil: now + SETTINGS_STALE_TTL_MS,
    };
    return result;
  })().finally(() => {
    settingsInFlight = null;
  });

  return settingsInFlight;
}

export async function getSettings(): Promise<Record<string, string>> {
  const now = Date.now();
  if (settingsCache && now < settingsCache.freshUntil) {
    return settingsCache.data;
  }
  if (settingsCache && now < settingsCache.staleUntil && !process.env.VITEST) {
    void fetchSettingsFromDb().catch(() => {});
    return settingsCache.data;
  }
  return fetchSettingsFromDb();
}

export function warmStoreCaches(): void {
  if (process.env.VITEST) return;
  void Promise.all([getSettings(), getAllProducts()]).catch((err) => {
    console.warn("[Cache] Initial store cache warmup skipped:", err);
  });
}

export async function getPublicBootstrapSnapshot(timeoutMs = 900) {
  const load = async () => {
    const [allProducts, s] = await Promise.all([getAllProducts(), getSettings()]);
    return {
      products: allProducts,
      paymentInfo: {
        instapayNumber: s["instapay_number"] || "",
        vodafoneCashNumber: s["vodafone_cash_number"] || "",
        storeName: s["store_name"] || "SOLE Nutrition",
        whatsappNumber: s["whatsapp_number"] || "",
        supportEmail: s["support_email"] || "",
        socialInstagram: s["social_instagram"] || "",
        socialFacebook: s["social_facebook"] || "",
        socialTiktok: s["social_tiktok"] || "",
        socialYoutube: s["social_youtube"] || "",
        socialTelegram: s["social_telegram"] || "",
      },
      storeConfig: {
        freeShippingThreshold: parseInt(s["free_shipping_threshold"] || "500", 10),
        shippingFee: parseInt(s["shipping_fee"] || "50", 10),
        shippingFeeDelta: parseInt(s["shipping_fee_delta"] || "65", 10),
        shippingFeeUpper: parseInt(s["shipping_fee_upper"] || "85", 10),
      },
      homeConfig: parseHomeLayoutConfig(s["home_layout_config"]),
      ts: Date.now(),
    };
  };

  if (productsCache && settingsCache) {
    return load();
  }

  return Promise.race([
    load(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]).catch(() => null);
}

export async function getSetting(key: string): Promise<string | null> {
  const all = await getSettings();
  return all[key] ?? null;
}

export async function updateSetting(key: string, value: string): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  await db.insert(settings).values({ key, value }).onDuplicateKeyUpdate({
    set: { value },
  });
  invalidateSettingsCache();
  return true;
}

export async function updateMultipleSettings(pairs: { key: string; value: string }[]): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;

  await Promise.all(
    pairs.map(({ key, value }) =>
      db
        .insert(settings)
        .values({ key, value })
        .onDuplicateKeyUpdate({ set: { value } })
    )
  );
  invalidateSettingsCache();
  return true;
}

// ============ Inventory & Accounting Stock Deduction ============

export type InventoryRecord = {
  costPrice?: number;
  stock?: number;
  isCostEstimated?: boolean;
  flavorStocks?: Record<string, number>;
};

export type InventoryMovementRecord = {
  id: number;
  productId: number;
  productName: string;
  delta: number;
  stockBefore: number;
  stockAfter: number;
  reason: "manual_adjust" | "order_sale" | "order_cancel" | "product_create";
  note: string;
  createdAt: Date;
};

export type AccountingState = {
  openingCapital: number;
  inventory: Record<string, InventoryRecord>;
  expenses: { id: string; title: string; amount: number; date: string; category?: string }[];
  resetAt?: string | null;
  capitalBaseline?: AccountingCapitalBaseline | null;
};

const ACCOUNTING_KEY = "accounting_inventory_v1";
const OPENING_CAPITAL_KEY = "accounting_opening_capital";
const ACCOUNTING_RESET_AT_KEY = "accounting_reset_at";
const CAPITAL_BASELINE_KEY = "accounting_capital_baseline";
const ACCOUNTING_MIGRATED_KEY = "accounting_migrated_v2";

function parseCapitalBaseline(raw: unknown): AccountingCapitalBaseline | null {
  if (!raw) return null;
  try {
    const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== "object") return null;
    const o = obj as Record<string, unknown>;
    return {
      productsCount: Math.max(0, Math.floor(Number(o.productsCount ?? 0) || 0)),
      totalUnits: Math.max(0, Math.floor(Number(o.totalUnits ?? 0) || 0)),
      inventoryCostValue: Math.max(0, Math.round(Number(o.inventoryCostValue ?? 0) || 0)),
      addedStockCapital: Math.max(0, Math.round(Number(o.addedStockCapital ?? 0) || 0)),
      addedUnitsCount: Math.max(0, Math.floor(Number(o.addedUnitsCount ?? 0) || 0)),
      addedProductsCount: Math.max(0, Math.floor(Number(o.addedProductsCount ?? 0) || 0)),
      startedAt:
        typeof o.startedAt === "string" && o.startedAt.trim()
          ? o.startedAt.trim()
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
let inventoryMovementsTableReady = false;
let relationalAccountingReady = false;

function parseFlavorStocksJson(raw: unknown): Record<string, number> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const name = k.trim();
      const num = Number(v);
      if (name && Number.isFinite(num)) {
        clean[name] = Math.max(0, Math.floor(num));
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function sanitizeFlavorStocks(raw?: Record<string, number> | null): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    const name = k.trim();
    const num = Number(v);
    if (name && Number.isFinite(num)) {
      clean[name] = Math.max(0, Math.floor(num));
    }
  }
  return clean;
}

async function ensureRelationalAccountingReady(): Promise<boolean> {
  if (relationalAccountingReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS product_inventory (
        productId INT NOT NULL PRIMARY KEY,
        stock INT NOT NULL DEFAULT 10,
        costPrice INT NOT NULL DEFAULT 0,
        isCostEstimated TINYINT NOT NULL DEFAULT 0,
        flavorStocksJson TEXT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS accounting_expenses (
        id VARCHAR(64) NOT NULL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        amount INT NOT NULL,
        expenseDate VARCHAR(32) NOT NULL,
        category VARCHAR(100) NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_acc_exp_date (expenseDate)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);

    // One-time zero-data-loss migration from legacy settings['accounting_inventory_v1'] JSON blob
    const [migRows] = await _pool.execute(
      `SELECT \`value\` FROM settings WHERE \`key\` = ? LIMIT 1`,
      [ACCOUNTING_MIGRATED_KEY]
    );
    const alreadyMigrated =
      Array.isArray(migRows) &&
      migRows.length > 0 &&
      String((migRows[0] as Record<string, unknown>).value ?? "") === "1";

    if (!alreadyMigrated) {
      const [legacyRows] = await _pool.execute(
        `SELECT \`value\` FROM settings WHERE \`key\` = ? LIMIT 1`,
        [ACCOUNTING_KEY]
      );
      if (Array.isArray(legacyRows) && legacyRows.length > 0) {
        const legacyRaw = String((legacyRows[0] as Record<string, unknown>).value ?? "");
        const legacy = parseAccountingRaw(legacyRaw);

        // 1. Migrate openingCapital
        await _pool.execute(
          `INSERT INTO settings (\`key\`, \`value\`) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE \`value\` = \`value\``,
          [OPENING_CAPITAL_KEY, String(Math.max(0, Math.round(legacy.openingCapital || 0)))]
        );

        // 2. Migrate every product inventory entry
        for (const [pidStr, rec] of Object.entries(legacy.inventory)) {
          const pid = Number(pidStr);
          if (!Number.isFinite(pid) || pid <= 0) continue;
          const stock = typeof rec?.stock === "number" ? Math.max(0, Math.floor(rec.stock)) : 10;
          const costPrice = typeof rec?.costPrice === "number" ? Math.max(0, Math.round(rec.costPrice)) : 0;
          const isEst = rec?.isCostEstimated ? 1 : 0;
          const flavorJson =
            rec?.flavorStocks && Object.keys(rec.flavorStocks).length > 0
              ? JSON.stringify(sanitizeFlavorStocks(rec.flavorStocks))
              : null;
          await _pool.execute(
            `INSERT IGNORE INTO product_inventory (productId, stock, costPrice, isCostEstimated, flavorStocksJson)
             VALUES (?, ?, ?, ?, ?)`,
            [pid, stock, costPrice, isEst, flavorJson]
          );
        }

        // 3. Migrate every operating expense
        for (const exp of legacy.expenses) {
          if (!exp?.id || !exp?.title) continue;
          await _pool.execute(
            `INSERT IGNORE INTO accounting_expenses (id, title, amount, expenseDate, category)
             VALUES (?, ?, ?, ?, ?)`,
            [
              String(exp.id).slice(0, 64),
              String(exp.title).slice(0, 255),
              Math.max(0, Math.round(Number(exp.amount) || 0)),
              String(exp.date || new Date().toISOString().slice(0, 10)).slice(0, 32),
              exp.category ? String(exp.category).slice(0, 100) : null,
            ]
          );
        }
      }

      await _pool.execute(
        `INSERT INTO settings (\`key\`, \`value\`) VALUES (?, '1')
         ON DUPLICATE KEY UPDATE \`value\` = '1'`,
        [ACCOUNTING_MIGRATED_KEY]
      );
      invalidateSettingsCache();
    }

    relationalAccountingReady = true;
    return true;
  } catch (err) {
    console.warn("[Accounting] Failed to ensure relational tables:", err);
    return false;
  }
}

async function ensureInventoryMovementsTable(): Promise<boolean> {
  if (inventoryMovementsTableReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS inventory_movements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        productId INT NOT NULL,
        productName VARCHAR(200) NOT NULL,
        delta INT NOT NULL,
        stockBefore INT NOT NULL,
        stockAfter INT NOT NULL,
        reason VARCHAR(32) NOT NULL,
        note VARCHAR(255) NOT NULL DEFAULT '',
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_inv_mov_created (createdAt),
        INDEX idx_inv_mov_product (productId)
      )
    `);
    inventoryMovementsTableReady = true;
    return true;
  } catch (err) {
    console.warn("[InventoryLog] Failed to ensure table:", err);
    return false;
  }
}

async function recordInventoryMovements(
  entries: Array<{
    productId: number;
    productName?: string;
    delta: number;
    stockBefore: number;
    stockAfter: number;
    reason: InventoryMovementRecord["reason"];
    note?: string;
  }>
): Promise<void> {
  const meaningful = entries.filter((e) => e.delta !== 0);
  if (meaningful.length === 0) return;
  try {
    const ready = await ensureInventoryMovementsTable();
    if (!ready || !_pool) return;

    // Resolve product names if omitted
    const allProds = await getAllProducts().catch(() => []);
    const nameById = new Map(allProds.map((p) => [p.id, p.name]));

    for (const e of meaningful) {
      const resolvedName = (e.productName || nameById.get(e.productId) || `منتج #${e.productId}`).slice(0, 200);
      await _pool.execute(
        `INSERT INTO inventory_movements (productId, productName, delta, stockBefore, stockAfter, reason, note)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          e.productId,
          resolvedName,
          Math.trunc(e.delta),
          Math.max(0, Math.trunc(e.stockBefore)),
          Math.max(0, Math.trunc(e.stockAfter)),
          e.reason,
          (e.note || "").slice(0, 255),
        ]
      );
    }
  } catch (err) {
    console.warn("[InventoryLog] Failed to record movement:", err);
  }
}

export async function getInventoryMovements(limit = 120): Promise<InventoryMovementRecord[]> {
  try {
    const ready = await ensureInventoryMovementsTable();
    if (!ready || !_pool) return [];
    const safeLimit = Math.max(1, Math.min(400, Math.floor(limit)));
    const [rows] = await _pool.query(
      `SELECT id, productId, productName, delta, stockBefore, stockAfter, reason, note, createdAt
       FROM inventory_movements
       ORDER BY id DESC
       LIMIT ${safeLimit}`
    );
    if (!Array.isArray(rows)) return [];
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      id: Number(r.id),
      productId: Number(r.productId),
      productName: String(r.productName ?? ""),
      delta: Number(r.delta ?? 0),
      stockBefore: Number(r.stockBefore ?? 0),
      stockAfter: Number(r.stockAfter ?? 0),
      reason: (String(r.reason ?? "manual_adjust") as InventoryMovementRecord["reason"]),
      note: String(r.note ?? ""),
      createdAt: r.createdAt instanceof Date ? r.createdAt : new Date(String(r.createdAt ?? Date.now())),
    }));
  } catch (err) {
    console.warn("[InventoryLog] Failed to load movements:", err);
    return [];
  }
}

function parseAccountingRaw(raw?: string | null): AccountingState {
  const defaults: AccountingState = {
    openingCapital: 0,
    inventory: {},
    expenses: [],
    resetAt: null,
    capitalBaseline: null,
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<AccountingState>;
    return {
      openingCapital: typeof parsed.openingCapital === "number" ? parsed.openingCapital : 0,
      inventory: parsed.inventory && typeof parsed.inventory === "object" ? parsed.inventory : {},
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      resetAt: typeof parsed.resetAt === "string" && parsed.resetAt.trim() ? parsed.resetAt.trim() : null,
      capitalBaseline: parseCapitalBaseline(parsed.capitalBaseline),
    };
  } catch {
    return defaults;
  }
}

/**
 * Reads live accounting state directly from relational tables (`product_inventory`,
 * `accounting_expenses`, and `settings['accounting_opening_capital']`) with zero 64KB limit.
 */
async function getFreshAccountingState(): Promise<AccountingState> {
  const ready = await ensureRelationalAccountingReady();
  if (!ready || !_pool) {
    const raw = await getSetting(ACCOUNTING_KEY);
    return parseAccountingRaw(raw);
  }
  try {
    const [[capRows], [resetRows], [baselineRows], [invRows], [expRows]] = await Promise.all([
      _pool.execute(`SELECT \`value\` FROM settings WHERE \`key\` = ? LIMIT 1`, [OPENING_CAPITAL_KEY]),
      _pool.execute(`SELECT \`value\` FROM settings WHERE \`key\` = ? LIMIT 1`, [ACCOUNTING_RESET_AT_KEY]),
      _pool.execute(`SELECT \`value\` FROM settings WHERE \`key\` = ? LIMIT 1`, [CAPITAL_BASELINE_KEY]),
      _pool.query(
        `SELECT productId, stock, costPrice, isCostEstimated, flavorStocksJson FROM product_inventory`
      ),
      _pool.query(
        `SELECT id, title, amount, expenseDate, category FROM accounting_expenses ORDER BY expenseDate DESC, createdAt DESC`
      ),
    ]);

    const openingCapital =
      Array.isArray(capRows) && capRows.length > 0
        ? Math.max(0, Math.round(Number((capRows[0] as Record<string, unknown>).value ?? 0) || 0))
        : 0;
    const resetAtRaw =
      Array.isArray(resetRows) && resetRows.length > 0
        ? String((resetRows[0] as Record<string, unknown>).value ?? "").trim()
        : "";
    const resetAt = resetAtRaw || null;
    const baselineRaw =
      Array.isArray(baselineRows) && baselineRows.length > 0
        ? (baselineRows[0] as Record<string, unknown>).value
        : null;
    const capitalBaseline = parseCapitalBaseline(baselineRaw);

    const inventory: Record<string, InventoryRecord> = {};
    if (Array.isArray(invRows)) {
      for (const r of invRows as Array<Record<string, unknown>>) {
        const pid = Number(r.productId);
        if (!Number.isFinite(pid)) continue;
        const flavorStocks = parseFlavorStocksJson(r.flavorStocksJson);
        const costVal = Number(r.costPrice ?? 0);
        inventory[String(pid)] = {
          stock: Math.max(0, Math.floor(Number(r.stock ?? 0))),
          ...(costVal > 0 ? { costPrice: Math.round(costVal) } : {}),
          isCostEstimated: Number(r.isCostEstimated ?? 0) === 1,
          ...(Object.keys(flavorStocks).length > 0 ? { flavorStocks } : {}),
        };
      }
    }

    const expenses: AccountingState["expenses"] = [];
    if (Array.isArray(expRows)) {
      for (const r of expRows as Array<Record<string, unknown>>) {
        expenses.push({
          id: String(r.id ?? ""),
          title: String(r.title ?? ""),
          amount: Math.max(0, Math.round(Number(r.amount ?? 0))),
          date: String(r.expenseDate ?? ""),
          ...(typeof r.category === "string" && r.category.trim() ? { category: r.category.trim() } : {}),
        });
      }
    }

    return { openingCapital, inventory, expenses, resetAt, capitalBaseline };
  } catch (err) {
    console.warn("[Accounting] Relational read fallback:", err);
    const raw = await getSetting(ACCOUNTING_KEY);
    return parseAccountingRaw(raw);
  }
}

export async function getAccountingState(): Promise<AccountingState> {
  return getFreshAccountingState();
}

let inventoryMutex: Promise<unknown> = Promise.resolve();

function withInventoryLock<T>(task: () => Promise<T>): Promise<T> {
  const run = inventoryMutex.then(task, task);
  inventoryMutex = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function saveAccountingState(state: AccountingState): Promise<boolean> {
  return withInventoryLock(async () => {
    const ready = await ensureRelationalAccountingReady();
    if (!ready || !_pool) {
      const ok = await updateSetting(ACCOUNTING_KEY, JSON.stringify(state));
      invalidateProductsCache();
      return ok;
    }

    await updateSetting(
      OPENING_CAPITAL_KEY,
      String(Math.max(0, Math.round(Number.isFinite(state.openingCapital) ? state.openingCapital : 0)))
    );

    for (const [pidStr, rec] of Object.entries(state.inventory || {})) {
      const pid = Number(pidStr);
      if (!Number.isFinite(pid) || pid <= 0) continue;
      const flavorStocks = sanitizeFlavorStocks(rec?.flavorStocks);
      const hasFlavors = Object.keys(flavorStocks).length > 0;
      const stock = hasFlavors
        ? Object.values(flavorStocks).reduce((s, n) => s + n, 0)
        : Math.max(0, Math.floor(Number(rec?.stock ?? 10)));
      const costPrice = Math.max(0, Math.round(Number(rec?.costPrice ?? 0)));
      const isEst = rec?.isCostEstimated ? 1 : 0;
      await _pool.execute(
        `INSERT INTO product_inventory (productId, stock, costPrice, isCostEstimated, flavorStocksJson)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           stock = VALUES(stock),
           costPrice = VALUES(costPrice),
           isCostEstimated = VALUES(isCostEstimated),
           flavorStocksJson = VALUES(flavorStocksJson)`,
        [pid, stock, costPrice, isEst, hasFlavors ? JSON.stringify(flavorStocks) : null]
      );
    }

    // Sync expenses table
    await _pool.execute(`DELETE FROM accounting_expenses`);
    for (const exp of state.expenses || []) {
      if (!exp?.id || !exp?.title) continue;
      await _pool.execute(
        `INSERT INTO accounting_expenses (id, title, amount, expenseDate, category)
         VALUES (?, ?, ?, ?, ?)`,
        [
          String(exp.id).slice(0, 64),
          String(exp.title).slice(0, 255),
          Math.max(0, Math.round(Number(exp.amount) || 0)),
          String(exp.date || new Date().toISOString().slice(0, 10)).slice(0, 32),
          exp.category ? String(exp.category).slice(0, 100) : null,
        ]
      );
    }

    invalidateProductsCache();
    return true;
  });
}

export async function updateOpeningCapital(openingCapital: number): Promise<AccountingState> {
  return withInventoryLock(async () => {
    const clean = Math.max(0, Math.round(Number.isFinite(openingCapital) ? openingCapital : 0));
    const ready = await ensureRelationalAccountingReady();
    if (ready) {
      await updateSetting(OPENING_CAPITAL_KEY, String(clean));
      return getFreshAccountingState();
    }
    const state = await getFreshAccountingState();
    state.openingCapital = clean;
    await updateSetting(ACCOUNTING_KEY, JSON.stringify(state));
    return state;
  });
}

/**
 * Completely resets the store's accounting cycle from scratch and recalculates
 * all currently existing products' inventory quantities, unit costs, retail/cost
 * valuation, and fresh opening capital so the store starts with clean 0-based P&L.
 */
export async function resetAccountingFromCatalog(options?: {
  recalculateCostsFromPrices?: boolean;
  clearSuppliersLedger?: boolean;
  openingCapitalMode?: "inventory_cost" | "zero" | "custom";
  customOpeningCapital?: number;
}): Promise<{
  state: AccountingState;
  summary: {
    productsCount: number;
    totalUnits: number;
    totalInventoryCostValue: number;
    totalInventoryRetailValue: number;
    expectedGrossProfit: number;
    openingCapital: number;
    resetAt: string;
  };
}> {
  return withInventoryLock(async () => {
    const currentState = await getFreshAccountingState();
    const catalog = await getAllProducts();
    const resetAt = new Date().toISOString();
    const recalcCosts = Boolean(options?.recalculateCostsFromPrices);
    const clearSuppliers = options?.clearSuppliersLedger !== false;

    const freshInventory: Record<string, InventoryRecord> = {};
    let totalUnits = 0;
    let totalInventoryCostValue = 0;
    let totalInventoryRetailValue = 0;

    for (const p of catalog) {
      const prev = currentState.inventory[String(p.id)];
      const flavorStocks = sanitizeFlavorStocks(prev?.flavorStocks);
      const hasFlavors = Object.keys(flavorStocks).length > 0;
      const stock = hasFlavors
        ? Object.values(flavorStocks).reduce((s, n) => s + n, 0)
        : typeof prev?.stock === "number" && Number.isFinite(prev.stock)
          ? Math.max(0, Math.floor(prev.stock))
          : Math.max(0, Math.floor(p.stock ?? 10));

      const estimatedCost = Math.max(0, Math.round(p.price * 0.65));
      const hasExistingCost =
        !recalcCosts &&
        typeof prev?.costPrice === "number" &&
        Number.isFinite(prev.costPrice) &&
        prev.costPrice > 0;
      const costPrice = hasExistingCost ? Math.round(prev!.costPrice!) : estimatedCost;
      const isCostEstimated = hasExistingCost ? Boolean(prev?.isCostEstimated) : true;

      freshInventory[String(p.id)] = {
        stock,
        costPrice,
        isCostEstimated,
        ...(hasFlavors ? { flavorStocks } : {}),
      };

      totalUnits += stock;
      totalInventoryCostValue += stock * costPrice;
      totalInventoryRetailValue += stock * p.price;
    }

    const openingCapital =
      options?.openingCapitalMode === "zero"
        ? 0
        : options?.openingCapitalMode === "custom" &&
            typeof options.customOpeningCapital === "number" &&
            Number.isFinite(options.customOpeningCapital)
          ? Math.max(0, Math.round(options.customOpeningCapital))
          : totalInventoryCostValue;

    const ready = await ensureRelationalAccountingReady();
    if (ready && _pool) {
      // 1) Clear old expenses & orphan inventory rows, then write freshly recalculated catalog inventory
      await _pool.execute(`DELETE FROM accounting_expenses`);
      await _pool.execute(`DELETE FROM product_inventory`);

      for (const p of catalog) {
        const rec = freshInventory[String(p.id)];
        const hasFlavors = Boolean(rec.flavorStocks && Object.keys(rec.flavorStocks).length > 0);
        await _pool.execute(
          `INSERT INTO product_inventory (productId, stock, costPrice, isCostEstimated, flavorStocksJson)
           VALUES (?, ?, ?, ?, ?)`,
          [
            p.id,
            rec.stock ?? 0,
            rec.costPrice ?? 0,
            rec.isCostEstimated ? 1 : 0,
            hasFlavors ? JSON.stringify(rec.flavorStocks) : null,
          ]
        );
      }

      // 2) Clear old inventory movement audit log & write clean fresh opening-balance snapshots
      await ensureInventoryMovementsTable().catch(() => {});
      await _pool.execute(`DELETE FROM inventory_movements`).catch(() => {});
      for (const p of catalog) {
        const rec = freshInventory[String(p.id)];
        await _pool
          .execute(
            `INSERT INTO inventory_movements (productId, productName, delta, stockBefore, stockAfter, reason, note)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              p.id,
              p.name.slice(0, 200),
              rec.stock ?? 0,
              0,
              rec.stock ?? 0,
              "product_create",
              "رصيد افتتاحي بعد تصفير وإعادة حساب الحسابات",
            ]
          )
          .catch(() => {});
      }

      // 3) Optionally reset supplier invoices, batches, and supplier balances for a 100% clean slate
      if (clearSuppliers) {
        await _pool.execute(`DELETE FROM purchase_invoices`).catch(() => {});
        await _pool.execute(`DELETE FROM product_batches`).catch(() => {});
        await _pool.execute(`UPDATE suppliers SET totalPurchased = 0, totalPaid = 0`).catch(() => {});
      }

      // 4) Persist new opening capital, accounting cycle reset timestamp & fresh capital baseline
      const freshBaseline: AccountingCapitalBaseline = {
        productsCount: catalog.length,
        totalUnits,
        inventoryCostValue: totalInventoryCostValue,
        addedStockCapital: 0,
        addedUnitsCount: 0,
        addedProductsCount: 0,
        startedAt: resetAt,
      };
      await updateSetting(OPENING_CAPITAL_KEY, String(openingCapital));
      await updateSetting(ACCOUNTING_RESET_AT_KEY, resetAt);
      await updateSetting(CAPITAL_BASELINE_KEY, JSON.stringify(freshBaseline));
      invalidateProductsCache();
      const fresh = await getFreshAccountingState();
      return {
        state: fresh,
        summary: {
          productsCount: catalog.length,
          totalUnits,
          totalInventoryCostValue,
          totalInventoryRetailValue,
          expectedGrossProfit: Math.max(0, totalInventoryRetailValue - totalInventoryCostValue),
          openingCapital,
          resetAt,
        },
      };
    }

    // Legacy JSON fallback
    const freshBaseline: AccountingCapitalBaseline = {
      productsCount: catalog.length,
      totalUnits,
      inventoryCostValue: totalInventoryCostValue,
      addedStockCapital: 0,
      addedUnitsCount: 0,
      addedProductsCount: 0,
      startedAt: resetAt,
    };
    const nextState: AccountingState = {
      openingCapital,
      inventory: freshInventory,
      expenses: [],
      resetAt,
      capitalBaseline: freshBaseline,
    };
    await updateSetting(ACCOUNTING_KEY, JSON.stringify(nextState));
    invalidateProductsCache();
    return {
      state: nextState,
      summary: {
        productsCount: catalog.length,
        totalUnits,
        totalInventoryCostValue,
        totalInventoryRetailValue,
        expectedGrossProfit: Math.max(0, totalInventoryRetailValue - totalInventoryCostValue),
        openingCapital,
        resetAt,
      },
    };
  });
}

/**
 * Wipes all test orders & order items before production launch, resets AUTO_INCREMENT to #1,
 * optionally restores stock from deleted active orders, resets coupon usage counts, and clears test carts.
 */
export async function resetAllOrdersForLaunch(options?: {
  restoreStockFromOrders?: boolean;
  resetCouponUsage?: boolean;
  clearCarts?: boolean;
}): Promise<{
  deletedOrdersCount: number;
  restoredUnitsCount: number;
  resetCouponsCount: boolean;
  clearedCarts: boolean;
}> {
  const db = await getDb();
  if (!db) {
    throw new Error("قاعدة البيانات غير متاحة حالياً");
  }

  const restoreStock = Boolean(options?.restoreStockFromOrders);
  const resetCoupons = options?.resetCouponUsage !== false;
  const clearCarts = options?.clearCarts !== false;

  const existingOrders = await getAllOrders();
  const deletedOrdersCount = existingOrders.length;
  let restoredUnitsCount = 0;

  if (restoreStock && existingOrders.length > 0) {
    const activeToRestore = existingOrders.filter(
      (o) => o.status !== "cancelled" && o.status !== "returned"
    );
    const itemsToRestore: Array<{
      productId: number;
      quantity: number;
      size: string;
      productName: string;
    }> = [];
    for (const ord of activeToRestore) {
      for (const it of ord.items) {
        itemsToRestore.push({
          productId: it.productId,
          quantity: it.quantity,
          size: it.size,
          productName: it.productName,
        });
        restoredUnitsCount += it.quantity * getPackUnits(it.size);
      }
    }
    if (itemsToRestore.length > 0) {
      await restoreStockForOrder(itemsToRestore);
    }
  }

  await withInventoryLock(async () => {
    if (_pool) {
      await _pool.execute(`DELETE FROM order_items`);
      await _pool.execute(`DELETE FROM orders`);
      await _pool.execute(`ALTER TABLE order_items AUTO_INCREMENT = 1`).catch(() => {});
      await _pool.execute(`ALTER TABLE orders AUTO_INCREMENT = 1`).catch(() => {});
      if (resetCoupons) {
        await _pool.execute(`UPDATE coupons SET usedCount = 0`).catch(() => {});
      }
      if (clearCarts) {
        await _pool.execute(`DELETE FROM cart_items`).catch(() => {});
      }
    } else {
      await db.delete(orderItems);
      await db.delete(orders);
      if (resetCoupons) {
        await db.update(coupons).set({ usedCount: 0 });
      }
      if (clearCarts) {
        await db.delete(cartItems);
      }
    }
    invalidateProductsCache();
  });

  return {
    deletedOrdersCount,
    restoredUnitsCount,
    resetCouponsCount: resetCoupons,
    clearedCarts: clearCarts,
  };
}

export async function addAccountingExpense(input: {
  title: string;
  amount: number;
  date: string;
  category?: string;
}): Promise<AccountingState> {
  return withInventoryLock(async () => {
    const entry = {
      id: `exp_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
      title: input.title.trim().slice(0, 160),
      amount: Math.max(1, Math.round(input.amount)),
      date: input.date.trim() || new Date().toISOString().slice(0, 10),
      ...(input.category?.trim() ? { category: input.category.trim().slice(0, 60) } : {}),
    };
    const ready = await ensureRelationalAccountingReady();
    if (ready && _pool) {
      await _pool.execute(
        `INSERT INTO accounting_expenses (id, title, amount, expenseDate, category)
         VALUES (?, ?, ?, ?, ?)`,
        [entry.id, entry.title, entry.amount, entry.date, entry.category ?? null]
      );
      return getFreshAccountingState();
    }
    const state = await getFreshAccountingState();
    state.expenses = [entry, ...state.expenses];
    await updateSetting(ACCOUNTING_KEY, JSON.stringify(state));
    return state;
  });
}

export async function deleteAccountingExpense(expenseId: string): Promise<AccountingState> {
  return withInventoryLock(async () => {
    const ready = await ensureRelationalAccountingReady();
    if (ready && _pool) {
      await _pool.execute(`DELETE FROM accounting_expenses WHERE id = ?`, [expenseId]);
      return getFreshAccountingState();
    }
    const state = await getFreshAccountingState();
    state.expenses = state.expenses.filter((ex) => ex.id !== expenseId);
    await updateSetting(ACCOUNTING_KEY, JSON.stringify(state));
    return state;
  });
}

export async function setProductInventory(
  productId: number,
  patch: {
    stock?: number;
    costPrice?: number;
    isCostEstimated?: boolean;
    flavorStocks?: Record<string, number>;
    reason?: InventoryMovementRecord["reason"];
    note?: string;
    productName?: string;
  }
): Promise<{ stock: number; costPrice?: number; flavorStocks?: Record<string, number> }> {
  return withInventoryLock(async () => {
    const ready = await ensureRelationalAccountingReady();
    const state = await getFreshAccountingState();
    const key = String(productId);
    const current = state.inventory[key] ?? {};
    const prevStock = typeof current.stock === "number" ? current.stock : 10;
    const next: InventoryRecord = { ...current };

    if (patch.flavorStocks !== undefined) {
      const cleanedFlavors = sanitizeFlavorStocks(patch.flavorStocks);
      next.flavorStocks = cleanedFlavors;
      if (Object.keys(cleanedFlavors).length > 0) {
        next.stock = Object.values(cleanedFlavors).reduce((sum, n) => sum + n, 0);
      }
    }
    if (typeof patch.stock === "number" && Number.isFinite(patch.stock)) {
      if (!patch.flavorStocks || Object.keys(patch.flavorStocks).length === 0) {
        next.stock = Math.max(0, Math.floor(patch.stock));
      }
    }
    if (typeof patch.costPrice === "number" && Number.isFinite(patch.costPrice)) {
      next.costPrice = Math.max(0, Math.round(patch.costPrice));
      next.isCostEstimated = patch.isCostEstimated ?? false;
    }

    const finalStock = typeof next.stock === "number" ? next.stock : prevStock;
    const finalCostPrice = typeof next.costPrice === "number" ? next.costPrice : 0;
    const finalIsEst = next.isCostEstimated ? 1 : 0;
    const hasFlavorStocks = next.flavorStocks && Object.keys(next.flavorStocks).length > 0;

    if (ready && _pool) {
      await _pool.execute(
        `INSERT INTO product_inventory (productId, stock, costPrice, isCostEstimated, flavorStocksJson)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           stock = VALUES(stock),
           costPrice = VALUES(costPrice),
           isCostEstimated = VALUES(isCostEstimated),
           flavorStocksJson = VALUES(flavorStocksJson)`,
        [
          productId,
          finalStock,
          finalCostPrice,
          finalIsEst,
          hasFlavorStocks ? JSON.stringify(next.flavorStocks) : null,
        ]
      );
    } else {
      state.inventory[key] = next;
      await updateSetting(ACCOUNTING_KEY, JSON.stringify(state));
    }
    invalidateProductsCache();

    const delta =
      patch.reason === "product_create"
        ? finalStock
        : finalStock - prevStock;

    // Automatically record added stock capital whenever a new product is added or stock increases above previous qty
    let addedCapitalEgp = 0;
    if (delta > 0 && patch.reason !== "order_cancel") {
      let effectiveUnitCost = finalCostPrice;
      if (effectiveUnitCost <= 0) {
        const allProds = await getAllProducts().catch(() => []);
        const matched = allProds.find((p) => p.id === productId);
        if (matched && matched.price > 0) {
          effectiveUnitCost = Math.round(matched.price * 0.65);
        }
      }
      addedCapitalEgp = delta * Math.max(0, effectiveUnitCost);

      // Build or update capital baseline so Admin sees exact added products, units & capital!
      const prevBaseline = state.capitalBaseline;
      let nextBaseline: AccountingCapitalBaseline;
      if (prevBaseline) {
        nextBaseline = {
          ...prevBaseline,
          addedProductsCount:
            prevBaseline.addedProductsCount + (patch.reason === "product_create" ? 1 : 0),
          addedUnitsCount: prevBaseline.addedUnitsCount + delta,
          addedStockCapital: prevBaseline.addedStockCapital + addedCapitalEgp,
        };
      } else {
        const allProds = await getAllProducts().catch(() => []);
        const baseProdsCount =
          patch.reason === "product_create" ? Math.max(0, allProds.length - 1) : allProds.length;
        let baseUnits = 0;
        let baseInvCost = 0;
        for (const p of allProds) {
          if (patch.reason === "product_create" && p.id === productId) continue;
          const rec = state.inventory[String(p.id)];
          const st =
            p.id === productId
              ? prevStock
              : typeof rec?.stock === "number"
                ? Math.max(0, rec.stock)
                : Math.max(0, p.stock ?? 10);
          const cp =
            typeof rec?.costPrice === "number" && rec.costPrice > 0
              ? Math.round(rec.costPrice)
              : Math.round(p.price * 0.65);
          baseUnits += st;
          baseInvCost += st * cp;
        }
        nextBaseline = {
          productsCount: baseProdsCount,
          totalUnits: baseUnits,
          inventoryCostValue: baseInvCost,
          addedProductsCount: patch.reason === "product_create" ? 1 : 0,
          addedUnitsCount: delta,
          addedStockCapital: addedCapitalEgp,
          startedAt: new Date().toISOString(),
        };
      }
      if (ready && _pool) {
        await updateSetting(CAPITAL_BASELINE_KEY, JSON.stringify(nextBaseline)).catch(() => {});
      } else {
        state.capitalBaseline = nextBaseline;
        await updateSetting(ACCOUNTING_KEY, JSON.stringify(state)).catch(() => {});
      }
    }

    if ((typeof patch.stock === "number" || patch.flavorStocks !== undefined) && delta !== 0) {
      const capSuffix =
        addedCapitalEgp > 0
          ? ` (+${addedCapitalEgp.toLocaleString("en-US")} ج.م على رأس المال)`
          : "";
      void recordInventoryMovements([
        {
          productId,
          productName: patch.productName,
          delta,
          stockBefore: patch.reason === "product_create" ? 0 : prevStock,
          stockAfter: finalStock,
          reason: patch.reason ?? "manual_adjust",
          note:
            (patch.note ??
              (patch.reason === "product_create"
                ? "رصيد افتتاحي عند إضافة المنتج"
                : delta > 0
                  ? "إضافة / توريد مخزون يدوي"
                  : "خصم / تسوية جرد يدوي")) + capSuffix,
        },
      ]);
    }

    return { stock: finalStock, costPrice: next.costPrice, flavorStocks: next.flavorStocks };
  });
}

/**
 * Atomically verifies and reserves stock (both total product stock AND per-flavor stock)
 * inside a MySQL Transaction with row-level `SELECT ... FOR UPDATE` locks so concurrent
 * checkouts across multiple workers/containers can NEVER oversell!
 */
export async function reserveStockForOrder(
  items: { productId: number; quantity: number; size?: string; productName?: string }[]
): Promise<{
  deductedByProduct: Map<number, number>;
  unitCostByProduct: Map<number, number>;
}> {
  return withInventoryLock(async () => {
    const ready = await ensureRelationalAccountingReady();
    if (!ready || !_pool) {
      throw new Error("قاعدة البيانات غير متاحة حالياً لحجز المخزون");
    }

    // Aggregate requested units per product and per flavor
    const neededByProduct = new Map<
      number,
      { totalUnits: number; name: string; byFlavor: Map<string, number> }
    >();
    for (const item of items) {
      const units = Math.max(1, item.quantity) * getPackUnits(item.size);
      const flavor = extractFlavorFromSize(item.size);
      const prev = neededByProduct.get(item.productId) ?? {
        totalUnits: 0,
        name: item.productName || `منتج #${item.productId}`,
        byFlavor: new Map<string, number>(),
      };
      prev.totalUnits += units;
      if (flavor) {
        prev.byFlavor.set(flavor, (prev.byFlavor.get(flavor) ?? 0) + units);
      }
      neededByProduct.set(item.productId, prev);
    }

    const sortedProductIds = Array.from(neededByProduct.keys()).sort((a, b) => a - b);
    const conn = await _pool.getConnection();
    const deductedByProduct = new Map<number, number>();
    const unitCostByProduct = new Map<number, number>();
    const movements: Parameters<typeof recordInventoryMovements>[0] = [];

    try {
      await conn.beginTransaction();

      for (const productId of sortedProductIds) {
        const req = neededByProduct.get(productId)!;

        // Ensure row exists before acquiring FOR UPDATE lock
        await conn.execute(
          `INSERT IGNORE INTO product_inventory (productId, stock, costPrice, isCostEstimated)
           VALUES (?, 10, 0, 1)`,
          [productId]
        );

        const [rows] = await conn.execute(
          `SELECT stock, costPrice, flavorStocksJson
           FROM product_inventory
           WHERE productId = ?
           FOR UPDATE`,
          [productId]
        );

        const row = Array.isArray(rows) && rows.length > 0 ? (rows[0] as Record<string, unknown>) : null;
        const currentStock = row ? Math.max(0, Math.floor(Number(row.stock ?? 0))) : 0;
        const costVal = row ? Math.max(0, Math.round(Number(row.costPrice ?? 0))) : 0;
        const flavorStocks = parseFlavorStocksJson(row?.flavorStocksJson);
        const hasFlavorTracking = Object.keys(flavorStocks).length > 0;

        if (currentStock <= 0) {
          throw new Error(`عذراً، المنتج "${req.name}" نفذت كميته للتو`);
        }
        if (req.totalUnits > currentStock) {
          throw new Error(`الكمية المتاحة حالياً من "${req.name}" هي ${currentStock} عبوة فقط`);
        }

        // Verify per-flavor stock if flavor tracking is active on this product
        if (hasFlavorTracking) {
          for (const [flavor, flavorUnits] of Array.from(req.byFlavor.entries())) {
            const availFlavor = getFlavorStock(currentStock, flavor, flavorStocks);
            if (availFlavor <= 0) {
              throw new Error(`عذراً، نكهة "${flavor}" من "${req.name}" نفذت كميتها للتو`);
            }
            if (flavorUnits > availFlavor) {
              throw new Error(
                `الكمية المتاحة من "${req.name}" (${flavor}) هي ${availFlavor} عبوة فقط`
              );
            }
            if (flavor in flavorStocks) {
              flavorStocks[flavor] = Math.max(0, flavorStocks[flavor] - flavorUnits);
            }
          }
        }

        const nextStock = hasFlavorTracking
          ? Math.max(0, Object.values(flavorStocks).reduce((s, n) => s + n, 0))
          : Math.max(0, currentStock - req.totalUnits);

        await conn.execute(
          `UPDATE product_inventory
           SET stock = ?, flavorStocksJson = ?
           WHERE productId = ?`,
          [nextStock, hasFlavorTracking ? JSON.stringify(flavorStocks) : null, productId]
        );

        deductedByProduct.set(productId, currentStock - nextStock);
        if (costVal > 0) {
          unitCostByProduct.set(productId, costVal);
        }

        const matchedSizes = items
          .filter((i) => i.productId === productId)
          .map((i) => i.size || "عبوة واحدة")
          .join(" + ");

        movements.push({
          productId,
          productName: req.name,
          delta: -(currentStock - nextStock),
          stockBefore: currentStock,
          stockAfter: nextStock,
          reason: "order_sale",
          note: `بيع طلب (${matchedSizes})`.slice(0, 255),
        });
      }

      await conn.commit();
    } catch (txErr) {
      await conn.rollback().catch(() => {});
      throw txErr;
    } finally {
      conn.release();
    }

    invalidateProductsCache();
    void recordInventoryMovements(movements);

    return { deductedByProduct, unitCostByProduct };
  });
}

export async function deductStockForOrder(
  items: { productId: number; quantity: number; size?: string; productName?: string }[],
  orderId?: number
): Promise<void> {
  try {
    await withInventoryLock(async () => {
      const ready = await ensureRelationalAccountingReady();
      if (!ready || !_pool) return;
      const movements: Parameters<typeof recordInventoryMovements>[0] = [];
      let changed = false;

      for (const item of items) {
        const unitsToDeduct = Math.max(1, item.quantity) * getPackUnits(item.size);
        const flavor = extractFlavorFromSize(item.size);

        await _pool.execute(
          `INSERT IGNORE INTO product_inventory (productId, stock, costPrice, isCostEstimated)
           VALUES (?, 10, 0, 1)`,
          [item.productId]
        );
        const [rows] = await _pool.execute(
          `SELECT stock, flavorStocksJson FROM product_inventory WHERE productId = ? LIMIT 1`,
          [item.productId]
        );
        const row = Array.isArray(rows) && rows.length > 0 ? (rows[0] as Record<string, unknown>) : null;
        const currentStock = row ? Math.max(0, Math.floor(Number(row.stock ?? 0))) : 10;
        const flavorStocks = parseFlavorStocksJson(row?.flavorStocksJson);
        const hasFlavorTracking = Object.keys(flavorStocks).length > 0;
        if (hasFlavorTracking && flavor && flavor in flavorStocks) {
          flavorStocks[flavor] = Math.max(0, flavorStocks[flavor] - unitsToDeduct);
        }
        const nextStock = hasFlavorTracking
          ? Object.values(flavorStocks).reduce((s, n) => s + n, 0)
          : Math.max(0, currentStock - unitsToDeduct);

        await _pool.execute(
          `UPDATE product_inventory SET stock = ?, flavorStocksJson = ? WHERE productId = ?`,
          [nextStock, hasFlavorTracking ? JSON.stringify(flavorStocks) : null, item.productId]
        );
        changed = true;
        movements.push({
          productId: item.productId,
          productName: item.productName,
          delta: -(currentStock - nextStock),
          stockBefore: currentStock,
          stockAfter: nextStock,
          reason: "order_sale",
          note: orderId ? `بيع طلب #${orderId} (${item.size || "عبوة واحدة"})` : "بيع طلب عميل",
        });
      }
      if (changed) {
        invalidateProductsCache();
        void recordInventoryMovements(movements);
      }
    });
  } catch (err) {
    console.warn("[Inventory] Failed to deduct stock:", err);
  }
}

export async function restoreStockForOrder(
  items: { productId: number; quantity: number; size?: string; productName?: string }[],
  orderId?: number
): Promise<void> {
  try {
    await withInventoryLock(async () => {
      const ready = await ensureRelationalAccountingReady();
      if (!ready || !_pool) return;
      const movements: Parameters<typeof recordInventoryMovements>[0] = [];
      let changed = false;

      for (const item of items) {
        const unitsToRestore = Math.max(1, item.quantity) * getPackUnits(item.size);
        const flavor = extractFlavorFromSize(item.size);

        await _pool.execute(
          `INSERT IGNORE INTO product_inventory (productId, stock, costPrice, isCostEstimated)
           VALUES (?, 0, 0, 1)`,
          [item.productId]
        );
        const [rows] = await _pool.execute(
          `SELECT stock, flavorStocksJson FROM product_inventory WHERE productId = ? LIMIT 1`,
          [item.productId]
        );
        const row = Array.isArray(rows) && rows.length > 0 ? (rows[0] as Record<string, unknown>) : null;
        const currentStock = row ? Math.max(0, Math.floor(Number(row.stock ?? 0))) : 0;
        const flavorStocks = parseFlavorStocksJson(row?.flavorStocksJson);
        const hasFlavorTracking = Object.keys(flavorStocks).length > 0;
        if (hasFlavorTracking && flavor && flavor in flavorStocks) {
          flavorStocks[flavor] = flavorStocks[flavor] + unitsToRestore;
        }
        const nextStock = hasFlavorTracking
          ? Object.values(flavorStocks).reduce((s, n) => s + n, 0)
          : currentStock + unitsToRestore;

        await _pool.execute(
          `UPDATE product_inventory SET stock = ?, flavorStocksJson = ? WHERE productId = ?`,
          [nextStock, hasFlavorTracking ? JSON.stringify(flavorStocks) : null, item.productId]
        );
        changed = true;
        movements.push({
          productId: item.productId,
          productName: item.productName,
          delta: nextStock - currentStock,
          stockBefore: currentStock,
          stockAfter: nextStock,
          reason: "order_cancel",
          note: orderId ? `إرجاع مخزون — إلغاء طلب #${orderId}` : "إرجاع مخزون لطلب ملغي",
        });
      }
      if (changed) {
        invalidateProductsCache();
        void recordInventoryMovements(movements);
      }
    });
  } catch (err) {
    console.warn("[Inventory] Failed to restore stock:", err);
  }
}

// ============ Phase 3: Product Extras (Gallery + Flavors), Reviews, & Customer CRM ============

let productExtrasTableReady = false;
let productReviewsTableReady = false;
let customerCrmTableReady = false;

async function ensureProductExtrasTable(): Promise<boolean> {
  if (productExtrasTableReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS product_extras (
        productId INT NOT NULL PRIMARY KEY,
        galleryJson TEXT NULL,
        flavorsJson TEXT NULL,
        nicheImageUrl MEDIUMTEXT NULL,
        allowPackDiscount TINYINT NOT NULL DEFAULT 1,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    await _pool
      .execute(`ALTER TABLE product_extras ADD COLUMN allowPackDiscount TINYINT NOT NULL DEFAULT 1`)
      .catch(() => {});
    await _pool
      .execute(`ALTER TABLE product_extras ADD COLUMN nicheImageUrl MEDIUMTEXT NULL`)
      .catch(() => {});
    productExtrasTableReady = true;
    return true;
  } catch (err) {
    console.warn("[ProductExtras] Failed to ensure table:", err);
    return false;
  }
}

function parseJsonStringArray(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim());
  } catch {
    return [];
  }
}

async function loadAllProductExtrasMap(): Promise<
  Map<number, { galleryImages: string[]; nicheImageUrl: string | null; flavors: string[]; allowPackDiscount: boolean }>
> {
  const map = new Map<
    number,
    { galleryImages: string[]; nicheImageUrl: string | null; flavors: string[]; allowPackDiscount: boolean }
  >();
  try {
    const ready = await ensureProductExtrasTable();
    if (!ready || !_pool) return map;
    const [rows] = await _pool.query(
      `SELECT productId, galleryJson, nicheImageUrl, flavorsJson, allowPackDiscount FROM product_extras`
    );
    if (Array.isArray(rows)) {
      for (const row of rows as Array<Record<string, unknown>>) {
        const id = Number(row.productId);
        if (!Number.isFinite(id)) continue;
        const rawNiche = typeof row.nicheImageUrl === "string" ? row.nicheImageUrl.trim() : "";
        map.set(id, {
          galleryImages: parseJsonStringArray(row.galleryJson),
          nicheImageUrl: rawNiche.length > 0 ? rawNiche : null,
          flavors: parseJsonStringArray(row.flavorsJson),
          allowPackDiscount: Number(row.allowPackDiscount ?? 1) !== 0,
        });
      }
    }
  } catch (err) {
    console.warn("[ProductExtras] Failed to load:", err);
  }
  return map;
}

export async function saveProductExtras(
  productId: number,
  patch: {
    galleryImages?: string[];
    nicheImageUrl?: string | null;
    flavors?: string[];
    allowPackDiscount?: boolean;
  }
): Promise<void> {
  const ready = await ensureProductExtrasTable();
  if (!ready || !_pool) return;
  const existingMap = await loadAllProductExtrasMap();
  const prev = existingMap.get(productId) ?? {
    galleryImages: [],
    nicheImageUrl: null,
    flavors: [],
    allowPackDiscount: true,
  };
  const nextGallery =
    patch.galleryImages !== undefined
      ? patch.galleryImages.map((u) => u.trim()).filter(Boolean).slice(0, 8)
      : prev.galleryImages;
  const nextNiche =
    patch.nicheImageUrl !== undefined
      ? patch.nicheImageUrl && patch.nicheImageUrl.trim()
        ? patch.nicheImageUrl.trim()
        : null
      : prev.nicheImageUrl;
  const nextFlavors =
    patch.flavors !== undefined
      ? Array.from(new Set(patch.flavors.map((f) => f.trim()).filter(Boolean))).slice(0, 12)
      : prev.flavors;
  const nextAllowPack =
    patch.allowPackDiscount !== undefined ? patch.allowPackDiscount : prev.allowPackDiscount;

  await _pool.execute(
    `INSERT INTO product_extras (productId, galleryJson, nicheImageUrl, flavorsJson, allowPackDiscount)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       galleryJson = VALUES(galleryJson),
       nicheImageUrl = VALUES(nicheImageUrl),
       flavorsJson = VALUES(flavorsJson),
       allowPackDiscount = VALUES(allowPackDiscount)`,
    [
      productId,
      JSON.stringify(nextGallery),
      nextNiche,
      JSON.stringify(nextFlavors),
      nextAllowPack ? 1 : 0,
    ]
  );
  invalidateProductsCache();
}

// ---------- Verified Product Reviews ----------

export type ProductReviewRecord = {
  id: number;
  productId: number;
  productName?: string;
  userId: number | null;
  authorName: string;
  rating: number;
  comment: string;
  isVerifiedPurchase: boolean;
  isApproved: boolean;
  createdAt: Date;
};

async function ensureProductReviewsTable(): Promise<boolean> {
  if (productReviewsTableReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS product_reviews (
        id INT AUTO_INCREMENT PRIMARY KEY,
        productId INT NOT NULL,
        userId INT NULL,
        authorName VARCHAR(100) NOT NULL,
        rating TINYINT NOT NULL,
        comment TEXT NOT NULL,
        isVerifiedPurchase TINYINT NOT NULL DEFAULT 0,
        isApproved TINYINT NOT NULL DEFAULT 1,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_product_reviews_product (productId)
      )
    `);
    productReviewsTableReady = true;
    return true;
  } catch (err) {
    console.warn("[Reviews] Failed to ensure table:", err);
    return false;
  }
}

async function recalculateProductRating(productId: number): Promise<void> {
  const db = await getDb();
  if (!db || !_pool) return;
  try {
    const [rows] = await _pool.execute(
      `SELECT COUNT(*) AS cnt, AVG(rating) AS avgRating
       FROM product_reviews
       WHERE productId = ? AND isApproved = 1`,
      [productId]
    );
    if (Array.isArray(rows) && rows.length > 0) {
      const r = rows[0] as Record<string, unknown>;
      const count = Number(r.cnt ?? 0);
      const avg = Number(r.avgRating ?? 0);
      if (count > 0 && Number.isFinite(avg)) {
        const ratingOutOf100 = Math.max(10, Math.min(50, Math.round(avg * 10)));
        await db
          .update(products)
          .set({ rating: ratingOutOf100, reviewCount: count })
          .where(eq(products.id, productId));
        invalidateProductsCache();
      } else {
        await db
          .update(products)
          .set({ reviewCount: 0 })
          .where(eq(products.id, productId));
        invalidateProductsCache();
      }
    }
  } catch (err) {
    console.warn("[Reviews] Failed to recalculate rating:", err);
  }
}

export async function getProductReviews(productId: number): Promise<ProductReviewRecord[]> {
  try {
    const ready = await ensureProductReviewsTable();
    if (!ready || !_pool) return [];
    const [rows] = await _pool.execute(
      `SELECT id, productId, userId, authorName, rating, comment, isVerifiedPurchase, isApproved, createdAt
       FROM product_reviews
       WHERE productId = ? AND isApproved = 1
       ORDER BY createdAt DESC
       LIMIT 100`,
      [productId]
    );
    if (!Array.isArray(rows)) return [];
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      id: Number(r.id),
      productId: Number(r.productId),
      userId: r.userId !== null && r.userId !== undefined ? Number(r.userId) : null,
      authorName: String(r.authorName ?? "عميل"),
      rating: Number(r.rating ?? 5),
      comment: String(r.comment ?? ""),
      isVerifiedPurchase: Number(r.isVerifiedPurchase ?? 0) === 1,
      isApproved: Number(r.isApproved ?? 1) === 1,
      createdAt: r.createdAt instanceof Date ? r.createdAt : new Date(String(r.createdAt ?? Date.now())),
    }));
  } catch (err) {
    console.warn("[Reviews] Failed to load product reviews:", err);
    return [];
  }
}

export async function getAllReviewsForAdmin(limit = 150): Promise<ProductReviewRecord[]> {
  try {
    const ready = await ensureProductReviewsTable();
    if (!ready || !_pool) return [];
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const [rows] = await _pool.query(
      `SELECT r.id, r.productId, r.userId, r.authorName, r.rating, r.comment,
              r.isVerifiedPurchase, r.isApproved, r.createdAt, p.name AS productName
       FROM product_reviews r
       LEFT JOIN products p ON p.id = r.productId
       ORDER BY r.createdAt DESC
       LIMIT ${safeLimit}`
    );
    if (!Array.isArray(rows)) return [];
    return (rows as Array<Record<string, unknown>>).map((r) => ({
      id: Number(r.id),
      productId: Number(r.productId),
      productName: typeof r.productName === "string" ? r.productName : undefined,
      userId: r.userId !== null && r.userId !== undefined ? Number(r.userId) : null,
      authorName: String(r.authorName ?? "عميل"),
      rating: Number(r.rating ?? 5),
      comment: String(r.comment ?? ""),
      isVerifiedPurchase: Number(r.isVerifiedPurchase ?? 0) === 1,
      isApproved: Number(r.isApproved ?? 1) === 1,
      createdAt: r.createdAt instanceof Date ? r.createdAt : new Date(String(r.createdAt ?? Date.now())),
    }));
  } catch (err) {
    console.warn("[Reviews] Failed to load admin reviews:", err);
    return [];
  }
}

export async function createProductReview(input: {
  productId: number;
  userId?: number | null;
  authorName: string;
  rating: number;
  comment: string;
}): Promise<ProductReviewRecord> {
  const ready = await ensureProductReviewsTable();
  if (!ready || !_pool) throw new Error("Database not available");

  let isVerifiedPurchase = false;
  if (input.userId) {
    try {
      const [purchaseRows] = await _pool.execute(
        `SELECT o.id
         FROM orders o
         INNER JOIN order_items oi ON oi.orderId = o.id
         WHERE o.userId = ? AND oi.productId = ? AND o.status <> 'cancelled'
         LIMIT 1`,
        [input.userId, input.productId]
      );
      isVerifiedPurchase = Array.isArray(purchaseRows) && purchaseRows.length > 0;
    } catch {
      isVerifiedPurchase = false;
    }
  }

  const safeRating = Math.max(1, Math.min(5, Math.round(input.rating)));
  // Verified buyers are auto-approved; unverified visitors await admin moderation to block spam bombing
  const autoApproved = isVerifiedPurchase ? 1 : 0;
  const [res] = await _pool.execute(
    `INSERT INTO product_reviews (productId, userId, authorName, rating, comment, isVerifiedPurchase, isApproved)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.productId,
      input.userId ?? null,
      input.authorName.trim().slice(0, 100),
      safeRating,
      input.comment.trim().slice(0, 1000),
      isVerifiedPurchase ? 1 : 0,
      autoApproved,
    ]
  );

  const insertId = Number((res as { insertId?: number }).insertId ?? 0);
  if (autoApproved === 1) {
    await recalculateProductRating(input.productId);
  }

  return {
    id: insertId,
    productId: input.productId,
    userId: input.userId ?? null,
    authorName: input.authorName.trim().slice(0, 100),
    rating: safeRating,
    comment: input.comment.trim().slice(0, 1000),
    isVerifiedPurchase,
    isApproved: autoApproved === 1,
    createdAt: new Date(),
  };
}

export async function toggleReviewApproval(reviewId: number, isApproved: boolean): Promise<boolean> {
  const ready = await ensureProductReviewsTable();
  if (!ready || !_pool) return false;
  const [rows] = await _pool.execute(
    `SELECT productId FROM product_reviews WHERE id = ? LIMIT 1`,
    [reviewId]
  );
  if (!Array.isArray(rows) || rows.length === 0) return false;
  const productId = Number((rows[0] as Record<string, unknown>).productId);
  await _pool.execute(`UPDATE product_reviews SET isApproved = ? WHERE id = ?`, [
    isApproved ? 1 : 0,
    reviewId,
  ]);
  await recalculateProductRating(productId);
  return true;
}

export async function deleteProductReview(reviewId: number): Promise<boolean> {
  const ready = await ensureProductReviewsTable();
  if (!ready || !_pool) return false;
  const [rows] = await _pool.execute(
    `SELECT productId FROM product_reviews WHERE id = ? LIMIT 1`,
    [reviewId]
  );
  if (!Array.isArray(rows) || rows.length === 0) return false;
  const productId = Number((rows[0] as Record<string, unknown>).productId);
  await _pool.execute(`DELETE FROM product_reviews WHERE id = ?`, [reviewId]);
  await recalculateProductRating(productId);
  return true;
}

// ---------- Admin Customer CRM & Blocklist ----------

export type CustomerCrmSummary = {
  contactKey: string;
  name: string;
  phone: string;
  email: string | null;
  city: string;
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  totalSpend: number;
  lastOrderAt: Date | null;
  note: string;
  isBlocked: boolean;
};

export function normalizePhoneKey(phone: string): string {
  const normalized = normalizeEgyptPhone(phone);
  return normalized || (phone || "").trim().toLowerCase();
}

async function ensureCustomerCrmTable(): Promise<boolean> {
  if (customerCrmTableReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS customer_crm_notes (
        contactKey VARCHAR(120) NOT NULL PRIMARY KEY,
        note TEXT NULL,
        isBlocked TINYINT NOT NULL DEFAULT 0,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    customerCrmTableReady = true;
    return true;
  } catch (err) {
    console.warn("[CRM] Failed to ensure table:", err);
    return false;
  }
}

export async function isCustomerPhoneBlocked(phone: string): Promise<boolean> {
  try {
    const key = normalizePhoneKey(phone);
    if (!key) return false;
    const ready = await ensureCustomerCrmTable();
    if (!ready || !_pool) return false;
    const [rows] = await _pool.execute(
      `SELECT isBlocked FROM customer_crm_notes WHERE contactKey = ? LIMIT 1`,
      [key]
    );
    if (Array.isArray(rows) && rows.length > 0) {
      return Number((rows[0] as Record<string, unknown>).isBlocked ?? 0) === 1;
    }
    return false;
  } catch {
    return false;
  }
}

export async function upsertCustomerCrmNote(input: {
  contactKey: string;
  note?: string;
  isBlocked?: boolean;
}): Promise<boolean> {
  const ready = await ensureCustomerCrmTable();
  if (!ready || !_pool) return false;
  const key = input.contactKey.trim().slice(0, 120);
  if (!key) return false;

  const [existingRows] = await _pool.execute(
    `SELECT note, isBlocked FROM customer_crm_notes WHERE contactKey = ? LIMIT 1`,
    [key]
  );
  const prev =
    Array.isArray(existingRows) && existingRows.length > 0
      ? (existingRows[0] as Record<string, unknown>)
      : null;

  const nextNote =
    input.note !== undefined ? input.note.trim().slice(0, 600) : String(prev?.note ?? "");
  const nextBlocked =
    input.isBlocked !== undefined ? (input.isBlocked ? 1 : 0) : Number(prev?.isBlocked ?? 0);

  await _pool.execute(
    `INSERT INTO customer_crm_notes (contactKey, note, isBlocked)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE note = VALUES(note), isBlocked = VALUES(isBlocked)`,
    [key, nextNote, nextBlocked]
  );
  return true;
}

export async function getCustomersSummary(): Promise<CustomerCrmSummary[]> {
  const db = await getDb();
  if (!db) return [];

  const [allOrders, allUsers] = await Promise.all([
    db.select().from(orders).orderBy(desc(orders.createdAt)),
    db.select().from(users).orderBy(desc(users.lastSignedIn)),
  ]);

  const crmMap = new Map<string, { note: string; isBlocked: boolean }>();
  try {
    const ready = await ensureCustomerCrmTable();
    if (ready && _pool) {
      const [rows] = await _pool.query(`SELECT contactKey, note, isBlocked FROM customer_crm_notes`);
      if (Array.isArray(rows)) {
        for (const r of rows as Array<Record<string, unknown>>) {
          crmMap.set(String(r.contactKey ?? ""), {
            note: String(r.note ?? ""),
            isBlocked: Number(r.isBlocked ?? 0) === 1,
          });
        }
      }
    }
  } catch {
    // ignore
  }

  const usersById = new Map(allUsers.map((u) => [u.id, u]));
  const byContact = new Map<string, CustomerCrmSummary>();

  for (const order of allOrders) {
    const contactKey = normalizePhoneKey(order.shippingPhone);
    if (!contactKey) continue;
    const linkedUser = usersById.get(order.userId);
    const crm = crmMap.get(contactKey);
    const existing = byContact.get(contactKey);
    const orderDate = new Date(order.createdAt);

    if (!existing) {
      byContact.set(contactKey, {
        contactKey,
        name: order.shippingName,
        phone: order.shippingPhone,
        email: linkedUser?.email ?? null,
        city: order.shippingCity,
        totalOrders: 1,
        deliveredOrders: order.status === "delivered" ? 1 : 0,
        cancelledOrders: order.status === "cancelled" ? 1 : 0,
        totalSpend: order.status === "cancelled" ? 0 : order.total,
        lastOrderAt: orderDate,
        note: crm?.note ?? "",
        isBlocked: crm?.isBlocked ?? false,
      });
    } else {
      existing.totalOrders += 1;
      if (order.status === "delivered") existing.deliveredOrders += 1;
      if (order.status === "cancelled") existing.cancelledOrders += 1;
      if (order.status !== "cancelled") existing.totalSpend += order.total;
      if (!existing.lastOrderAt || orderDate > existing.lastOrderAt) {
        existing.lastOrderAt = orderDate;
        existing.city = order.shippingCity;
      }
      if (!existing.email && linkedUser?.email) {
        existing.email = linkedUser.email;
      }
    }
  }

  return Array.from(byContact.values()).sort(
    (a, b) => b.totalSpend - a.totalSpend || b.totalOrders - a.totalOrders
  );
}

// ============ Phase 3: Suppliers, Purchase Invoices (WAC), Batch Expiry & Password Reset ============

export type SupplierRecord = {
  id: number;
  name: string;
  phone: string | null;
  notes: string | null;
  balanceDue: number;
  createdAt: Date;
};

export type PurchaseInvoiceItem = {
  productId: number;
  productName: string;
  quantity: number;
  unitCost: number;
  batchNumber?: string;
  expiryDate?: string;
  flavor?: string;
};

export type PurchaseInvoiceRecord = {
  id: number;
  supplierId: number | null;
  supplierName: string;
  invoiceNumber: string | null;
  totalAmount: number;
  paidAmount: number;
  status: "paid" | "partial" | "unpaid";
  invoiceDate: string;
  notes: string | null;
  items: PurchaseInvoiceItem[];
  createdAt: Date;
};

export type ProductBatchRecord = {
  id: number;
  productId: number;
  productName: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  unitCost: number;
  supplierId: number | null;
  purchaseInvoiceId: number | null;
  createdAt: Date;
};

async function ensureProcurementTablesReady(): Promise<boolean> {
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS suppliers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        phone VARCHAR(40) NULL,
        notes TEXT NULL,
        balanceDue INT NOT NULL DEFAULT 0,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS purchase_invoices (
        id INT AUTO_INCREMENT PRIMARY KEY,
        supplierId INT NULL,
        supplierName VARCHAR(160) NOT NULL,
        invoiceNumber VARCHAR(64) NULL,
        totalAmount INT NOT NULL DEFAULT 0,
        paidAmount INT NOT NULL DEFAULT 0,
        status ENUM('paid', 'partial', 'unpaid') NOT NULL DEFAULT 'paid',
        invoiceDate VARCHAR(32) NOT NULL,
        notes TEXT NULL,
        itemsJson TEXT NOT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_purch_date (invoiceDate)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS product_batches (
        id INT AUTO_INCREMENT PRIMARY KEY,
        productId INT NOT NULL,
        productName VARCHAR(200) NOT NULL,
        batchNumber VARCHAR(80) NOT NULL,
        expiryDate VARCHAR(32) NOT NULL,
        quantity INT NOT NULL DEFAULT 0,
        unitCost INT NOT NULL DEFAULT 0,
        supplierId INT NULL,
        purchaseInvoiceId INT NULL,
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_batch_expiry (expiryDate),
        INDEX idx_batch_product (productId)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    return true;
  } catch (err) {
    console.warn("[Procurement] Failed to ensure tables:", err);
    return false;
  }
}

export async function getSuppliers(): Promise<SupplierRecord[]> {
  const ready = await ensureProcurementTablesReady();
  if (!ready || !_pool) return [];
  const [rows] = await _pool.query(
    `SELECT id, name, phone, notes, balanceDue, createdAt FROM suppliers ORDER BY id DESC LIMIT 200`
  );
  if (!Array.isArray(rows)) return [];
  return (rows as Array<Record<string, unknown>>).map((r) => ({
    id: Number(r.id),
    name: String(r.name ?? ""),
    phone: typeof r.phone === "string" ? r.phone : null,
    notes: typeof r.notes === "string" ? r.notes : null,
    balanceDue: Math.max(0, Number(r.balanceDue ?? 0)),
    createdAt: r.createdAt instanceof Date ? r.createdAt : new Date(String(r.createdAt ?? Date.now())),
  }));
}

export async function createSupplier(input: {
  name: string;
  phone?: string;
  notes?: string;
}): Promise<SupplierRecord> {
  const ready = await ensureProcurementTablesReady();
  if (!ready || !_pool) throw new Error("Database not available");
  const cleanPhone = input.phone?.trim()
    ? normalizeEgyptPhone(input.phone) || input.phone.trim()
    : null;
  const [res] = await _pool.execute(
    `INSERT INTO suppliers (name, phone, notes, balanceDue) VALUES (?, ?, ?, 0)`,
    [input.name.trim().slice(0, 160), cleanPhone, input.notes?.trim() || null]
  );
  const id = Number((res as { insertId?: number }).insertId ?? 0);
  return {
    id,
    name: input.name.trim().slice(0, 160),
    phone: cleanPhone,
    notes: input.notes?.trim() || null,
    balanceDue: 0,
    createdAt: new Date(),
  };
}

export async function recordSupplierPayment(
  supplierId: number,
  amount: number
): Promise<{ balanceDue: number }> {
  const ready = await ensureProcurementTablesReady();
  if (!ready || !_pool) throw new Error("Database not available");
  const pay = Math.max(1, Math.round(amount));
  await _pool.execute(
    `UPDATE suppliers SET balanceDue = GREATEST(0, balanceDue - ?) WHERE id = ?`,
    [pay, supplierId]
  );
  const [rows] = await _pool.execute(`SELECT balanceDue FROM suppliers WHERE id = ? LIMIT 1`, [
    supplierId,
  ]);
  const balanceDue =
    Array.isArray(rows) && rows.length > 0
      ? Math.max(0, Number((rows[0] as Record<string, unknown>).balanceDue ?? 0))
      : 0;
  return { balanceDue };
}

export async function getPurchaseInvoices(limit = 100): Promise<PurchaseInvoiceRecord[]> {
  const ready = await ensureProcurementTablesReady();
  if (!ready || !_pool) return [];
  const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
  const [rows] = await _pool.query(
    `SELECT id, supplierId, supplierName, invoiceNumber, totalAmount, paidAmount, status, invoiceDate, notes, itemsJson, createdAt
     FROM purchase_invoices
     ORDER BY id DESC
     LIMIT ${safeLimit}`
  );
  if (!Array.isArray(rows)) return [];
  return (rows as Array<Record<string, unknown>>).map((r) => {
    let items: PurchaseInvoiceItem[] = [];
    try {
      const parsed = JSON.parse(String(r.itemsJson ?? "[]"));
      if (Array.isArray(parsed)) items = parsed;
    } catch {
      items = [];
    }
    return {
      id: Number(r.id),
      supplierId: r.supplierId !== null && r.supplierId !== undefined ? Number(r.supplierId) : null,
      supplierName: String(r.supplierName ?? ""),
      invoiceNumber: typeof r.invoiceNumber === "string" ? r.invoiceNumber : null,
      totalAmount: Math.max(0, Number(r.totalAmount ?? 0)),
      paidAmount: Math.max(0, Number(r.paidAmount ?? 0)),
      status: (String(r.status ?? "paid") as PurchaseInvoiceRecord["status"]),
      invoiceDate: String(r.invoiceDate ?? ""),
      notes: typeof r.notes === "string" ? r.notes : null,
      items,
      createdAt: r.createdAt instanceof Date ? r.createdAt : new Date(String(r.createdAt ?? Date.now())),
    };
  });
}

export async function createPurchaseInvoice(input: {
  supplierId?: number | null;
  supplierName: string;
  invoiceNumber?: string;
  invoiceDate: string;
  paidAmount: number;
  notes?: string;
  items: Array<{
    productId: number;
    productName?: string;
    quantity: number;
    unitCost: number;
    batchNumber?: string;
    expiryDate?: string;
    flavor?: string;
  }>;
}): Promise<PurchaseInvoiceRecord> {
  return withInventoryLock(async () => {
    const ready = await ensureRelationalAccountingReady();
    const procReady = await ensureProcurementTablesReady();
    if (!ready || !procReady || !_pool) {
      throw new Error("Database not available");
    }

    const allProds = await getAllProducts().catch(() => []);
    const nameById = new Map(allProds.map((p) => [p.id, p.name]));

    const normalizedItems: PurchaseInvoiceItem[] = input.items.map((item) => ({
      productId: item.productId,
      productName:
        item.productName?.trim() || nameById.get(item.productId) || `منتج #${item.productId}`,
      quantity: Math.max(1, Math.floor(item.quantity)),
      unitCost: Math.max(0, Math.round(item.unitCost)),
      ...(item.batchNumber?.trim() ? { batchNumber: item.batchNumber.trim().slice(0, 80) } : {}),
      ...(item.expiryDate?.trim() ? { expiryDate: item.expiryDate.trim().slice(0, 32) } : {}),
      ...(item.flavor?.trim() ? { flavor: item.flavor.trim().slice(0, 60) } : {}),
    }));

    const totalAmount = normalizedItems.reduce((s, it) => s + it.quantity * it.unitCost, 0);
    const paidAmount = Math.max(0, Math.min(totalAmount, Math.round(input.paidAmount)));
    const status: PurchaseInvoiceRecord["status"] =
      paidAmount >= totalAmount ? "paid" : paidAmount > 0 ? "partial" : "unpaid";

    let resolvedSupplierName = input.supplierName.trim().slice(0, 160);
    if (input.supplierId) {
      const [supRows] = await _pool.execute(`SELECT name FROM suppliers WHERE id = ? LIMIT 1`, [
        input.supplierId,
      ]);
      if (Array.isArray(supRows) && supRows.length > 0) {
        resolvedSupplierName = String((supRows[0] as Record<string, unknown>).name ?? resolvedSupplierName);
      }
      const debtAdded = Math.max(0, totalAmount - paidAmount);
      if (debtAdded > 0) {
        await _pool.execute(`UPDATE suppliers SET balanceDue = balanceDue + ? WHERE id = ?`, [
          debtAdded,
          input.supplierId,
        ]);
      }
    }

    const [invRes] = await _pool.execute(
      `INSERT INTO purchase_invoices (supplierId, supplierName, invoiceNumber, totalAmount, paidAmount, status, invoiceDate, notes, itemsJson)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.supplierId ?? null,
        resolvedSupplierName,
        input.invoiceNumber?.trim().slice(0, 64) || null,
        totalAmount,
        paidAmount,
        status,
        input.invoiceDate.trim().slice(0, 32),
        input.notes?.trim() || null,
        JSON.stringify(normalizedItems),
      ]
    );
    const invoiceId = Number((invRes as { insertId?: number }).insertId ?? 0);

    const movements: Parameters<typeof recordInventoryMovements>[0] = [];

    for (const item of normalizedItems) {
      await _pool.execute(
        `INSERT IGNORE INTO product_inventory (productId, stock, costPrice, isCostEstimated)
         VALUES (?, 0, 0, 1)`,
        [item.productId]
      );
      const [rows] = await _pool.execute(
        `SELECT stock, costPrice, isCostEstimated, flavorStocksJson
         FROM product_inventory
         WHERE productId = ?
         LIMIT 1`,
        [item.productId]
      );
      const row = Array.isArray(rows) && rows.length > 0 ? (rows[0] as Record<string, unknown>) : null;
      const oldStock = row ? Math.max(0, Math.floor(Number(row.stock ?? 0))) : 0;
      const oldCost = row ? Math.max(0, Math.round(Number(row.costPrice ?? 0))) : 0;
      const isOldEstimated = row ? Number(row.isCostEstimated ?? 0) === 1 : true;
      const wacCost = computeWeightedAverageCost(
        oldStock,
        isOldEstimated && oldCost === 0 ? item.unitCost : oldCost,
        item.quantity,
        item.unitCost
      );

      const flavorStocks = parseFlavorStocksJson(row?.flavorStocksJson);
      const hasFlavors = Object.keys(flavorStocks).length > 0;
      if (hasFlavors && item.flavor) {
        flavorStocks[item.flavor] = (flavorStocks[item.flavor] ?? 0) + item.quantity;
      }
      const nextStock = hasFlavors
        ? Object.values(flavorStocks).reduce((s, n) => s + n, 0)
        : oldStock + item.quantity;

      await _pool.execute(
        `UPDATE product_inventory
         SET stock = ?, costPrice = ?, isCostEstimated = 0, flavorStocksJson = ?
         WHERE productId = ?`,
        [nextStock, wacCost, hasFlavors ? JSON.stringify(flavorStocks) : null, item.productId]
      );

      movements.push({
        productId: item.productId,
        productName: item.productName,
        delta: item.quantity,
        stockBefore: oldStock,
        stockAfter: nextStock,
        reason: "manual_adjust",
        note: `فاتورة شراء #${input.invoiceNumber?.trim() || invoiceId} (${resolvedSupplierName}) (+${(item.quantity * item.unitCost).toLocaleString("en-US")} ج.م على رأس المال)`,
      });

      if (item.expiryDate || item.batchNumber) {
        await _pool.execute(
          `INSERT INTO product_batches (productId, productName, batchNumber, expiryDate, quantity, unitCost, supplierId, purchaseInvoiceId)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.productId,
            item.productName.slice(0, 200),
            (item.batchNumber || `B-${invoiceId}`).slice(0, 80),
            (item.expiryDate || "").slice(0, 32),
            item.quantity,
            item.unitCost,
            input.supplierId ?? null,
            invoiceId,
          ]
        );
      }
    }

    // Record added stock units & capital from this purchase invoice onto the capital baseline
    const totalPurchasedQty = normalizedItems.reduce((s, it) => s + it.quantity, 0);
    if (totalPurchasedQty > 0 && totalAmount > 0) {
      const freshAcc = await getFreshAccountingState().catch(() => null);
      if (freshAcc?.capitalBaseline) {
        const nextBaseline: AccountingCapitalBaseline = {
          ...freshAcc.capitalBaseline,
          addedUnitsCount: freshAcc.capitalBaseline.addedUnitsCount + totalPurchasedQty,
          addedStockCapital: freshAcc.capitalBaseline.addedStockCapital + totalAmount,
        };
        await updateSetting(CAPITAL_BASELINE_KEY, JSON.stringify(nextBaseline)).catch(() => {});
      }
    }

    invalidateProductsCache();
    void recordInventoryMovements(movements);

    return {
      id: invoiceId,
      supplierId: input.supplierId ?? null,
      supplierName: resolvedSupplierName,
      invoiceNumber: input.invoiceNumber?.trim() || null,
      totalAmount,
      paidAmount,
      status,
      invoiceDate: input.invoiceDate.trim(),
      notes: input.notes?.trim() || null,
      items: normalizedItems,
      createdAt: new Date(),
    };
  });
}

export async function getProductBatches(limit = 200): Promise<ProductBatchRecord[]> {
  const ready = await ensureProcurementTablesReady();
  if (!ready || !_pool) return [];
  const safeLimit = Math.max(1, Math.min(400, Math.floor(limit)));
  const [rows] = await _pool.query(
    `SELECT id, productId, productName, batchNumber, expiryDate, quantity, unitCost, supplierId, purchaseInvoiceId, createdAt
     FROM product_batches
     ORDER BY expiryDate ASC, id DESC
     LIMIT ${safeLimit}`
  );
  if (!Array.isArray(rows)) return [];
  return (rows as Array<Record<string, unknown>>).map((r) => ({
    id: Number(r.id),
    productId: Number(r.productId),
    productName: String(r.productName ?? ""),
    batchNumber: String(r.batchNumber ?? ""),
    expiryDate: String(r.expiryDate ?? ""),
    quantity: Math.max(0, Number(r.quantity ?? 0)),
    unitCost: Math.max(0, Number(r.unitCost ?? 0)),
    supplierId: r.supplierId !== null && r.supplierId !== undefined ? Number(r.supplierId) : null,
    purchaseInvoiceId:
      r.purchaseInvoiceId !== null && r.purchaseInvoiceId !== undefined
        ? Number(r.purchaseInvoiceId)
        : null,
    createdAt: r.createdAt instanceof Date ? r.createdAt : new Date(String(r.createdAt ?? Date.now())),
  }));
}

export async function deleteProductBatch(id: number): Promise<boolean> {
  const ready = await ensureProcurementTablesReady();
  if (!ready || !_pool) return false;
  await _pool.execute(`DELETE FROM product_batches WHERE id = ?`, [id]);
  return true;
}

async function ensureCustomerPasswordResetTable(): Promise<boolean> {
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS customer_password_resets (
        openId VARCHAR(128) NOT NULL PRIMARY KEY,
        codeHash VARCHAR(128) NOT NULL,
        expiresAt TIMESTAMP NOT NULL,
        updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    return true;
  } catch {
    return false;
  }
}

export async function createCustomerPasswordReset(contact: string): Promise<{
  code: string;
  customerName: string;
  contact: string;
}> {
  const db = await getDb();
  const credReady = await ensureCustomerCredentialsTable();
  const resetReady = await ensureCustomerPasswordResetTable();
  if (!db || !credReady || !resetReady || !_pool) {
    throw new Error("قاعدة البيانات غير متاحة حالياً");
  }

  const { openId } = normalizeCustomerOpenId(contact);
  if (!openId) {
    throw new Error("أدخل رقم موبايل أو بريد إلكتروني صحيح");
  }

  const userRows = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  if (userRows.length === 0) {
    throw new Error("لا يوجد حساب مسجل بهذه البيانات");
  }

  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = crypto.createHash("sha256").update(code, "utf8").digest("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  await _pool.execute(
    `INSERT INTO customer_password_resets (openId, codeHash, expiresAt)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE codeHash = VALUES(codeHash), expiresAt = VALUES(expiresAt)`,
    [openId, codeHash, expiresAt]
  );

  return {
    code,
    customerName: userRows[0].name || "عميل",
    contact: contact.trim(),
  };
}

export async function completeCustomerPasswordReset(
  contact: string,
  code: string,
  newPassword: string
): Promise<boolean> {
  const db = await getDb();
  const credReady = await ensureCustomerCredentialsTable();
  const resetReady = await ensureCustomerPasswordResetTable();
  if (!db || !credReady || !resetReady || !_pool) {
    throw new Error("قاعدة البيانات غير متاحة حالياً");
  }

  if (newPassword.length < 6) {
    throw new Error("كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل");
  }

  const { openId } = normalizeCustomerOpenId(contact);
  const [rows] = await _pool.execute(
    `SELECT codeHash, expiresAt FROM customer_password_resets WHERE openId = ? LIMIT 1`,
    [openId]
  );

  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("لا يوجد كود استعادة صالح لهذا الحساب. اطلب كوداً جديداً.");
  }

  const row = rows[0] as Record<string, unknown>;
  const expiresAt =
    row.expiresAt instanceof Date ? row.expiresAt : new Date(String(row.expiresAt ?? 0));
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() < Date.now()) {
    await _pool.execute(`DELETE FROM customer_password_resets WHERE openId = ?`, [openId]);
    throw new Error("انتهت صلاحية كود الاستعادة. اطلب كوداً جديداً من الإدارة.");
  }

  const expectedHash = String(row.codeHash ?? "");
  const providedHash = crypto.createHash("sha256").update(code.trim(), "utf8").digest("hex");
  const a = Buffer.from(expectedHash, "hex");
  const b = Buffer.from(providedHash, "hex");
  if (a.length !== b.length || a.length === 0 || !crypto.timingSafeEqual(a, b)) {
    throw new Error("كود الاستعادة غير صحيح");
  }

  const passwordHash = hashPassword(newPassword);
  await _pool.execute(
    `INSERT INTO customer_credentials (openId, passwordHash)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE passwordHash = VALUES(passwordHash)`,
    [openId, passwordHash]
  );
  await _pool.execute(`DELETE FROM customer_password_resets WHERE openId = ?`, [openId]);
  return true;
}

// ============ AI Commander Action Snapshots (1-Click Rollback & Audit Trail) ============

export interface AiActionSnapshotRecord extends AiActionSnapshotSummary {
  actionsJson: string;
  rollbackJson: string;
}

let aiSnapshotsTableReady = false;
const memoryAiSnapshots: AiActionSnapshotRecord[] = [];
let memoryAiSnapshotIdSeq = 1;

async function ensureAiSnapshotsTable(): Promise<boolean> {
  if (aiSnapshotsTableReady) return true;
  if (!_pool) await getDb();
  if (!_pool) return false;
  try {
    await _pool.execute(`
      CREATE TABLE IF NOT EXISTS ai_action_snapshots (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(200) NOT NULL,
        summary TEXT NOT NULL,
        actionsJson MEDIUMTEXT NOT NULL,
        rollbackJson MEDIUMTEXT NOT NULL,
        affectedCount INT NOT NULL DEFAULT 1,
        status VARCHAR(24) NOT NULL DEFAULT 'applied',
        createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        rolledBackAt TIMESTAMP NULL DEFAULT NULL
      )
    `);
    aiSnapshotsTableReady = true;
    return true;
  } catch (err) {
    console.warn("[AiSnapshots] Failed to ensure table:", err);
    return false;
  }
}

export async function saveAiActionSnapshot(input: {
  title: string;
  summary: string;
  actionsJson: string;
  rollbackJson: string;
  affectedCount: number;
}): Promise<AiActionSnapshotRecord> {
  const ready = await ensureAiSnapshotsTable();
  if (!ready || !_pool) {
    const rec: AiActionSnapshotRecord = {
      id: memoryAiSnapshotIdSeq++,
      title: input.title.slice(0, 200),
      summary: input.summary,
      actionsJson: input.actionsJson,
      rollbackJson: input.rollbackJson,
      affectedCount: Math.max(1, input.affectedCount),
      status: "applied",
      createdAt: new Date().toISOString(),
      rolledBackAt: null,
    };
    memoryAiSnapshots.unshift(rec);
    if (memoryAiSnapshots.length > 50) memoryAiSnapshots.pop();
    return rec;
  }

  const [res] = await _pool.execute(
    `INSERT INTO ai_action_snapshots (title, summary, actionsJson, rollbackJson, affectedCount, status)
     VALUES (?, ?, ?, ?, ?, 'applied')`,
    [
      input.title.slice(0, 200),
      input.summary,
      input.actionsJson,
      input.rollbackJson,
      Math.max(1, input.affectedCount),
    ]
  );
  const insertId = Number((res as { insertId?: number }).insertId || 0);
  return {
    id: insertId,
    title: input.title.slice(0, 200),
    summary: input.summary,
    actionsJson: input.actionsJson,
    rollbackJson: input.rollbackJson,
    affectedCount: Math.max(1, input.affectedCount),
    status: "applied",
    createdAt: new Date().toISOString(),
    rolledBackAt: null,
  };
}

export async function listAiActionSnapshots(limit = 25): Promise<AiActionSnapshotSummary[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const ready = await ensureAiSnapshotsTable();
  if (!ready || !_pool) {
    return memoryAiSnapshots.slice(0, safeLimit).map((r) => ({
      id: r.id,
      title: r.title,
      summary: r.summary,
      status: r.status,
      affectedCount: r.affectedCount,
      createdAt: r.createdAt,
      rolledBackAt: r.rolledBackAt,
    }));
  }

  const [rows] = await _pool.query(
    `SELECT id, title, summary, status, affectedCount, createdAt, rolledBackAt
     FROM ai_action_snapshots
     ORDER BY id DESC
     LIMIT ?`,
    [safeLimit]
  );
  if (!Array.isArray(rows)) return [];
  return (rows as Array<Record<string, unknown>>).map((row) => ({
    id: Number(row.id),
    title: String(row.title ?? ""),
    summary: String(row.summary ?? ""),
    status: row.status === "rolled_back" ? "rolled_back" : "applied",
    affectedCount: Number(row.affectedCount ?? 1),
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : String(row.createdAt ?? new Date().toISOString()),
    rolledBackAt: row.rolledBackAt
      ? row.rolledBackAt instanceof Date
        ? row.rolledBackAt.toISOString()
        : String(row.rolledBackAt)
      : null,
  }));
}

export async function getAiActionSnapshotById(id: number): Promise<AiActionSnapshotRecord | null> {
  const ready = await ensureAiSnapshotsTable();
  if (!ready || !_pool) {
    return memoryAiSnapshots.find((r) => r.id === id) ?? null;
  }
  const [rows] = await _pool.query(
    `SELECT id, title, summary, actionsJson, rollbackJson, affectedCount, status, createdAt, rolledBackAt
     FROM ai_action_snapshots
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const row = rows[0] as Record<string, unknown>;
  return {
    id: Number(row.id),
    title: String(row.title ?? ""),
    summary: String(row.summary ?? ""),
    actionsJson: String(row.actionsJson ?? "[]"),
    rollbackJson: String(row.rollbackJson ?? "{}"),
    affectedCount: Number(row.affectedCount ?? 1),
    status: row.status === "rolled_back" ? "rolled_back" : "applied",
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : String(row.createdAt ?? new Date().toISOString()),
    rolledBackAt: row.rolledBackAt
      ? row.rolledBackAt instanceof Date
        ? row.rolledBackAt.toISOString()
        : String(row.rolledBackAt)
      : null,
  };
}

export async function markAiActionSnapshotRolledBack(id: number): Promise<void> {
  const ready = await ensureAiSnapshotsTable();
  if (!ready || !_pool) {
    const found = memoryAiSnapshots.find((r) => r.id === id);
    if (found) {
      found.status = "rolled_back";
      found.rolledBackAt = new Date().toISOString();
    }
    return;
  }
  await _pool.execute(
    `UPDATE ai_action_snapshots SET status = 'rolled_back', rolledBackAt = CURRENT_TIMESTAMP WHERE id = ?`,
    [id]
  );
}

// ============ Isolated Personal Capital & Stock Ledger (الدفتر الشخصي) ============
import {
  createInitialUserPersonalLedger,
  sanitizePersonalLedgerState,
  type PersonalLedgerState,
} from "../shared/personalLedger";

const PERSONAL_LEDGER_ROW_ID = "owner_default";
let personalLedgerTableReady: Promise<boolean> | null = null;
let memoryPersonalLedger: PersonalLedgerState | null = null;

async function ensurePersonalLedgerTable(): Promise<boolean> {
  await getDb();
  if (!_pool) return false;
  if (!personalLedgerTableReady) {
    personalLedgerTableReady = _pool
      .execute(`
        CREATE TABLE IF NOT EXISTS personal_ledger (
          id VARCHAR(32) NOT NULL PRIMARY KEY,
          stateJson LONGTEXT NOT NULL,
          updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
      `)
      .then(() => true)
      .catch((err) => {
        console.warn("[PersonalLedger] Failed to init table:", err);
        personalLedgerTableReady = null;
        return false;
      });
  }
  return personalLedgerTableReady;
}

export async function getPersonalLedgerState(): Promise<PersonalLedgerState> {
  const ready = await ensurePersonalLedgerTable();
  if (!ready || !_pool) {
    if (!memoryPersonalLedger) {
      memoryPersonalLedger = createInitialUserPersonalLedger();
    }
    return memoryPersonalLedger;
  }

  const [rows] = await _pool.query(
    `SELECT stateJson FROM personal_ledger WHERE id = ? LIMIT 1`,
    [PERSONAL_LEDGER_ROW_ID]
  );

  if (Array.isArray(rows) && rows.length > 0) {
    const raw = (rows[0] as Record<string, unknown>).stateJson;
    try {
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      return sanitizePersonalLedgerState(parsed);
    } catch {
      // Fall through to seed if corrupted
    }
  }

  const seeded = createInitialUserPersonalLedger();
  await savePersonalLedgerState(seeded);
  return seeded;
}

export async function savePersonalLedgerState(
  input: PersonalLedgerState
): Promise<PersonalLedgerState> {
  const clean = sanitizePersonalLedgerState({
    ...input,
    updatedAt: new Date().toISOString(),
  });
  const ready = await ensurePersonalLedgerTable();
  if (!ready || !_pool) {
    memoryPersonalLedger = clean;
    return clean;
  }
  const serialized = JSON.stringify(clean);
  await _pool.execute(
    `INSERT INTO personal_ledger (id, stateJson)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE stateJson = VALUES(stateJson), updatedAt = CURRENT_TIMESTAMP`,
    [PERSONAL_LEDGER_ROW_ID, serialized]
  );
  return clean;
}
