import {
  int,
  longtext,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  tinyint,
  varchar,
} from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Products table for supplement listings.
 */
export const products = mysqlTable("products", {
  id: int("id").autoincrement().primaryKey(),
  name: text("name").notNull(),
  brand: text("brand").notNull(),
  slug: text("slug").notNull(),
  description: text("description").notNull(),
  price: int("price").notNull(),
  compareAtPrice: int("compareAtPrice"),
  imageUrl: mediumtext("imageUrl").notNull(),
  category: text("category").notNull(),
  colorway: text("colorway"),
  nutritionFacts: text("nutritionFacts"),
  ingredients: text("ingredients"),
  rating: int("rating").notNull().default(50),
  reviewCount: int("reviewCount").notNull().default(0),
  isNew: int("isNew").notNull().default(0),
  isBestSeller: int("isBestSeller").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Product = typeof products.$inferSelect;
export type InsertProduct = typeof products.$inferInsert;

/**
 * Relational per-product inventory, wholesale cost & optional per-flavor stock map.
 * Replaces the legacy 64KB JSON blob in `settings` and enables atomic SQL stock updates.
 */
export const productInventory = mysqlTable("product_inventory", {
  productId: int("productId").primaryKey(),
  stock: int("stock").notNull().default(10),
  costPrice: int("costPrice").notNull().default(0),
  isCostEstimated: tinyint("isCostEstimated").notNull().default(0),
  flavorStocksJson: text("flavorStocksJson"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ProductInventoryRow = typeof productInventory.$inferSelect;

/**
 * Relational operating expenses ledger (no 64KB JSON ceiling).
 */
export const accountingExpenses = mysqlTable("accounting_expenses", {
  id: varchar("id", { length: 64 }).primaryKey(),
  title: varchar("title", { length: 255 }).notNull(),
  amount: int("amount").notNull(),
  expenseDate: varchar("expenseDate", { length: 32 }).notNull(),
  category: varchar("category", { length: 100 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AccountingExpenseRow = typeof accountingExpenses.$inferSelect;

/**
 * Cart items for each user.
 */
export const cartItems = mysqlTable("cart_items", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  productId: int("productId").notNull(),
  quantity: int("quantity").notNull().default(1),
  size: text("size").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type CartItem = typeof cartItems.$inferSelect;
export type InsertCartItem = typeof cartItems.$inferInsert;

/**
 * Orders table.
 */
export const orders = mysqlTable("orders", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  status: mysqlEnum("status", [
    "pending",
    "awaiting_payment",
    "confirmed",
    "shipped",
    "delivered",
    "returned",
    "cancelled",
  ])
    .default("pending")
    .notNull(),
  total: int("total").notNull(),
  shippingName: text("shippingName").notNull(),
  shippingPhone: text("shippingPhone").notNull(),
  shippingCity: text("shippingCity").notNull(),
  shippingAddress: text("shippingAddress").notNull(),
  shippingZip: text("shippingZip"),
  shippingNotes: text("shippingNotes"),
  paymentMethod: varchar("paymentMethod", { length: 32 }).notNull().default("cod"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Order = typeof orders.$inferSelect;
export type InsertOrder = typeof orders.$inferInsert;

/**
 * Order items table.
 */
export const orderItems = mysqlTable("order_items", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull(),
  productId: int("productId").notNull(),
  quantity: int("quantity").notNull().default(1),
  size: text("size").notNull(),
  price: int("price").notNull(),
  productName: text("productName").notNull(),
  imageUrl: mediumtext("imageUrl").notNull(),
});

export type OrderItem = typeof orderItems.$inferSelect;
export type InsertOrderItem = typeof orderItems.$inferInsert;

/**
 * Settings table for store configuration (key-value pairs).
 */
export const settings = mysqlTable("settings", {
  key: varchar("key", { length: 64 }).notNull().unique(),
  value: longtext("value").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Setting = typeof settings.$inferSelect;
export type InsertSetting = typeof settings.$inferInsert;

/**
 * Discount codes managed from the admin panel (with optional minimum order & maximum discount cap).
 */
export const coupons = mysqlTable("coupons", {
  id: int("id").autoincrement().primaryKey(),
  code: varchar("code", { length: 32 }).notNull().unique(),
  discountPercent: int("discountPercent").notNull(),
  maxUses: int("maxUses"),
  usedCount: int("usedCount").notNull().default(0),
  minOrderAmount: int("minOrderAmount"),
  maxDiscountAmount: int("maxDiscountAmount"),
  isActive: int("isActive").notNull().default(1),
  expiresAt: timestamp("expiresAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Coupon = typeof coupons.$inferSelect;
export type InsertCoupon = typeof coupons.$inferInsert;

/**
 * Admin access logs for security monitoring.
 */
export const adminAccessLogs = mysqlTable("admin_access_logs", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId"),
  ipAddress: varchar("ipAddress", { length: 64 }),
  userAgent: text("userAgent"),
  success: int("success").notNull().default(0),
  reason: varchar("reason", { length: 64 }).notNull().default(""),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AdminAccessLog = typeof adminAccessLogs.$inferSelect;
export type InsertAdminAccessLog = typeof adminAccessLogs.$inferInsert;

/**
 * Local customer password credentials (scrypt salted hashes).
 */
export const customerCredentials = mysqlTable("customer_credentials", {
  openId: varchar("openId", { length: 128 }).primaryKey(),
  passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/**
 * Per-order financial breakdown, courier subsidy snapshot, receipt & historical item COGS.
 */
export const orderFinancials = mysqlTable("order_financials", {
  orderId: int("orderId").primaryKey(),
  subtotal: int("subtotal").notNull().default(0),
  shippingCost: int("shippingCost").notNull().default(0),
  actualCourierCost: int("actualCourierCost"),
  discountAmount: int("discountAmount").notNull().default(0),
  couponCode: varchar("couponCode", { length: 64 }),
  paymentReceiptUrl: mediumtext("paymentReceiptUrl"),
  paymentReference: varchar("paymentReference", { length: 160 }),
  itemCostsJson: text("itemCostsJson"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/**
 * Newsletter subscribers list.
 */
export const newsletterSubscribers = mysqlTable("newsletter_subscribers", {
  id: int("id").autoincrement().primaryKey(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/**
 * Inventory stocktaking audit log.
 */
export const inventoryMovements = mysqlTable("inventory_movements", {
  id: int("id").autoincrement().primaryKey(),
  productId: int("productId").notNull(),
  productName: varchar("productName", { length: 200 }).notNull(),
  delta: int("delta").notNull(),
  stockBefore: int("stockBefore").notNull(),
  stockAfter: int("stockAfter").notNull(),
  reason: varchar("reason", { length: 32 }).notNull(),
  note: varchar("note", { length: 255 }).notNull().default(""),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/**
 * Product gallery images, flavors & pack discount toggle.
 */
export const productExtras = mysqlTable("product_extras", {
  productId: int("productId").primaryKey(),
  galleryJson: text("galleryJson"),
  flavorsJson: text("flavorsJson"),
  allowPackDiscount: tinyint("allowPackDiscount").notNull().default(1),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/**
 * Customer product reviews (with verified purchase detection & admin moderation).
 */
export const productReviews = mysqlTable("product_reviews", {
  id: int("id").autoincrement().primaryKey(),
  productId: int("productId").notNull(),
  userId: int("userId"),
  authorName: varchar("authorName", { length: 100 }).notNull(),
  rating: tinyint("rating").notNull(),
  comment: text("comment").notNull(),
  isVerifiedPurchase: tinyint("isVerifiedPurchase").notNull().default(0),
  isApproved: tinyint("isApproved").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/**
 * Admin CRM notes & phone/email blocklist.
 */
export const customerCrmNotes = mysqlTable("customer_crm_notes", {
  contactKey: varchar("contactKey", { length: 120 }).primaryKey(),
  note: text("note").notNull(),
  isBlocked: tinyint("isBlocked").notNull().default(0),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/**
 * Wholesale suppliers & payables ledger.
 */
export const suppliers = mysqlTable("suppliers", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  phone: varchar("phone", { length: 40 }),
  notes: text("notes"),
  balanceDue: int("balanceDue").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Supplier = typeof suppliers.$inferSelect;

/**
 * Wholesale purchase invoices (updates Weighted Average Cost & inventory atomically).
 */
export const purchaseInvoices = mysqlTable("purchase_invoices", {
  id: int("id").autoincrement().primaryKey(),
  supplierId: int("supplierId"),
  supplierName: varchar("supplierName", { length: 160 }).notNull(),
  invoiceNumber: varchar("invoiceNumber", { length: 64 }),
  totalAmount: int("totalAmount").notNull().default(0),
  paidAmount: int("paidAmount").notNull().default(0),
  status: mysqlEnum("status", ["paid", "partial", "unpaid"]).default("paid").notNull(),
  invoiceDate: varchar("invoiceDate", { length: 32 }).notNull(),
  notes: text("notes"),
  itemsJson: text("itemsJson").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type PurchaseInvoice = typeof purchaseInvoices.$inferSelect;

/**
 * Supplement batch & expiration tracking for 30/60/90-day expiry alerts.
 */
export const productBatches = mysqlTable("product_batches", {
  id: int("id").autoincrement().primaryKey(),
  productId: int("productId").notNull(),
  productName: varchar("productName", { length: 200 }).notNull(),
  batchNumber: varchar("batchNumber", { length: 80 }).notNull(),
  expiryDate: varchar("expiryDate", { length: 32 }).notNull(),
  quantity: int("quantity").notNull().default(0),
  unitCost: int("unitCost").notNull().default(0),
  supplierId: int("supplierId"),
  purchaseInvoiceId: int("purchaseInvoiceId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type ProductBatch = typeof productBatches.$inferSelect;

/**
 * Time-bounded hashed 6-digit OTP recovery codes for customer password resets.
 */
export const customerPasswordResets = mysqlTable("customer_password_resets", {
  openId: varchar("openId", { length: 128 }).primaryKey(),
  codeHash: varchar("codeHash", { length: 128 }).notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/**
 * Isolated Personal Capital & Stock Ledger (الدفتر الشخصي).
 * Completely independent from storefront products, orders, inventory, and accounting.
 */
export const personalLedger = mysqlTable("personal_ledger", {
  id: varchar("id", { length: 32 }).primaryKey(),
  stateJson: longtext("stateJson").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
