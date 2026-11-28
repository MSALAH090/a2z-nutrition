import { getPackUnits } from "./packPricing";
import { getShippingFeeForCity, type ShippingZoneFees } from "./egyptShipping";

export const DEFAULT_COST_RATIO = 0.65;

/**
 * Computes Weighted Average Cost (WAC) when receiving a new supplier shipment at a different unit cost.
 */
export function computeWeightedAverageCost(
  currentStock: number,
  currentUnitCost: number,
  addedQty: number,
  addedUnitCost: number
): number {
  const safeOldStock = Math.max(0, Math.floor(Number.isFinite(currentStock) ? currentStock : 0));
  const safeOldCost = Math.max(0, Number.isFinite(currentUnitCost) ? currentUnitCost : 0);
  const safeNewQty = Math.max(0, Math.floor(Number.isFinite(addedQty) ? addedQty : 0));
  const safeNewCost = Math.max(0, Number.isFinite(addedUnitCost) ? addedUnitCost : 0);
  if (safeNewQty <= 0) return Math.round(safeOldCost);
  if (safeOldStock <= 0 || safeOldCost <= 0) return Math.round(safeNewCost);
  const totalQty = safeOldStock + safeNewQty;
  return Math.round((safeOldStock * safeOldCost + safeNewQty * safeNewCost) / totalQty);
}

export type AccountingProductInput = {
  id: number;
  name: string;
  brand: string;
  category: string;
  imageUrl: string;
  price: number;
  stock: number;
  costPrice?: number;
};

export type AccountingOrderItemInput = {
  id: number;
  productId: number;
  quantity: number;
  size: string;
  price: number;
  productName: string;
  imageUrl: string;
  /** Snapshotted unit wholesale cost at the time of sale (prevents retroactive P&L distortion) */
  unitCost?: number | null;
  /** Snapshotted physical bottles per pack at the time of sale */
  unitsPerPack?: number | null;
};

export type AccountingOrderInput = {
  id: number;
  status: string;
  total: number;
  subtotal?: number;
  shippingCost?: number;
  /** Actual courier fee paid by the store (even when customer gets Free Shipping) */
  actualCourierCost?: number;
  discountAmount?: number;
  couponCode?: string | null;
  shippingName: string;
  shippingCity: string;
  paymentMethod: string;
  createdAt: Date | string;
  items: AccountingOrderItemInput[];
};

export type AccountingExpenseInput = {
  id: string;
  title: string;
  amount: number;
  date: string;
  category?: string;
};

export type AccountingCapitalBaseline = {
  /** Number of catalog products at baseline (e.g. 20) */
  productsCount: number;
  /** Total boxes/units in stock at baseline */
  totalUnits: number;
  /** Total inventory capital at wholesale cost at baseline */
  inventoryCostValue: number;
  /** Cumulative extra capital added from newly added products or stock increases above previous stock */
  addedStockCapital: number;
  /** Cumulative extra boxes added via new products or stock increases above previous stock */
  addedUnitsCount: number;
  /** Count of new products added since baseline */
  addedProductsCount: number;
  /** ISO timestamp when baseline started */
  startedAt: string;
};

export type AccountingStateInput = {
  openingCapital: number;
  inventory: Record<string, { costPrice?: number; stock?: number; isCostEstimated?: boolean }>;
  expenses: AccountingExpenseInput[];
  /** Optional ISO timestamp marking when accounting was reset; orders before this moment are excluded from P&L */
  resetAt?: string | null;
  /** Baseline snapshot & cumulative added capital from new products / stock increases */
  capitalBaseline?: AccountingCapitalBaseline | null;
};

export const ARABIC_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
] as const;

/**
 * Parses "YYYY-MM-DD" into a LOCAL Date at noon so timezone offsets never shift
 * an expense to the previous or next calendar day.
 */
export function parseLocalDate(dateInput: Date | string): Date {
  if (dateInput instanceof Date) return dateInput;
  const trimmed = String(dateInput || "").trim();
  const isoDayMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDayMatch) {
    const [, y, m, d] = isoDayMatch;
    return new Date(Number(y), Number(m) - 1, Number(d), 12, 0, 0, 0);
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

function isSameYear(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear();
}

export function resolveUnitCost(
  productId: number,
  fallbackSinglePrice: number,
  inventory: AccountingStateInput["inventory"]
): { cost: number; isEstimated: boolean } {
  const entry = inventory[String(productId)];
  if (entry && typeof entry.costPrice === "number" && Number.isFinite(entry.costPrice)) {
    return {
      cost: Math.max(0, Math.round(entry.costPrice)),
      isEstimated: Boolean(entry.isCostEstimated),
    };
  }
  return {
    cost: Math.max(0, Math.round(fallbackSinglePrice * DEFAULT_COST_RATIO)),
    isEstimated: true,
  };
}

export function resolveProductStock(
  productId: number,
  inventory: AccountingStateInput["inventory"],
  productFallbackStock?: number
): number {
  const entry = inventory[String(productId)];
  if (entry && typeof entry.stock === "number" && Number.isFinite(entry.stock)) {
    return Math.max(0, Math.floor(entry.stock));
  }
  if (typeof productFallbackStock === "number" && Number.isFinite(productFallbackStock)) {
    return Math.max(0, Math.floor(productFallbackStock));
  }
  return 10;
}

export type PeriodBucket = {
  /** Net product sales revenue (EXCLUDING shipping fees, AFTER coupon discounts) */
  productRevenue: number;
  /** Shipping fees collected from customers (pass-through to courier, NOT profit) */
  shippingCollected: number;
  /** Courier shipping cost absorbed by the store on Free-Shipping orders */
  shippingSubsidy: number;
  /** Total cash collected from customers (productRevenue + shippingCollected) */
  grossCollected: number;
  /** Total discount given via coupons */
  discounts: number;
  /** True Cost of Goods Sold (pack-adjusted units * historical unit cost) */
  cogs: number;
  /** Gross profit = productRevenue - cogs */
  grossProfit: number;
  /** Operating expenses in this period */
  expenses: number;
  /** True Net Profit = productRevenue - cogs - shippingSubsidy - expenses */
  netProfit: number;
  orders: number;
  /** Physical bottles/units sold (pack-adjusted) */
  units: number;
};

function resolveOrderCourierSubsidy(
  order: AccountingOrderInput,
  shippingCost: number,
  shippingZoneFees?: ShippingZoneFees
): number {
  if (typeof order.actualCourierCost === "number" && Number.isFinite(order.actualCourierCost) && order.actualCourierCost > 0) {
    return Math.max(0, Math.round(order.actualCourierCost) - shippingCost);
  }
  if (shippingCost === 0 && shippingZoneFees) {
    const zoneCourierCost = getShippingFeeForCity(order.shippingCity, shippingZoneFees);
    return Math.max(0, zoneCourierCost);
  }
  return 0;
}

export function computeAccountingAnalytics(params: {
  products: AccountingProductInput[];
  orders: AccountingOrderInput[];
  accounting: AccountingStateInput;
  /** Optional zone fees to infer courier subsidy for legacy free-shipping orders */
  shippingZoneFees?: ShippingZoneFees;
  /** When true, counts only delivered orders as realized profit; when false, counts all non-cancelled orders */
  deliveredOnly?: boolean;
  now?: Date;
}) {
  const now = params.now ?? new Date();
  const { products, accounting, shippingZoneFees, deliveredOnly = false } = params;
  const resetCutoffMs =
    accounting.resetAt && !Number.isNaN(new Date(accounting.resetAt).getTime())
      ? new Date(accounting.resetAt).getTime()
      : null;

  // Exclude pre-reset legacy/test orders from P&L, cash flow, and period analytics when an accounting reset is active
  const orders =
    resetCutoffMs !== null
      ? params.orders.filter((o) => {
          const orderMs = parseLocalDate(o.createdAt).getTime();
          return Number.isFinite(orderMs) && orderMs >= resetCutoffMs;
        })
      : params.orders;

  const productsById = new Map(products.map((p) => [p.id, p]));

  const activeOrders = orders.filter((o) =>
    deliveredOnly
      ? o.status === "delivered"
      : o.status !== "cancelled" && o.status !== "returned"
  );
  const returnedOrders = orders.filter((o) => o.status === "returned");

  // Track pipeline (pending / awaiting_payment / confirmed / shipped) vs realized (delivered) separately
  let realizedRevenue = 0;
  let realizedProfit = 0;
  let realizedShippingSubsidy = 0;
  let realizedOrders = 0;
  let pipelineRevenue = 0;
  let pipelineProfit = 0;
  let pipelineCogs = 0;
  let pipelineOrders = 0;
  let totalReturnCourierLoss = 0;

  const makeBucket = (): PeriodBucket => ({
    productRevenue: 0,
    shippingCollected: 0,
    shippingSubsidy: 0,
    grossCollected: 0,
    discounts: 0,
    cogs: 0,
    grossProfit: 0,
    expenses: 0,
    netProfit: 0,
    orders: 0,
    units: 0,
  });

  const daily = makeBucket();
  const monthly = makeBucket();
  const yearly = makeBucket();
  const total = makeBucket();

  const soldByProduct = new Map<
    number,
    { units: number; revenue: number; cost: number; profit: number; name: string }
  >();

  const last7Days: { label: string; key: string; revenue: number; profit: number; orders: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const label = d.toLocaleDateString("ar-EG", { weekday: "short", day: "numeric" });
    last7Days.push({ label, key, revenue: 0, profit: 0, orders: 0 });
  }
  const last7Map = new Map(last7Days.map((d) => [d.key, d]));

  const monthlyBreakdown = ARABIC_MONTHS.map((name, idx) => ({
    monthIndex: idx,
    name,
    revenue: 0,
    shipping: 0,
    shippingSubsidy: 0,
    cogs: 0,
    expenses: 0,
    profit: 0,
    orders: 0,
    units: 0,
  }));

  const orderLedger: {
    order: AccountingOrderInput;
    productRevenue: number;
    shippingCost: number;
    shippingSubsidy: number;
    discountAmount: number;
    grossCollected: number;
    cogs: number;
    profit: number;
    units: number;
  }[] = [];

  const resolveItemHistoricalCost = (item: AccountingOrderItemInput) => {
    const unitsPerPack =
      typeof item.unitsPerPack === "number" && item.unitsPerPack > 0
        ? Math.floor(item.unitsPerPack)
        : getPackUnits(item.size);
    if (typeof item.unitCost === "number" && Number.isFinite(item.unitCost) && item.unitCost >= 0) {
      return { unitCost: Math.round(item.unitCost), unitsPerPack };
    }
    const prod = productsById.get(item.productId);
    const fallbackSingle = prod?.price ?? Math.round(item.price / Math.max(1, unitsPerPack));
    const { cost: unitCost } = resolveUnitCost(item.productId, fallbackSingle, accounting.inventory);
    return { unitCost, unitsPerPack };
  };

  // Pre-compute realized vs pipeline across ALL active (non-cancelled, non-returned) orders for cash-flow & in-transit clarity
  for (const order of orders) {
    if (order.status === "cancelled" || order.status === "returned") continue;
    const shippingCost = Math.max(0, Number(order.shippingCost ?? 0));
    const discountAmount = Math.max(0, Number(order.discountAmount ?? 0));
    const grossCollected = Math.max(0, Number(order.total) || 0);
    const productRevenue =
      typeof order.subtotal === "number"
        ? Math.max(0, order.subtotal - discountAmount)
        : Math.max(0, grossCollected - shippingCost);
    const shippingSubsidy = resolveOrderCourierSubsidy(order, shippingCost, shippingZoneFees);

    let cogs = 0;
    for (const item of order.items) {
      const { unitCost, unitsPerPack } = resolveItemHistoricalCost(item);
      cogs += unitCost * item.quantity * unitsPerPack;
    }
    const profit = productRevenue - cogs - shippingSubsidy;

    if (order.status === "delivered") {
      realizedRevenue += productRevenue;
      realizedProfit += profit;
      realizedShippingSubsidy += shippingSubsidy;
      realizedOrders += 1;
    } else {
      pipelineRevenue += productRevenue;
      pipelineProfit += profit;
      pipelineCogs += cogs;
      pipelineOrders += 1;
    }
  }

  for (const order of activeOrders) {
    const dt = parseLocalDate(order.createdAt);
    const rawItemsSubtotal = order.items.reduce((s, i) => s + i.price * i.quantity, 0);
    const shippingCost = Math.max(0, Number(order.shippingCost ?? 0));
    const discountAmount = Math.max(0, Number(order.discountAmount ?? 0));
    const grossCollected = Math.max(0, Number(order.total) || 0);
    const productRevenue =
      typeof order.subtotal === "number"
        ? Math.max(0, order.subtotal - discountAmount)
        : Math.max(0, grossCollected - shippingCost);
    const shippingSubsidy = resolveOrderCourierSubsidy(order, shippingCost, shippingZoneFees);

    let orderCogs = 0;
    let orderUnits = 0;

    // Distribute order-level coupon discount proportionally across items so per-product profit is exact
    const discountRatio =
      rawItemsSubtotal > 0 ? Math.max(0, Math.min(1, productRevenue / rawItemsSubtotal)) : 1;

    for (const item of order.items) {
      const prod = productsById.get(item.productId);
      const { unitCost, unitsPerPack } = resolveItemHistoricalCost(item);
      const physicalUnits = item.quantity * unitsPerPack;
      const itemCost = unitCost * physicalUnits;
      const itemNetRev = Math.round(item.price * item.quantity * discountRatio);

      orderCogs += itemCost;
      orderUnits += physicalUnits;

      const existing = soldByProduct.get(item.productId);
      if (existing) {
        existing.units += physicalUnits;
        existing.revenue += itemNetRev;
        existing.cost += itemCost;
        existing.profit += itemNetRev - itemCost;
      } else {
        soldByProduct.set(item.productId, {
          units: physicalUnits,
          revenue: itemNetRev,
          cost: itemCost,
          profit: itemNetRev - itemCost,
          name: prod?.name || item.productName,
        });
      }
    }

    const orderProfit = productRevenue - orderCogs - shippingSubsidy;
    orderLedger.push({
      order,
      productRevenue,
      shippingCost,
      shippingSubsidy,
      discountAmount,
      grossCollected,
      cogs: orderCogs,
      profit: orderProfit,
      units: orderUnits,
    });

    const addToBucket = (b: PeriodBucket) => {
      b.productRevenue += productRevenue;
      b.shippingCollected += shippingCost;
      b.shippingSubsidy += shippingSubsidy;
      b.grossCollected += grossCollected;
      b.discounts += discountAmount;
      b.cogs += orderCogs;
      b.orders += 1;
      b.units += orderUnits;
    };

    addToBucket(total);
    if (isSameDay(dt, now)) addToBucket(daily);
    if (isSameMonth(dt, now)) addToBucket(monthly);
    if (isSameYear(dt, now)) {
      addToBucket(yearly);
      const mBucket = monthlyBreakdown[dt.getMonth()];
      if (mBucket) {
        mBucket.revenue += productRevenue;
        mBucket.shipping += shippingCost;
        mBucket.shippingSubsidy += shippingSubsidy;
        mBucket.cogs += orderCogs;
        mBucket.orders += 1;
        mBucket.units += orderUnits;
      }
    }

    const dayKey = `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;
    const dBucket = last7Map.get(dayKey);
    if (dBucket) {
      dBucket.revenue += productRevenue;
      dBucket.profit += orderProfit;
      dBucket.orders += 1;
    }
  }

  // Factor in unrecovered courier fees for post-shipping returned orders (`status === "returned"`)
  for (const retOrder of returnedOrders) {
    const dt = parseLocalDate(retOrder.createdAt);
    const courierLoss =
      typeof retOrder.actualCourierCost === "number" &&
      Number.isFinite(retOrder.actualCourierCost) &&
      retOrder.actualCourierCost > 0
        ? Math.round(retOrder.actualCourierCost)
        : shippingZoneFees
          ? Math.max(0, getShippingFeeForCity(retOrder.shippingCity, shippingZoneFees))
          : Math.max(0, Number(retOrder.shippingCost ?? 0));
    if (courierLoss <= 0) continue;

    totalReturnCourierLoss += courierLoss;
    total.shippingSubsidy += courierLoss;
    if (isSameDay(dt, now)) daily.shippingSubsidy += courierLoss;
    if (isSameMonth(dt, now)) monthly.shippingSubsidy += courierLoss;
    if (isSameYear(dt, now)) {
      yearly.shippingSubsidy += courierLoss;
      const mBucket = monthlyBreakdown[dt.getMonth()];
      if (mBucket) mBucket.shippingSubsidy += courierLoss;
    }
  }

  // Factor in operating expenses using timezone-safe local date parsing
  for (const exp of accounting.expenses) {
    const dt = parseLocalDate(exp.date);
    const amt = Math.max(0, Number(exp.amount) || 0);
    total.expenses += amt;
    if (isSameDay(dt, now)) daily.expenses += amt;
    if (isSameMonth(dt, now)) monthly.expenses += amt;
    if (isSameYear(dt, now)) {
      yearly.expenses += amt;
      const mBucket = monthlyBreakdown[dt.getMonth()];
      if (mBucket) mBucket.expenses += amt;
    }
  }

  for (const b of [daily, monthly, yearly, total]) {
    b.grossProfit = b.productRevenue - b.cogs;
    b.netProfit = b.grossProfit - b.shippingSubsidy - b.expenses;
  }

  for (const m of monthlyBreakdown) {
    m.profit = m.revenue - m.cogs - m.shippingSubsidy - m.expenses;
  }

  // Inventory & Capital Valuation (ONLY active catalog products — never orphaned deleted IDs)
  let totalBoxesInStock = 0;
  let inventoryCostCapital = 0;
  let inventoryRetailValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  const productStats = products.map((p) => {
    const stock = resolveProductStock(p.id, accounting.inventory, p.stock);
    const { cost: costPrice, isEstimated: isEstimatedCost } = resolveUnitCost(
      p.id,
      p.price,
      accounting.inventory
    );
    const sold = soldByProduct.get(p.id) ?? {
      units: 0,
      revenue: 0,
      cost: 0,
      profit: 0,
      name: p.name,
    };
    const unitProfit = p.price - costPrice;
    const marginPct = p.price > 0 ? Math.round((unitProfit / p.price) * 100) : 0;
    const tiedCapital = costPrice * stock;

    totalBoxesInStock += stock;
    inventoryCostCapital += tiedCapital;
    inventoryRetailValue += p.price * stock;
    if (stock <= 0) outOfStockCount += 1;
    else if (stock <= 3) lowStockCount += 1;

    return {
      product: p,
      stock,
      costPrice,
      isEstimatedCost,
      unitProfit,
      marginPct,
      tiedCapital,
      soldUnits: sold.units,
      soldRevenue: sold.revenue,
      soldProfit: sold.profit,
    };
  });

  const topDemanded = [...productStats]
    .sort((a, b) => b.soldUnits - a.soldUnits || b.soldRevenue - a.soldRevenue)
    .slice(0, 6);

  const leastDemanded = [...productStats]
    .sort((a, b) => a.soldUnits - b.soldUnits || b.tiedCapital - a.tiedCapital)
    .slice(0, 6);

  const expectedInventoryProfit = inventoryRetailValue - inventoryCostCapital;

  // CPA Double-Entry Treasury & Equity Identity (NEVER double-deducts COGS!):
  // Because `inventoryCostCapital` ALREADY reflects stock reductions (-COGS),
  // Treasury Cash = openingCapital + collectedProductRevenue - shippingSubsidy - expenses.
  // When deliveredOnly=true, pipeline stock out with couriers (`pipelineCogs`) is still a business asset!
  const cashBalance = deliveredOnly
    ? accounting.openingCapital +
      realizedRevenue -
      realizedShippingSubsidy -
      totalReturnCourierLoss -
      total.expenses
    : accounting.openingCapital + total.productRevenue - total.shippingSubsidy - total.expenses;
  const inventoryInTransitCost = deliveredOnly ? pipelineCogs : 0;
  const totalBusinessCapital = cashBalance + inventoryCostCapital + inventoryInTransitCost;

  const base = accounting.capitalBaseline;
  const baselineProductsCount = base ? Math.max(0, Math.floor(base.productsCount)) : products.length;
  const baselineInventoryCapital = base
    ? Math.max(0, Math.round(base.inventoryCostValue))
    : inventoryCostCapital;
  const productsDelta = Math.max(0, products.length - baselineProductsCount);
  const capitalGrowth = {
    hasBaseline: Boolean(base),
    baselineProductsCount,
    currentProductsCount: products.length,
    productsDelta,
    addedProductsCount: base ? Math.max(productsDelta, Math.floor(base.addedProductsCount || 0)) : 0,
    addedUnitsCount: base ? Math.max(0, Math.floor(base.addedUnitsCount || 0)) : 0,
    addedStockCapital: base ? Math.max(0, Math.round(base.addedStockCapital || 0)) : 0,
    baselineInventoryCapital,
    inventoryCapitalDelta: inventoryCostCapital - baselineInventoryCapital,
  };

  return {
    daily,
    monthly,
    yearly,
    total,
    realized: {
      revenue: realizedRevenue,
      profit: realizedProfit,
      shippingSubsidy: realizedShippingSubsidy,
      orders: realizedOrders,
      netAfterExpenses: realizedProfit - totalReturnCourierLoss - total.expenses,
    },
    pipeline: {
      revenue: pipelineRevenue,
      profit: pipelineProfit,
      cogs: pipelineCogs,
      orders: pipelineOrders,
    },
    returnedOrdersCount: returnedOrders.length,
    totalReturnCourierLoss,
    cashBalance,
    inventoryInTransitCost,
    totalBoxesInStock,
    inventoryCostCapital,
    inventoryRetailValue,
    expectedInventoryProfit,
    totalBusinessCapital,
    capitalGrowth,
    lowStockCount,
    outOfStockCount,
    productStats,
    topDemanded,
    leastDemanded,
    last7Days,
    monthlyBreakdown,
    orderLedger,
  };
}
